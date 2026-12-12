/**
 * WASM モードのマニフェストの検証 (`wasmManifest.ts`) のテスト。
 *
 * 小さな正常なマニフェストを作り、1 か所ずつ壊して、検証が違反を見つけることを確かめる。
 * 配布物の実物との一致は `wasmDistribution.test.ts` にある。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findFileEntry,
  findModelFileEntry,
  parseWasmManifest,
  WasmManifestError,
} from './wasmManifest';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const REVISION = '0123456789abcdef0123456789abcdef01234567';
const REPOSITORY = 'Example/model-fp32';

/**
 * 検査用に、1 か所ずつ壊す JSON 値の型。
 * 型に合わない値を意図して代入するため、項目の型は緩くしてある。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseJson = Record<string, any>;

/** 検査用の、正常なマニフェストの JSON 値を作る。呼ぶたびに新しい値を返す。 */
function validManifest(): LooseJson {
  const modelUrl = (name: string) =>
    `https://huggingface.co/${REPOSITORY}/resolve/${REVISION}/${name}`;
  return {
    schemaVersion: 1,
    sokutoVersion: '1.2.3',
    pipeline: {
      files: [
        {
          path: '/demos/sokuto/1.2.3/sokuto_wasm.js',
          size: 10,
          sha256: HASH_A,
        },
        {
          path: '/demos/sokuto/1.2.3/sokuto_wasm_bg.wasm',
          size: 20,
          sha256: HASH_B,
        },
      ],
    },
    onnxruntimeWeb: {
      version: '9.9.9',
      files: [
        {
          path: '/demos/sokuto/onnxruntime-web/9.9.9/ort.wasm.min.mjs',
          size: 1,
          sha256: HASH_A,
        },
        {
          path: '/demos/sokuto/onnxruntime-web/9.9.9/ort-wasm-simd-threaded.mjs',
          size: 2,
          sha256: HASH_A,
        },
        {
          path: '/demos/sokuto/onnxruntime-web/9.9.9/ort-wasm-simd-threaded.wasm',
          size: 3,
          sha256: HASH_B,
        },
      ],
    },
    model: {
      repository: REPOSITORY,
      revision: REVISION,
      precision: 'fp32',
      files: ['model.onnx', 'tokenizer.json', 'calibration.json'].map(
        (name, index) => ({
          name,
          url: modelUrl(name),
          size: 100 + index,
          sha256: HASH_A,
        }),
      ),
    },
  };
}

/** 検証が `WasmManifestError` で失敗し、メッセージに `expected` を含むことを確かめる。 */
function assertRejected(value: unknown, expected: string): void {
  assert.throws(
    () => parseWasmManifest(value),
    (error: unknown) =>
      error instanceof WasmManifestError && error.message.includes(expected),
  );
}

describe('parseWasmManifest: 正常系', () => {
  test('正常なマニフェストの検証に成功。', () => {
    const value = validManifest();
    assert.deepEqual(parseWasmManifest(value), value);
  });

  test('未知の項目を結果から除外。', () => {
    const value = validManifest();
    value.extra = 'x';
    value.model.extra = 'y';
    assert.deepEqual(parseWasmManifest(value), validManifest());
  });

  test('必須でないファイル (ライセンスなど) の追加を受理。', () => {
    const value = validManifest();
    value.pipeline.files.push({
      path: '/demos/sokuto/1.2.3/LICENSE',
      size: 5,
      sha256: HASH_A,
    });
    assert.equal(parseWasmManifest(value).pipeline.files.length, 3);
  });
});

describe('parseWasmManifest: 形の異常', () => {
  const nonObjects: readonly [string, unknown][] = [
    ['null', null],
    ['文字列', 'x'],
    ['配列', []],
    ['数値', 1],
  ];
  for (const [name, value] of nonObjects) {
    test(`ルートが ${name} の場合を拒否。`, () => {
      assertRejected(value, 'マニフェスト');
    });
  }

  test('schemaVersion が 1 以外の場合を拒否。', () => {
    const value = validManifest();
    value.schemaVersion = 2;
    assertRejected(value, 'schemaVersion');
  });

  test('sokutoVersion が空の場合を拒否。', () => {
    const value = validManifest();
    value.sokutoVersion = '';
    assertRejected(value, 'sokutoVersion');
  });

  test('pipeline.files が配列でない場合を拒否。', () => {
    const value = validManifest();
    value.pipeline.files = {};
    assertRejected(value, 'pipeline.files');
  });

  test('model が欠けている場合を拒否。', () => {
    const value = validManifest();
    delete value.model;
    assertRejected(value, 'model');
  });
});

