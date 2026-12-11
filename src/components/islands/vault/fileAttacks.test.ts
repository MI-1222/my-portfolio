/**
 * `fileAttacks.ts` の純粋関数のテスト。
 *
 * Vault ファイルは、仕様 (フォーマット v1) の配置に従って手で組み立てる。中身は暗号化しておらず、
 * 区間の位置と長さだけが意味を持つ。SDK で作った実物のファイルでの確認は `fileAttacks.sdk.test.ts` にある。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findBytes,
  flipLowestBit,
  listTamperTargets,
  locatePlaintext,
  olderSnapshots,
  readMetadataResult,
  readVisibleStructure,
  type FileSnapshot,
} from './fileAttacks';
import {
  bytesOf,
  record,
  SAMPLE,
  slot,
  slot0Body,
  utf8,
  vault,
} from './vaultTestFiles';

// ---------- findBytes ----------

const findCases: [string, Uint8Array, Uint8Array, number[]][] = [
  ['1 か所の一致', utf8('xxFVAUyy'), utf8('FVAU'), [2]],
  ['複数の一致', utf8('abXabXab'), utf8('ab'), [0, 3, 6]],
  ['重なる一致', utf8('aaaa'), utf8('aa'), [0, 1, 2]],
  ['末尾の一致', utf8('xyzabc'), utf8('abc'), [3]],
  ['先頭の一致', utf8('abcxyz'), utf8('abc'), [0]],
  ['全体の一致', utf8('abc'), utf8('abc'), [0]],
  ['一致なし', utf8('abcdef'), utf8('xyz'), []],
  ['末尾で途切れる部分一致', utf8('abcab'), utf8('abc'), [0]],
  ['needle が長い', utf8('ab'), utf8('abc'), []],
  ['空の needle', utf8('abc'), new Uint8Array(0), []],
  ['空の haystack', new Uint8Array(0), utf8('a'), []],
  ['両方空', new Uint8Array(0), new Uint8Array(0), []],
  ['マルチバイト文字', utf8('あいうあい'), utf8('あい'), [0, 9]],
  ['UTF-8 の途中のバイト', utf8('あ'), bytesOf(0x81, 0x82), [1]],
];
for (const [name, haystack, needle, expected] of findCases) {
  test(`findBytes: ${name}`, () => {
    assert.deepEqual(findBytes(haystack, needle), expected);
  });
}

test('findBytes: 部分配列のビューでも、ビューの中のオフセットを返す', () => {
  const buffer = utf8('zzzabcabc');
  const view = buffer.subarray(3);
  assert.deepEqual(findBytes(view, utf8('abc')), [0, 3]);
});

// ---------- locatePlaintext ----------

/** `SAMPLE` の区間の名前。`describeVaultLayout` が画面に出す名前である。 */
const REGION = {
  header: 'ヘッダー',
  slotCount: 'スロットの数',
  slot0: 'Slot 0 (マスターパスワード)',
  recordCount: 'レコードの数',
  manifest: 'マニフェストのチャンク',
  entry: 'エントリのチャンク',
  unparsed: '未解析',
} as const;

const locateCases: [
  string,
  Uint8Array,
  Uint8Array,
  { offset: number; region: string }[],
][] = [
  [
    'ヘッダーの magic',
    SAMPLE,
    utf8('FVAU'),
    [{ offset: 0, region: REGION.header }],
  ],
  [
    'Slot 0 の Argon2id の m_cost (47104 = 0x0000b800)',
    SAMPLE,
    bytesOf(0x00, 0x00, 0xb8, 0x00),
    [{ offset: 19, region: REGION.slot0 }],
  ],
  [
    'レコードの数 (3) と最初のレコードの tag',
    SAMPLE,
    bytesOf(0x00, 0x03, 0x01),
    [{ offset: 227, region: REGION.recordCount }],
  ],
  [
    '先頭の tag 1 のレコードの枠 (len 50)',
    SAMPLE,
    bytesOf(0x01, 0x32),
    [{ offset: 229, region: REGION.manifest }],
  ],
  [
    '2 つ目の tag 1 のレコードの枠 (len 30)',
    SAMPLE,
    bytesOf(0x01, 0x1e),
    [{ offset: 281, region: REGION.entry }],
  ],
  [
    '区間をまたぐ一致は、先頭の位置の区間 (ヘッダーの末尾からスロットの数へ)',
    SAMPLE,
    bytesOf(0x03, 0x02, 0x00),
    [{ offset: 13, region: REGION.header }],
  ],
  [
    '区間をまたぐ一致は、先頭の位置の区間 (Slot 0 の中身から Slot 2 の枠へ)',
    SAMPLE,
    bytesOf(0xaa, 0xaa, 0x02),
    [{ offset: 117, region: REGION.slot0 }],
  ],
  [
    '重なる一致を、昇順にすべて返す',
    vault([], [record(1, 3)]),
    bytesOf(0xbb, 0xbb),
    [
      { offset: 19, region: REGION.manifest },
      { offset: 20, region: REGION.manifest },
    ],
  ],
  ['一致なし', SAMPLE, bytesOf(0xde, 0xad), []],
  ['空の needle', SAMPLE, new Uint8Array(0), []],
  ['空のファイル', new Uint8Array(0), utf8('FVAU'), []],
];
for (const [name, bytes, needle, expected] of locateCases) {
  test(`locatePlaintext: ${name}`, () => {
    assert.deepEqual(locatePlaintext(bytes, needle), expected);
  });
}

