/**
 * `vaultLayout.ts` の `describeVaultLayout` のテスト。
 *
 * 期待値は、doc の約束 (先頭から末尾までを隙間なく覆う、長さ 0 の区間を含まない、
 * 読めない位置から後ろを `unparsed` の 1 区間にする、例外を投げない) と、フォーマット v1 の配置から決める。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeVaultLayout,
  type SegmentKind,
  type SegmentRole,
  type VaultLayout,
} from './vaultLayout';
import {
  bytesOf,
  header,
  record,
  SAMPLE,
  slot,
  slot0Body,
  vault,
} from './vaultTestFiles';

/** 区間の種類、役割、範囲の組。 */
type SegmentShape = [SegmentKind, SegmentRole, number, number];

/** 区間を、種類、役割、範囲の組にする。 */
const shapes = (layout: VaultLayout): SegmentShape[] =>
  layout.segments.map((segment) => [
    segment.kind,
    segment.role,
    segment.start,
    segment.end,
  ]);

/** 指定した種類と役割の、最初の区間の説明。 */
function detailOf(
  layout: VaultLayout,
  kind: SegmentKind,
  role: SegmentRole,
): string {
  const found = layout.segments.find(
    (segment) => segment.kind === kind && segment.role === role,
  );
  if (!found) {
    throw new Error(`${kind} の ${role} の区間がありません。`);
  }
  return found.detail;
}

/**
 * doc の約束を確かめる。区間は先頭から末尾までを隙間なく覆い、長さ 0 の区間を含まない。
 * 空のバイト列では、区間は空になる。
 */
function assertCoversWithoutGaps(bytes: Uint8Array, layout: VaultLayout): void {
  if (bytes.length === 0) {
    assert.deepEqual(layout.segments, []);
    return;
  }
  let cursor = 0;
  for (const segment of layout.segments) {
    assert.equal(segment.start, cursor, `${segment.kind} の先頭`);
    assert.ok(segment.end > segment.start, `${segment.kind} の長さ`);
    assert.ok(segment.label.length > 0, `${segment.kind} の名前`);
    cursor = segment.end;
  }
  assert.equal(cursor, bytes.length, '最後の区間の末尾');
}

/** すべての区間を持つ Vault の区間。位置は `SAMPLE` の doc のとおりである。 */
const SAMPLE_SHAPES: SegmentShape[] = [
  ['header', 'frame', 0, 14],
  ['slotCount', 'frame', 14, 15],
  ['slot0', 'frame', 15, 19],
  ['slot0', 'body', 19, 119],
  ['slot2', 'frame', 119, 123],
  ['slot2', 'body', 123, 227],
  ['recordCount', 'frame', 227, 229],
  ['manifest', 'frame', 229, 231],
  ['manifest', 'body', 231, 281],
  ['entry', 'frame', 281, 283],
  ['entry', 'body', 283, 313],
  ['entry', 'frame', 313, 315],
  ['entry', 'body', 315, 335],
];

// 構造をたどれるファイル。

test('describeVaultLayout: すべての区間がある Vault を、仕様の配置どおりに分ける', () => {
  const layout = describeVaultLayout(SAMPLE);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), SAMPLE_SHAPES);
  assertCoversWithoutGaps(SAMPLE, layout);
});

test('describeVaultLayout: スロットもレコードも 0 個の Vault', () => {
  const empty = vault([], []);
  const layout = describeVaultLayout(empty);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ['header', 'frame', 0, 14],
    ['slotCount', 'frame', 14, 15],
    ['recordCount', 'frame', 15, 17],
  ]);
});

test('describeVaultLayout: 中身が 0 バイトのスロットとレコードは、枠の区間だけになる', () => {
  // header 0-14, count 14, slot2 (len 0) 15-19, record_count 19-21, manifest (len 0) 21-23, entry (len 4) 23-29.
  const bytes = vault([slot(2, 3, 0)], [record(1, 0), record(1, 4)]);
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ['header', 'frame', 0, 14],
    ['slotCount', 'frame', 14, 15],
    ['slot2', 'frame', 15, 19],
    ['recordCount', 'frame', 19, 21],
    ['manifest', 'frame', 21, 23],
    ['entry', 'frame', 23, 25],
    ['entry', 'body', 25, 29],
  ]);
  assertCoversWithoutGaps(bytes, layout);
});

test('describeVaultLayout: Slot 1 と未知のスロットの種類', () => {
  // header 0-14, count 14, slot1 15-23 (len 4), slot7 23-29 (len 2), record_count 29-31.
  const bytes = vault([slot(1, 2, 4), slot(7, 9, 2)], []);
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ['header', 'frame', 0, 14],
    ['slotCount', 'frame', 14, 15],
    ['slot1', 'frame', 15, 19],
    ['slot1', 'body', 19, 23],
    ['unknownSlot', 'frame', 23, 27],
    ['unknownSlot', 'body', 27, 29],
    ['recordCount', 'frame', 29, 31],
  ]);
  assert.match(
    detailOf(layout, 'unknownSlot', 'frame'),
    /slot_id 7 \/ kdf_kind 9 \/ len 2/,
  );
  const unknown = layout.segments.find(
    (segment) => segment.kind === 'unknownSlot',
  );
  assert.match(unknown?.label ?? '', /slot_id 7/);
});