describe('parseWasmManifest: ファイルの記述の異常', () => {
  const badPaths: readonly [string, string][] = [
    ['配布物のルートの外', '/demos/other/1.2.3/sokuto_wasm.js'],
    ['相対パス', 'demos/sokuto/1.2.3/sokuto_wasm.js'],
    ['親ディレクトリへの参照', '/demos/sokuto/../../etc/passwd'],
    ['空の要素', '/demos/sokuto//1.2.3/sokuto_wasm.js'],
    ['クエリを含む', '/demos/sokuto/1.2.3/sokuto_wasm.js?x=1'],
    ['外部の URL', 'https://example.com/demos/sokuto/a.js'],
    ['末尾がスラッシュ', '/demos/sokuto/1.2.3/'],
  ];
  for (const [name, path] of badPaths) {
    test(`パスが${name}の場合を拒否。`, () => {
      const value = validManifest();
      value.pipeline.files[0].path = path;
      assertRejected(value, 'パス');
    });
  }

  const badSizes: readonly [string, unknown][] = [
    ['0', 0],
    ['負数', -1],
    ['小数', 1.5],
    ['NaN', Number.NaN],
    ['文字列', '10'],
    ['安全な整数の範囲外', Number.MAX_SAFE_INTEGER + 1],
  ];
  for (const [name, size] of badSizes) {
    test(`サイズが ${name} の場合を拒否。`, () => {
      const value = validManifest();
      value.pipeline.files[0].size = size;
      assertRejected(value, 'サイズ');
    });
  }

  const badHashes: readonly [string, unknown][] = [
    ['63 桁', 'a'.repeat(63)],
    ['65 桁', 'a'.repeat(65)],
    ['大文字', 'A'.repeat(64)],
    ['16 進数でない文字', 'g'.repeat(64)],
    ['数値', 1],
  ];
  for (const [name, sha256] of badHashes) {
    test(`SHA-256 が ${name} の場合を拒否。`, () => {
      const value = validManifest();
      value.onnxruntimeWeb.files[0].sha256 = sha256;
      assertRejected(value, 'SHA-256');
    });
  }

  test('パスが重複している場合を拒否。', () => {
    const value = validManifest();
    value.pipeline.files[1].path = value.pipeline.files[0].path;
    assertRejected(value, '重複');
  });
});

describe('parseWasmManifest: 版とパスの整合', () => {
  test('ハイフンとドットを含むプレリリース版 (0.4.0-beta.2) の受理に成功。', () => {
    const value = validManifest();
    const version = '0.4.0-beta.2';
    value.sokutoVersion = version;
    for (const file of value.pipeline.files) {
      file.path = file.path.replace('/1.2.3/', `/${version}/`);
    }
    assert.equal(parseWasmManifest(value).sokutoVersion, version);
  });

  const badVersions = [
    'onnxruntime-web',
    '1.0.0+build',
    'x/../../evil',
    '..',
    'a/b',
    '',
    '.hidden',
    'a b',
    '1.0?x',
  ];
  for (const version of badVersions) {
    test(`sokutoVersion が ${JSON.stringify(version)} の場合を拒否。`, () => {
      const value = validManifest();
      value.sokutoVersion = version;
      assertRejected(value, 'sokutoVersion');
    });

    test(`onnxruntimeWeb.version が ${JSON.stringify(version)} の場合を拒否。`, () => {
      const value = validManifest();
      value.onnxruntimeWeb.version = version;
      assertRejected(value, 'onnxruntimeWeb.version');
    });
  }

  test('pipeline のファイルが、別の版のディレクトリにある場合を拒否。', () => {
    const value = validManifest();
    value.pipeline.files[0].path = '/demos/sokuto/9.9.9/sokuto_wasm.js';
    assertRejected(value, 'パス');
  });

  test('pipeline のファイルが、onnxruntime-web のディレクトリにある場合を拒否。', () => {
    const value = validManifest();
    value.pipeline.files[0].path =
      '/demos/sokuto/onnxruntime-web/9.9.9/sokuto_wasm.js';
    assertRejected(value, 'パス');
  });

  test('onnxruntime-web のファイルが、別の版のディレクトリにある場合を拒否。', () => {
    const value = validManifest();
    value.onnxruntimeWeb.files[0].path =
      '/demos/sokuto/onnxruntime-web/1.0.0/ort.wasm.min.mjs';
    assertRejected(value, 'パス');
  });

  test('版のディレクトリの下位のディレクトリにあるファイルを拒否。', () => {
    const value = validManifest();
    value.pipeline.files[0].path = '/demos/sokuto/1.2.3/sub/sokuto_wasm.js';
    assertRejected(value, 'パス');
  });
});