test('locatePlaintext: 構造をたどれないファイルでは、ヘッダーの後ろの一致は未解析の区間になる', () => {
  const broken = SAMPLE.slice();
  broken[0] = 0x00;
  assert.deepEqual(locatePlaintext(broken, bytesOf(0x01, 0x1e)), [
    { offset: 281, region: REGION.unparsed },
  ]);
  assert.deepEqual(locatePlaintext(broken, bytesOf(0x56, 0x41, 0x55)), [
    { offset: 1, region: REGION.header },
  ]);
});

test('locatePlaintext: スロットの数の区間で一致した場合', () => {
  assert.deepEqual(locatePlaintext(SAMPLE, bytesOf(0x02, 0x00, 0x01)), [
    { offset: 14, region: REGION.slotCount },
  ]);
});

// ---------- flipLowestBit ----------

test('flipLowestBit: 指定の位置の最下位ビットだけを反転する', () => {
  const original = bytesOf(0x00, 0x46, 0xff);
  const flipped = flipLowestBit(original, 1);
  assert.deepEqual([...flipped], [0x00, 0x47, 0xff]);
});

test('flipLowestBit: 元の配列を変えない', () => {
  const original = bytesOf(0x10, 0x20);
  flipLowestBit(original, 0);
  assert.deepEqual([...original], [0x10, 0x20]);
});

test('flipLowestBit: 別のバッファに複製する', () => {
  const original = bytesOf(0x10, 0x20);
  const flipped = flipLowestBit(original, 0);
  assert.notEqual(flipped.buffer, original.buffer);
});

test('flipLowestBit: 先頭と末尾の位置', () => {
  const original = bytesOf(0x01, 0x02, 0x03);
  assert.deepEqual([...flipLowestBit(original, 0)], [0x00, 0x02, 0x03]);
  assert.deepEqual([...flipLowestBit(original, 2)], [0x01, 0x02, 0x02]);
});

test('flipLowestBit: 部分配列のビューは、ビューの中の位置を反転する', () => {
  const buffer = bytesOf(0xaa, 0x10, 0x20);
  const flipped = flipLowestBit(buffer.subarray(1), 1);
  assert.deepEqual([...flipped], [0x10, 0x21]);
});

const badOffsets: [string, Uint8Array, number][] = [
  ['負の位置', bytesOf(1, 2), -1],
  ['長さと同じ位置', bytesOf(1, 2), 2],
  ['長さを超える位置', bytesOf(1, 2), 10],
  ['整数でない位置', bytesOf(1, 2), 0.5],
  ['NaN', bytesOf(1, 2), Number.NaN],
  ['空の配列', new Uint8Array(0), 0],
];
for (const [name, bytes, offset] of badOffsets) {
  test(`flipLowestBit: ${name} は RangeError`, () => {
    assert.throws(() => flipLowestBit(bytes, offset), RangeError);
  });
}

// ---------- listTamperTargets ----------

/** 改ざんの候補を、識別子と位置の組にする。 */
const ids = (bytes: Uint8Array) =>
  listTamperTargets(bytes).map((target) => [target.id, target.offset]);

test('listTamperTargets: すべての区間がある Vault', () => {
  assert.deepEqual(ids(SAMPLE), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 118],
    ['slot2Tag', 226],
    ['manifestTag', 280],
    ['entryTag', 312],
  ]);
});