test('describeVaultLayout: 先頭の tag 1 のレコードがマニフェスト、以降の tag 1 がエントリ、ほかの tag は未知のレコード', () => {
  // header 0-14, count 14, record_count 15-17, unknown(0, 1) 17-20, manifest(1, 2) 20-24,
  // unknown(126, 0) 24-26, entry(1, 1) 26-29.
  const bytes = vault(
    [],
    [record(0, 1), record(1, 2), record(126, 0), record(1, 1)],
  );
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ['header', 'frame', 0, 14],
    ['slotCount', 'frame', 14, 15],
    ['recordCount', 'frame', 15, 17],
    ['unknownRecord', 'frame', 17, 19],
    ['unknownRecord', 'body', 19, 20],
    ['manifest', 'frame', 20, 22],
    ['manifest', 'body', 22, 24],
    ['unknownRecord', 'frame', 24, 26],
    ['entry', 'frame', 26, 28],
    ['entry', 'body', 28, 29],
  ]);
});

test('describeVaultLayout: レコードの数は u16、中身の長さは u8 で読む', () => {
  // 256 件のレコード (record_count 0x0100) と、中身の長さ 255 のレコード。
  const records = [record(1, 255), ...new Array(255).fill(record(0, 0))];
  const bytes = vault([], records);
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.match(detailOf(layout, 'recordCount', 'frame'), /record_count 256/);
  assert.match(detailOf(layout, 'manifest', 'frame'), /tag 1 \/ len 255/);
  assertCoversWithoutGaps(bytes, layout);
});

test('describeVaultLayout: スロットの中身の長さは u16 で読む', () => {
  const bytes = vault([slot(2, 3, 0x0102)], []);
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout).slice(2, 4), [
    ['slot2', 'frame', 15, 19],
    ['slot2', 'body', 19, 19 + 0x0102],
  ]);
});

test('describeVaultLayout: 部分配列のビューは、ビューの中のオフセットで分ける', () => {
  const buffer = new Uint8Array(SAMPLE.length + 5);
  buffer.fill(0xee, 0, 5);
  buffer.set(SAMPLE, 5);
  const layout = describeVaultLayout(buffer.subarray(5));
  assert.equal(layout.error, undefined);
  assert.deepEqual(shapes(layout), SAMPLE_SHAPES);
});

// 平文で読める値。

test('describeVaultLayout: ヘッダーの magic、version、suite_id、世代を読む', () => {
  const detail = detailOf(describeVaultLayout(SAMPLE), 'header', 'frame');
  assert.match(detail, /magic FVAU/);
  assert.match(detail, /version 1/);
  assert.match(detail, /suite_id 1 \(XChaCha20-Poly1305\)/);
  assert.match(detail, /epoch_id 3(?!\d)/);
});

const suiteCases: [number, string][] = [
  [1, 'XChaCha20-Poly1305'],
  [2, 'AES-256-GCM-SIV'],
  [0, '未知'],
  [3, '未知'],
];
for (const [suiteId, name] of suiteCases) {
  test(`describeVaultLayout: suite_id ${suiteId} の名前は ${name}`, () => {
    const bytes = SAMPLE.slice();
    bytes[5] = suiteId;
    const detail = detailOf(describeVaultLayout(bytes), 'header', 'frame');
    assert.ok(detail.includes(`suite_id ${suiteId} (${name})`), detail);
  });
}

test('describeVaultLayout: 世代は u64 のビッグエンディアンで読む', () => {
  const bytes = Uint8Array.from([...header(0xffffffffffffffffn), 0, 0, 0]);
  const detail = detailOf(describeVaultLayout(bytes), 'header', 'frame');
  assert.match(detail, /epoch_id 18446744073709551615/);
  const ordered = Uint8Array.from([...header(0x0102n), 0, 0, 0]);
  assert.match(
    detailOf(describeVaultLayout(ordered), 'header', 'frame'),
    /epoch_id 258(?!\d)/,
  );
});

test('describeVaultLayout: Slot 0 の中身から Argon2id のパラメータを読む', () => {
  const detail = detailOf(describeVaultLayout(SAMPLE), 'slot0', 'body');
  assert.match(detail, /m_cost 47104 KiB \/ t_cost 1 \/ p_cost 1/);
});

test('describeVaultLayout: Slot 0 のパラメータは符号なしの 32 ビットで読む', () => {
  const bytes = vault(
    [slot(0, 1, 12, slot0Body(0xffffffff, 0x80000000, 4))],
    [],
  );
  const detail = detailOf(describeVaultLayout(bytes), 'slot0', 'body');
  assert.match(
    detail,
    /m_cost 4294967295 KiB \/ t_cost 2147483648 \/ p_cost 4/,
  );
});