describe('parseWasmManifest: 必須のファイル', () => {
  const required: readonly [string, (value: LooseJson) => void][] = [
    ['sokuto_wasm.js', (value) => value.pipeline.files.splice(0, 1)],
    ['sokuto_wasm_bg.wasm', (value) => value.pipeline.files.splice(1, 1)],
    ['ort.wasm.min.mjs', (value) => value.onnxruntimeWeb.files.splice(0, 1)],
    [
      'ort-wasm-simd-threaded.mjs',
      (value) => value.onnxruntimeWeb.files.splice(1, 1),
    ],
    [
      'ort-wasm-simd-threaded.wasm',
      (value) => value.onnxruntimeWeb.files.splice(2, 1),
    ],
    ['model.onnx', (value) => value.model.files.splice(0, 1)],
    ['tokenizer.json', (value) => value.model.files.splice(1, 1)],
    ['calibration.json', (value) => value.model.files.splice(2, 1)],
  ];
  for (const [name, remove] of required) {
    test(`${name} が無い場合を拒否。`, () => {
      const value = validManifest();
      remove(value);
      assertRejected(value, name);
    });
  }
});

describe('parseWasmManifest: モデルの記述の異常', () => {
  test('リビジョンが 40 桁の 16 進数でない場合を拒否。', () => {
    for (const revision of ['main', 'abc', 'G'.repeat(40), REVISION.slice(1)]) {
      const value = validManifest();
      value.model.revision = revision;
      assertRejected(value, 'revision');
    }
  });

  test('リポジトリが `<組織>/<名前>` の形でない場合を拒否。', () => {
    for (const repository of ['name', 'a/b/c', '/b', 'a/', 'a b/c', '../x']) {
      const value = validManifest();
      value.model.repository = repository;
      assertRejected(value, 'repository');
    }
  });

  test('precision が fp32 以外の場合を拒否。', () => {
    const value = validManifest();
    value.model.precision = 'int8';
    assertRejected(value, 'precision');
  });

  test('URL が、リポジトリ、リビジョン、ファイル名から作る形と異なる場合を拒否。', () => {
    const wrongUrls = [
      `https://example.com/${REPOSITORY}/resolve/${REVISION}/model.onnx`,
      `https://huggingface.co/${REPOSITORY}/resolve/main/model.onnx`,
      `https://huggingface.co/Other/repo/resolve/${REVISION}/model.onnx`,
      `https://huggingface.co/${REPOSITORY}/resolve/${REVISION}/model.onnx?download=1`,
    ];
    for (const url of wrongUrls) {
      const value = validManifest();
      value.model.files[0].url = url;
      assertRejected(value, 'URL');
    }
  });

  test('ファイル名にパスの区切りや相対参照が含まれる場合を拒否。', () => {
    for (const name of ['a/b.json', '../model.onnx', '', '.', '..']) {
      const value = validManifest();
      value.model.files[1].name = name;
      value.model.files[1].url = `https://huggingface.co/${REPOSITORY}/resolve/${REVISION}/${name}`;
      assertRejected(value, 'name');
    }
  });

  test('モデルのファイルのサイズと SHA-256 の異常を拒否。', () => {
    const badSize = validManifest();
    badSize.model.files[0].size = 0;
    assertRejected(badSize, 'サイズ');
    const badHash = validManifest();
    badHash.model.files[0].sha256 = 'z'.repeat(64);
    assertRejected(badHash, 'SHA-256');
  });

  test('モデルのファイル名が重複している場合を拒否。', () => {
    const value = validManifest();
    value.model.files.push({ ...value.model.files[0] });
    assertRejected(value, '重複');
  });
});

describe('findFileEntry と findModelFileEntry', () => {
  const manifest = parseWasmManifest(validManifest());

  test('ファイル名が一致する記述の取得に成功。', () => {
    assert.equal(
      findFileEntry(manifest.pipeline.files, 'sokuto_wasm_bg.wasm').size,
      20,
    );
    assert.equal(
      findModelFileEntry(manifest.model.files, 'tokenizer.json').size,
      101,
    );
  });

  test('パスの途中の一致を除外 (末尾の要素だけを比較)。', () => {
    assert.throws(
      () => findFileEntry(manifest.pipeline.files, 'sokuto'),
      WasmManifestError,
    );
  });

  test('一致する記述が無い場合の例外。', () => {
    assert.throws(
      () => findModelFileEntry(manifest.model.files, 'nothing.bin'),
      WasmManifestError,
    );
  });
});