test('listTamperTargets: エントリの無い Vault には entryTag が無い', () => {
  const fresh = vault(
    [slot(0, 1, 100, slot0Body(47104, 1, 1)), slot(2, 3, 104)],
    [record(1, 50)],
  );
  assert.deepEqual(ids(fresh), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 118],
    ['slot2Tag', 226],
    ['manifestTag', 280],
  ]);
});

test('listTamperTargets: スロットの並びが逆でも、候補は決めた順に並ぶ', () => {
  // header 0-14, count 14, slot2 15-123 (body 19-123), slot0 123-227 (body 127-227), rc 227-229, manifest 229-281
  const swapped = vault(
    [slot(2, 3, 104), slot(0, 1, 100, slot0Body(47104, 1, 1))],
    [record(1, 50)],
  );
  assert.deepEqual(ids(swapped), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 226],
    ['slot2Tag', 122],
    ['manifestTag', 280],
  ]);
});

test('listTamperTargets: 未知のレコードと Slot 1 と未知のスロットは候補にしない', () => {
  // header 0-14, count 14, slot0 15-119, slot1 119-227, slot7 227-271 (frame 4 + 40), rc 271-273,
  // unknown(126, 13) 273-288, manifest 288-340 (payload 290-340), entry 340-372 (payload 342-372)
  const mixed = vault(
    [slot(0, 1, 100, slot0Body(47104, 1, 1)), slot(1, 2, 104), slot(7, 9, 40)],
    [record(126, 13), record(1, 50), record(1, 30)],
  );
  assert.deepEqual(ids(mixed), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 118],
    ['manifestTag', 339],
    ['entryTag', 371],
  ]);
});

test('listTamperTargets: 中身が 0 バイトのレコードは候補にしない', () => {
  // header 0-14, count 14, slot0 15-119, rc 119-121, manifest(len 0) 121-123, entry(len 10) 123-135
  const empty = vault(
    [slot(0, 1, 100, slot0Body(47104, 1, 1))],
    [record(1, 0), record(1, 10)],
  );
  assert.deepEqual(ids(empty), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 118],
    ['entryTag', 134],
  ]);
});

test('listTamperTargets: magic が壊れたファイルはヘッダーの候補だけ', () => {
  const broken = SAMPLE.slice();
  broken[0] = 0x58;
  assert.deepEqual(ids(broken), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
  ]);
});

test('listTamperTargets: ヘッダーに満たないファイルと空のファイル', () => {
  assert.deepEqual(ids(SAMPLE.slice(0, 13)), []);
  assert.deepEqual(ids(new Uint8Array(0)), []);
});

test('listTamperTargets: 途中で切れたファイルは、たどれた区間の候補だけ', () => {
  // manifest 229-281 まで読め、entry 281-313 の途中 (300) で切れる。
  assert.deepEqual(ids(SAMPLE.slice(0, 300)), [
    ['magic', 0],
    ['version', 4],
    ['epoch', 13],
    ['slot0Tag', 118],
    ['slot2Tag', 226],
    ['manifestTag', 280],
  ]);
});

test('listTamperTargets: すべての候補に空でない名前があり、位置がファイルの中にある', () => {
  for (const target of listTamperTargets(SAMPLE)) {
    assert.ok(target.label.length > 0, target.id);
    assert.ok(target.offset >= 0 && target.offset < SAMPLE.length, target.id);
  }
});

// ---------- readVisibleStructure ----------

test('readVisibleStructure: すべての区間がある Vault', () => {
  assert.deepEqual(readVisibleStructure(SAMPLE), {
    fileLength: 335,
    slots: [
      { slotId: 0, kdfKind: 1, length: 100 },
      { slotId: 2, kdfKind: 3, length: 104 },
    ],
    argon2: { mCost: 47104, tCost: 1, pCost: 1 },
    recordLengths: [50, 30, 20],
    complete: true,
  });
});

test('readVisibleStructure: 途中で切れたファイル', () => {
  assert.deepEqual(readVisibleStructure(SAMPLE.slice(0, 300)), {
    fileLength: 300,
    slots: [
      { slotId: 0, kdfKind: 1, length: 100 },
      { slotId: 2, kdfKind: 3, length: 104 },
    ],
    argon2: { mCost: 47104, tCost: 1, pCost: 1 },
    recordLengths: [50],
    complete: false,
  });
});

test('readVisibleStructure: 空のファイル', () => {
  assert.deepEqual(readVisibleStructure(new Uint8Array(0)), {
    fileLength: 0,
    slots: [],
    argon2: undefined,
    recordLengths: [],
    complete: false,
  });
});

