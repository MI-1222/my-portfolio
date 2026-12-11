/**
 * Vault ファイルを持ち出した者 (L1) が、ファイルのバイト列だけで行う操作。
 *
 * 平文の探索、改ざんする位置の算出と 1 ビットの反転、平文で読める構造の要約、巻き戻しの候補の選び出しを扱う。
 * 復号と解錠はしない。結果は画面の表示と、保管先への書き戻しの元になる。
 */

import {
  describeVaultLayout,
  type SegmentKind,
  type VaultSegment,
} from './vaultLayout';
import type { VaultMetadata } from './vaultSdk';

/** 改ざんする位置の種類。 */
export type TamperTargetId =
  | 'magic'
  | 'version'
  | 'epoch'
  | 'slot0Tag'
  | 'slot2Tag'
  | 'manifestTag'
  | 'entryTag';

/** 改ざんする位置 1 つ。 */
export interface TamperTarget {
  readonly id: TamperTargetId;
  /** 位置の名前。 */
  readonly label: string;
  /** 反転するバイトのオフセット。 */
  readonly offset: number;
}

/** Slot 0 の Argon2id のパラメータ。 */
export interface Argon2Parameters {
  /** メモリ (KiB)。 */
  readonly mCost: number;
  /** 反復回数。 */
  readonly tCost: number;
  /** レーン数。 */
  readonly pCost: number;
}

/** KEK スロットの枠から読める値。 */
export interface VisibleSlot {
  readonly slotId: number;
  readonly kdfKind: number;
  /** 中身のバイト長。 */
  readonly length: number;
}

/** 復号せずに、ファイルの構造から読める値。 */
export interface VisibleStructure {
  /** ファイルのバイト長。 */
  readonly fileLength: number;
  /** KEK スロットの並び。 */
  readonly slots: readonly VisibleSlot[];
  /** Slot 0 のパラメータ。Slot 0 が無いか、中身が 12 バイトに満たない場合は `undefined`。 */
  readonly argon2: Argon2Parameters | undefined;
  /** レコードごとの中身のバイト長 (tag を問わない)。 */
  readonly recordLengths: readonly number[];
  /** 末尾まで構造をたどれたか。 */
  readonly complete: boolean;
}

/** 平文の探索で一致した位置 1 つ。 */
export interface PlaintextMatch {
  /** 一致した先頭のオフセット。 */
  readonly offset: number;
  /** 一致した先頭を含む区間の名前 ({@link describeVaultLayout} の区間の `label`)。 */
  readonly region: string;
}

/** 攻撃者が持ち出したファイル 1 つ。 */
export interface FileSnapshot {
  /** ファイルのバイト列。 */
  readonly bytes: Uint8Array;
  /** ヘッダーの世代。 */
  readonly epoch: bigint;
}

/** ヘッダーのバイト長。 */
const HEADER_LENGTH = 14;

/** 中身の末尾 (認証タグ) を改ざんする候補と、対応する区間の種類。並びが候補の順になる。 */
const TAG_TARGETS: readonly {
  readonly id: TamperTargetId;
  readonly label: string;
  readonly kind: SegmentKind;
}[] = [
  { id: 'slot0Tag', label: 'Slot 0 (パスワード) の認証タグ', kind: 'slot0' },
  {
    id: 'slot2Tag',
    label: 'Slot 2 (リカバリーコード) の認証タグ',
    kind: 'slot2',
  },
  { id: 'manifestTag', label: 'マニフェストの認証タグ', kind: 'manifest' },
  { id: 'entryTag', label: 'エントリのチャンクの認証タグ', kind: 'entry' },
];

/** KEK スロットの区間の種類。 */
const SLOT_KINDS: ReadonlySet<SegmentKind> = new Set([
  'slot0',
  'slot1',
  'slot2',
  'unknownSlot',
]);