test('describeVaultLayout: Slot 0 の中身が 12 バイトに満たない場合も、例外を投げずに区間を分ける', () => {
  const bytes = vault([slot(0, 1, 11)], []);
  const layout = describeVaultLayout(bytes);
  assert.equal(layout.error, undefined);
  assert.doesNotMatch(detailOf(layout, 'slot0', 'body'), /m_cost/);
  assert.deepEqual(shapes(layout).slice(2, 4), [
    ['slot0', 'frame', 15, 19],
    ['slot0', 'body', 19, 30],
  ]);
});

// 構造をたどれないファイル。

test('describeVaultLayout: 空のファイルは区間が無く、理由を返す', () => {
  const layout = describeVaultLayout(new Uint8Array(0));
  assert.deepEqual(layout.segments, []);
  assert.notEqual(layout.error, undefined);
});

test('describeVaultLayout: ヘッダーに満たないファイルは、全体が未解析になる', () => {
  for (const length of [1, 13]) {
    const layout = describeVaultLayout(SAMPLE.slice(0, length));
    assert.deepEqual(shapes(layout), [['unparsed', 'body', 0, length]]);
    assert.notEqual(layout.error, undefined);
  }
});

test('describeVaultLayout: magic が違うファイルは、ヘッダーの後ろを解析しない', () => {
  const bytes = SAMPLE.slice();
  bytes[0] = 0x00;
  const layout = describeVaultLayout(bytes);
  assert.deepEqual(shapes(layout), [
    ['header', 'frame', 0, 14],
    ['unparsed', 'body', 14, SAMPLE.length],
  ]);
  assert.notEqual(layout.error, undefined);
  // 印字できない値は `.` で示す。
  assert.match(detailOf(layout, 'header', 'frame'), /magic \.VAU/);
});

test('describeVaultLayout: version が 1 でないファイルは、ヘッダーの後ろを解析しない', () => {
  for (const version of [0, 2, 255]) {
    const bytes = SAMPLE.slice();
    bytes[4] = version;
    const layout = describeVaultLayout(bytes);
    assert.deepEqual(shapes(layout), [
      ['header', 'frame', 0, 14],
      ['unparsed', 'body', 14, SAMPLE.length],
    ]);
    assert.notEqual(layout.error, undefined, `version ${version}`);
  }
});

/** 途中で切れたファイルの、切る位置と、未解析の区間が始まる位置。位置は `SAMPLE` の配置による。 */
const truncationCases: [string, number, number][] = [
  ['slot_count の前 (ヘッダーだけ)', 14, 14],
  ['スロットの枠の途中', 17, 15],
  ['スロットの中身の途中', 100, 15],
  ['2 つ目のスロットの中身の途中', 200, 119],
  ['record_count の途中', 228, 227],
  ['レコードの枠の途中', 230, 229],
  ['レコードの中身の途中', 300, 281],
  ['最後のレコードの中身の途中', 334, 313],
];
for (const [name, length, unparsedStart] of truncationCases) {
  test(`describeVaultLayout: ${name}で切れたファイル`, () => {
    const bytes = SAMPLE.slice(0, length);
    const layout = describeVaultLayout(bytes);
    assert.notEqual(layout.error, undefined);
    const expected = SAMPLE_SHAPES.filter(
      ([, , , end]) => end <= unparsedStart,
    );
    if (unparsedStart < length) {
      expected.push(['unparsed', 'body', unparsedStart, length]);
    }
    assert.deepEqual(shapes(layout), expected);
    assertCoversWithoutGaps(bytes, layout);
  });
}

test('describeVaultLayout: 最後のレコードの後ろの余分なバイトは、未解析になる', () => {
  const bytes = Uint8Array.from([...SAMPLE, 0x00, 0x01]);
  const layout = describeVaultLayout(bytes);
  assert.notEqual(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ...SAMPLE_SHAPES,
    ['unparsed', 'body', SAMPLE.length, SAMPLE.length + 2],
  ]);
});

test('describeVaultLayout: 宣言より多いスロットの数は、足りない位置から未解析になる', () => {
  // slot_count を 3 にすると、3 つ目のスロットの枠を record_count (00 03) と最初のレコードの枠 (01 32) から読む。
  // 読んだ len (0x0132 = 306) の中身が末尾を超えるため、そのスロットの先頭 (227) から未解析になる。
  const bytes = SAMPLE.slice();
  bytes[14] = 3;
  const layout = describeVaultLayout(bytes);
  assert.notEqual(layout.error, undefined);
  assert.deepEqual(shapes(layout), [
    ...SAMPLE_SHAPES.slice(0, 6),
    ['unparsed', 'body', 227, SAMPLE.length],
  ]);
});

test('describeVaultLayout: 不正な入力でも例外を投げない', () => {
  const inputs = [
    bytesOf(0x46, 0x56, 0x41, 0x55),
    Uint8Array.from([...header(1n), 0xff]),
    Uint8Array.from([...header(1n), 0, 0xff, 0xff]),
    Uint8Array.from([...header(1n), 1, 0, 1, 0xff, 0xff]),
    new Uint8Array(64).fill(0xff),
  ];
  for (const input of inputs) {
    const layout = describeVaultLayout(input);
    assert.notEqual(layout.error, undefined);
    assertCoversWithoutGaps(input, layout);
  }
});