test('readVisibleStructure: magic が壊れたファイル', () => {
  const broken = SAMPLE.slice();
  broken[1] = 0x00;
  assert.deepEqual(readVisibleStructure(broken), {
    fileLength: 335,
    slots: [],
    argon2: undefined,
    recordLengths: [],
    complete: false,
  });
});

test('readVisibleStructure: 長さ 0 のレコード、未知のスロット、Slot 0 の無い Vault', () => {
  const noSlot0 = vault(
    [slot(2, 3, 104), slot(7, 9, 40)],
    [record(1, 0), record(126, 13)],
  );
  assert.deepEqual(readVisibleStructure(noSlot0), {
    fileLength: 14 + 1 + 108 + 44 + 2 + 2 + 15,
    slots: [
      { slotId: 2, kdfKind: 3, length: 104 },
      { slotId: 7, kdfKind: 9, length: 40 },
    ],
    argon2: undefined,
    recordLengths: [0, 13],
    complete: true,
  });
});

test('readVisibleStructure: Slot 0 の中身が 12 バイトに満たない', () => {
  const shortSlot0 = vault(
    [slot(0, 1, 8, [1, 2, 3, 4, 5, 6, 7, 8])],
    [record(1, 4)],
  );
  const result = readVisibleStructure(shortSlot0);
  assert.equal(result.argon2, undefined);
  assert.deepEqual(result.slots, [{ slotId: 0, kdfKind: 1, length: 8 }]);
});

test('readVisibleStructure: パラメータは符号なしの 32 ビットで読む', () => {
  const large = vault(
    [slot(0, 1, 100, slot0Body(0xffffffff, 0x80000000, 64))],
    [record(1, 4)],
  );
  assert.deepEqual(readVisibleStructure(large).argon2, {
    mCost: 0xffffffff,
    tCost: 0x80000000,
    pCost: 64,
  });
});

// ---------- olderSnapshots ----------

/** 世代と、見分けるための 1 バイトを持つ、持ち出したファイル。 */
const snap = (epoch: bigint, marker: number): FileSnapshot => ({
  bytes: bytesOf(marker),
  epoch,
});

test('olderSnapshots: 世代が小さいものだけを、持ち出した順に返す', () => {
  const history = [snap(1n, 1), snap(2n, 2), snap(3n, 3), snap(2n, 4)];
  assert.deepEqual(
    olderSnapshots(history, 3n).map((s) => s.bytes[0]),
    [1, 2, 4],
  );
});

test('olderSnapshots: 同じ世代と大きい世代は含めない', () => {
  const history = [snap(1n, 1), snap(2n, 2), snap(3n, 3)];
  assert.deepEqual(
    olderSnapshots(history, 2n).map((s) => s.bytes[0]),
    [1],
  );
});

test('olderSnapshots: 空の履歴と、最小の世代', () => {
  assert.deepEqual(olderSnapshots([], 5n), []);
  assert.deepEqual(olderSnapshots([snap(1n, 1)], 1n), []);
});

test('olderSnapshots: u64 の範囲の世代を比べる', () => {
  const history = [snap(0xfffffffffffffffen, 1), snap(0xffffffffffffffffn, 2)];
  assert.deepEqual(
    olderSnapshots(history, 0xffffffffffffffffn).map((s) => s.bytes[0]),
    [1],
  );
});

// ---------- readMetadataResult ----------

test('readMetadataResult: SDK の戻り値と、構造の要約を並べる', () => {
  const metadata = { version: 1, suiteId: 1, epoch: 3n };
  const received: Uint8Array[] = [];
  const result = readMetadataResult((bytes) => {
    received.push(bytes);
    return metadata;
  }, SAMPLE);
  assert.deepEqual(result, {
    sdkOutput: metadata,
    sdkError: undefined,
    structure: readVisibleStructure(SAMPLE),
  });
  assert.deepEqual(received, [SAMPLE]);
});

test('readMetadataResult: SDK が拒んだら「名前: メッセージ」を残し、構造は読む', () => {
  const result = readMetadataResult(() => {
    throw new RangeError('unsupported version');
  }, SAMPLE);
  assert.deepEqual(result, {
    sdkOutput: undefined,
    sdkError: 'RangeError: unsupported version',
    structure: readVisibleStructure(SAMPLE),
  });
});

test('readMetadataResult: Error でない例外は「不明な例外」にする', () => {
  const result = readMetadataResult(() => {
    throw 'not an error';
  }, SAMPLE);
  assert.equal(result.sdkOutput, undefined);
  assert.equal(result.sdkError, '不明な例外');
});
