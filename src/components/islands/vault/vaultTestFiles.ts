/**
 * テストのための、Vault ファイル (フォーマット v1) のバイト列を手で組み立てる補助。
 *
 * 中身は暗号化しておらず、区間の位置と長さだけが仕様の配置に従う。本体のコードからは import しない。
 */

/** 数値の並びから、バイト列を作る。 */
export const bytesOf = (...values: number[]): Uint8Array =>
  Uint8Array.from(values);
/** 文字列を UTF-8 のバイト列にする。 */
export const utf8 = (text: string): Uint8Array =>
  new TextEncoder().encode(text);

/** ヘッダー (14 バイト)。magic、version 1、suite_id 1、世代 (u64、ビッグエンディアン) の順である。 */
export function header(
  epoch: bigint,
  magic = [0x46, 0x56, 0x41, 0x55],
): number[] {
  const out = [...magic, 1, 1];
  for (let shift = 56n; shift >= 0n; shift -= 8n) {
    out.push(Number((epoch >> shift) & 0xffn));
  }
  return out;
}

/**
 * KEK スロット (`slot_id | kdf | len (u16) | 中身`)。
 * 中身は `body` で始まり、残りを 0xaa で埋めて `length` バイトにする。
 */
export function slot(
  slotId: number,
  kdfKind: number,
  length: number,
  body?: number[],
): number[] {
  const content = body ?? [];
  const padded = [...content, ...new Array(length - content.length).fill(0xaa)];
  return [slotId, kdfKind, length >> 8, length & 0xff, ...padded];
}

/** Slot 0 の中身の先頭 12 バイト。Argon2id の m_cost、t_cost、p_cost (u32、ビッグエンディアン) の順である。 */
export function slot0Body(
  memoryKib: number,
  iterations: number,
  parallelism: number,
): number[] {
  const u32 = (value: number): number[] => [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
  return [...u32(memoryKib), ...u32(iterations), ...u32(parallelism)];
}

/** レコード (`tag | len (u8) | 中身`)。中身は 0xbb で埋める。 */
export function record(tag: number, length: number): number[] {
  return [tag, length, ...new Array(length).fill(0xbb)];
}

/** ヘッダー、スロットの数、スロット、レコードの数 (u16)、レコードを並べた Vault ファイル。 */
export function vault(
  slots: number[][],
  records: number[][],
  epoch = 3n,
): Uint8Array {
  return Uint8Array.from([
    ...header(epoch),
    slots.length,
    ...slots.flat(),
    records.length >> 8,
    records.length & 0xff,
    ...records.flat(),
  ]);
}

/**
 * すべての区間を持つ Vault。各区間の位置は次のとおり。
 * header 0-14, slot_count 14, slot0 15-119, slot2 119-227, record_count 227-229,
 * manifest 229-281, entry 281-313, entry 313-335.
 */
export const SAMPLE = vault(
  [slot(0, 1, 100, slot0Body(47104, 1, 1)), slot(2, 3, 104)],
  [record(1, 50), record(1, 30), record(1, 20)],
);
