/**
 * WASM モードの配布物 (`public/demos/sokuto/`) とマニフェストの一致のテスト。
 *
 * マニフェストに書いたサイズと SHA-256 が、置いたファイルと一致することを確かめる。
 * 配布物を置き換えたのにマニフェストを直し忘れる、または、ファイルが改ざん、破損することを検出する。
 * モデルは外部 (Hugging Face Hub) にあるため、ここでは URL の形式だけを確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `public/` の絶対パス。 */
const PUBLIC_DIR = fileURLToPath(new URL('../../../public/', import.meta.url));

/** 配布するファイルの記述。 */
interface FileEntry {
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

/** 外部から取得するモデルのファイルの記述。 */
interface ModelFileEntry {
  readonly name: string;
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
}

/** テストで読むマニフェストの形。検証の本体は、読み込み側のモジュールが持つ。 */
interface Manifest {
  readonly schemaVersion: number;
  readonly sokutoVersion: string;
  readonly pipeline: { readonly files: readonly FileEntry[] };
  readonly onnxruntimeWeb: {
    readonly version: string;
    readonly files: readonly FileEntry[];
  };
  readonly model: {
    readonly repository: string;
    readonly revision: string;
    readonly files: readonly ModelFileEntry[];
  };
}

const MANIFEST_PATH = 'demos/sokuto/0.4.0-beta.2/manifest.json';

const manifest = JSON.parse(
  readFileSync(`${PUBLIC_DIR}${MANIFEST_PATH}`, 'utf8'),
) as Manifest;

describe('WASM モードの配布物とマニフェストの一致', () => {
  const placedFiles = [
    ...manifest.pipeline.files,
    ...manifest.onnxruntimeWeb.files,
  ];

  test('配布物のファイルが、1 つ以上、マニフェストに載っている。', () => {
    assert.ok(placedFiles.length > 0);
  });

  for (const entry of placedFiles) {
    test(`${entry.path} のサイズと SHA-256 が、マニフェストと一致。`, () => {
      assert.ok(entry.path.startsWith('/demos/sokuto/'), entry.path);
      const bytes = readFileSync(`${PUBLIC_DIR}${entry.path.slice(1)}`);
      assert.equal(bytes.length, entry.size);
      assert.equal(
        createHash('sha256').update(bytes).digest('hex'),
        entry.sha256,
      );
    });
  }

  test('スキーマの版が 1 である。', () => {
    assert.equal(manifest.schemaVersion, 1);
  });

  test('sokuto-wasm のファイルが、sokutoVersion の版のディレクトリにある。', () => {
    const directory = `/demos/sokuto/${manifest.sokutoVersion}/`;
    for (const entry of manifest.pipeline.files) {
      assert.ok(entry.path.startsWith(directory), entry.path);
    }
  });

  test('onnxruntime-web のファイルが、version の版のディレクトリにある。', () => {
    const directory = `/demos/sokuto/onnxruntime-web/${manifest.onnxruntimeWeb.version}/`;
    for (const entry of manifest.onnxruntimeWeb.files) {
      assert.ok(entry.path.startsWith(directory), entry.path);
    }
  });

  test('パスが重複していない。', () => {
    const paths = placedFiles.map((entry) => entry.path);
    assert.equal(new Set(paths).size, paths.length);
  });
});

describe('マニフェストのモデルの記述', () => {
  test('リビジョンが、40 桁の 16 進数のコミットの SHA。', () => {
    assert.match(manifest.model.revision, /^[0-9a-f]{40}$/);
  });

  for (const file of manifest.model.files) {
    test(`${file.name} の URL が、リビジョンを固定した Hub の URL で、SHA-256 の形式が正しい。`, () => {
      assert.equal(
        file.url,
        `https://huggingface.co/${manifest.model.repository}/resolve/${manifest.model.revision}/${file.name}`,
      );
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(Number.isSafeInteger(file.size) && file.size > 0);
    });
  }
});