/** レコードの区間の種類。 */
const RECORD_KINDS: ReadonlySet<SegmentKind> = new Set([
  'manifest',
  'entry',
  'unknownRecord',
]);

/** Slot 0 の中身の先頭 12 バイトから、Argon2id のパラメータを読む。 */
function readArgon2(
  view: DataView,
  segments: readonly VaultSegment[],
): Argon2Parameters | undefined {
  const body = segments.find(
    (segment) => segment.kind === 'slot0' && segment.role === 'body',
  );
  if (!body || body.end - body.start < 12) {
    return undefined;
  }
  return {
    mCost: view.getUint32(body.start),
    tCost: view.getUint32(body.start + 4),
    pCost: view.getUint32(body.start + 8),
  };
}

/**
 * `haystack` の中で `needle` と一致する位置を、すべて返す。重なる一致も数える。
 *
 * @param haystack 探す対象のバイト列。
 * @param needle 探すバイト列。空の場合は一致なしとする。
 * @returns 一致した先頭のオフセットの昇順の配列。
 */
export function findBytes(haystack: Uint8Array, needle: Uint8Array): number[] {
  const offsets: number[] = [];
  if (needle.length === 0) {
    return offsets;
  }
  const last = haystack.length - needle.length;
  for (let start = 0; start <= last; start += 1) {
    let matched = true;
    for (let index = 0; index < needle.length; index += 1) {
      if (haystack[start + index] !== needle[index]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      offsets.push(start);
    }
  }
  return offsets;
}

/**
 * ファイルから平文のバイト列を探し、一致した位置と、その位置を含む区間の名前を返す。
 *
 * 区間は {@link describeVaultLayout} で分ける。区間はファイル全体を覆うため、
 * 構造をたどれない部分の一致は、「未解析」の区間に入る。どの区間にも入らない位置は、「不明」とする。
 *
 * @param bytes 探す対象のファイル。
 * @param needle 探すバイト列。空の場合は一致なしとする。
 * @returns 一致した位置の昇順の配列。重なる一致も含む。
 */
export function locatePlaintext(
  bytes: Uint8Array,
  needle: Uint8Array,
): PlaintextMatch[] {
  const offsets = findBytes(bytes, needle);
  if (offsets.length === 0) {
    return [];
  }
  const { segments } = describeVaultLayout(bytes);
  return offsets.map((offset) => ({
    offset,
    region:
      segments.find(
        (segment) => segment.start <= offset && offset < segment.end,
      )?.label ?? '不明',
  }));
}

/**
 * 改ざんする位置の候補を、ファイルの構造から求める。
 *
 * ヘッダーの `magic`、`version`、`epoch_id` (最下位のバイト) と、Slot 0、Slot 2、マニフェスト、
 * 先頭のエントリのチャンクの中身の末尾のバイト (認証タグ) を、この順に返す。
 * Argon2id のパラメータは、壊すと鍵の導出が長くなりうるため、候補にしない。
 * ファイルに無い区間の候補は含めない。ヘッダーに満たないファイルでは空になる。
 *
 * @param bytes Vault ファイルのバイト列。
 * @returns 候補の配列。
 */
export function listTamperTargets(bytes: Uint8Array): TamperTarget[] {
  if (bytes.length < HEADER_LENGTH) {
    return [];
  }
  const targets: TamperTarget[] = [
    { id: 'magic', label: 'ヘッダーの magic', offset: 0 },
    { id: 'version', label: 'ヘッダーの version', offset: 4 },
    { id: 'epoch', label: 'ヘッダーの世代 (epoch_id)', offset: 13 },
  ];
  const bodies = describeVaultLayout(bytes).segments.filter(
    (segment) => segment.role === 'body',
  );
  for (const { id, label, kind } of TAG_TARGETS) {
    const body = bodies.find((segment) => segment.kind === kind);
    if (body) {
      targets.push({ id, label, offset: body.end - 1 });
    }
  }
  return targets;
}

/**
 * `offset` のバイトの最下位のビットを反転した複製を返す。元の配列は変えない。
 *
 * @param bytes 元のバイト列。
 * @param offset 反転するバイトの位置。
 * @returns 反転した複製。
 * @throws {RangeError} `offset` が整数でないか、範囲外の場合。
 */
export function flipLowestBit(bytes: Uint8Array, offset: number): Uint8Array {
  if (!Number.isInteger(offset) || offset < 0 || offset >= bytes.length) {
    throw new RangeError('反転する位置がファイルの範囲外です。');
  }
  const flipped = new Uint8Array(bytes);
  flipped[offset] = (flipped[offset] ?? 0) ^ 0x01;
  return flipped;
}

/**
 * 復号せずに読める構造 (スロットの枠、Slot 0 のパラメータ、レコードの長さ) を要約する。
 * 例外は投げず、たどれなかった部分は含めない。
 *
 * @param bytes Vault ファイルのバイト列。
 * @returns 読めた値。
 */
export function readVisibleStructure(bytes: Uint8Array): VisibleStructure {
  const layout = describeVaultLayout(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = layout.segments.filter((segment) => segment.role === 'frame');

  const slots: VisibleSlot[] = frames
    .filter((segment) => SLOT_KINDS.has(segment.kind))
    .map((segment) => ({
      slotId: view.getUint8(segment.start),
      kdfKind: view.getUint8(segment.start + 1),
      length: view.getUint16(segment.start + 2),
    }));

  const recordLengths = frames
    .filter((segment) => RECORD_KINDS.has(segment.kind))
    .map((segment) => view.getUint8(segment.start + 1));

  return {
    fileLength: bytes.length,
    slots,
    argon2: readArgon2(view, layout.segments),
    recordLengths,
    complete: layout.error === undefined,
  };
}

/**
 * 持ち出したファイルのうち、世代が `currentEpoch` より小さいものを、持ち出した順に返す。
 *
 * @param snapshots 持ち出した順のファイル。
 * @param currentEpoch 保管先にあるファイルの世代。
 * @returns 巻き戻しに使えるファイル。
 */
export function olderSnapshots(
  snapshots: readonly FileSnapshot[],
  currentEpoch: bigint,
): FileSnapshot[] {
  return snapshots.filter((snapshot) => snapshot.epoch < currentEpoch);
}

/** メタデータの読み取りの結果。 */
export interface MetadataResult {
  /** SDK の `readVaultMetadata` の戻り値。失敗した場合は `undefined`。 */
  readonly sdkOutput: VaultMetadata | undefined;
  /** `readVaultMetadata` が投げた例外の名前とメッセージ。成功した場合は `undefined`。 */
  readonly sdkError: string | undefined;
  /** ファイルの構造から読める値。 */
  readonly structure: VisibleStructure;
}

/**
 * SDK のヘッダーの読み取りと、構造の要約を並べる。
 *
 * SDK が拒んだファイル (改ざんしたヘッダーなど) でも、構造から読める値は返す。
 * SDK の例外は投げずに、`Error` であれば「名前: メッセージ」、それ以外は「不明な例外」の文字列にする。
 *
 * @param readVaultMetadata SDK の `readVaultMetadata`。
 * @param bytes Vault ファイルのバイト列。
 * @returns SDK の戻り値か例外の文字列と、構造の要約。
 */
export function readMetadataResult(
  readVaultMetadata: (_vault: Uint8Array) => VaultMetadata,
  bytes: Uint8Array,
): MetadataResult {
  let sdkOutput: VaultMetadata | undefined;
  let sdkError: string | undefined;
  try {
    sdkOutput = readVaultMetadata(bytes);
  } catch (error) {
    sdkError =
      error instanceof Error ? `${error.name}: ${error.message}` : '不明な例外';
  }
  return { sdkOutput, sdkError, structure: readVisibleStructure(bytes) };
}
