/**
 * Vault ファイル (フォーマットバージョン 1) のバイト列を、ヘッダー、KEK スロット、レコードの区間に分ける。
 *
 * 復号はせず、平文で読める構造 (長さとタグ) だけをたどる。hex 表示の色分けと、区間の一覧の元になる。
 */

/** 区間の種類。色分けの単位である。 */
export type SegmentKind =
  | 'header'
  | 'slotCount'
  | 'slot0'
  | 'slot1'
  | 'slot2'
  | 'unknownSlot'
  | 'recordCount'
  | 'manifest'
  | 'entry'
  | 'unknownRecord'
  | 'unparsed';

/**
 * 区間の役割。
 * `frame` は ID、長さ、タグなどの枠の部分で、`body` は中身の部分である。
 */
export type SegmentRole = 'frame' | 'body';

/** ファイルの連続した区間 1 つ。 */
export interface VaultSegment {
  /** 区間の種類。 */
  readonly kind: SegmentKind;
  /** 枠か中身か。 */
  readonly role: SegmentRole;
  /** 先頭のオフセット (バイト)。 */
  readonly start: number;
  /** 末尾のオフセット (バイト、この位置を含まない)。 */
  readonly end: number;
  /** 区間の名前。 */
  readonly label: string;
  /** 平文で読める値や、区間の説明。 */
  readonly detail: string;
}

/** {@link describeVaultLayout} の結果。 */
export interface VaultLayout {
  /**
   * 先頭から末尾までを隙間なく覆う区間の並び。長さ 0 の区間は含まない。
   * 空のバイト列では空になる。
   */
  readonly segments: readonly VaultSegment[];
  /** 構造をたどれなかった理由。たどれた場合は `undefined`。 */
  readonly error: string | undefined;
}

/** ヘッダーのバイト長。 */
const HEADER_LENGTH = 14;

/** 解析できるフォーマットバージョン。 */
const SUPPORTED_VERSION = 1;

/** スロットの枠 (`slot_id`、`kdf_kind`、`len`) のバイト長。 */
const SLOT_FRAME_LENGTH = 4;

/** レコードの枠 (`tag`、`len`) のバイト長。 */
const RECORD_FRAME_LENGTH = 2;

/** エントリのチャンクを表すレコードの `tag`。 */
const ENTRY_CHUNK_TAG = 1;

/** ヘッダー先頭の `magic` (`FVAU`)。 */
const MAGIC = [0x46, 0x56, 0x41, 0x55] as const;

/** `suite_id` ごとの、エントリの暗号の名前。 */
const SUITE_NAMES: Readonly<Record<number, string>> = {
  1: 'XChaCha20-Poly1305',
  2: 'AES-256-GCM-SIV',
};

/** `suite_id` に対応する暗号の名前。未知の値は「未知」を返す。 */
function suiteName(suiteId: number): string {
  return SUITE_NAMES[suiteId] ?? '未知';
}

/** 先頭 4 バイトが `magic` と一致するか。 */
function hasMagic(bytes: Uint8Array): boolean {
  return MAGIC.every((value, index) => bytes[index] === value);
}

/** 先頭 4 バイトを ASCII の文字列にする。印字できない値は `.` にする。 */
function magicText(bytes: Uint8Array): string {
  return Array.from(bytes.subarray(0, 4), (value) =>
    value >= 0x20 && value < 0x7f ? String.fromCharCode(value) : '.',
  ).join('');
}

/**
 * スロットの種類と、中身の説明を求める。
 * Slot 0 の鍵導出のパラメータは平文で書かれているため、値を読み取る。
 */
function describeSlot(
  slotId: number,
  view: DataView,
  bodyStart: number,
  bodyLength: number,
): { kind: SegmentKind; label: string; bodyDetail: string } {
  switch (slotId) {
    case 0: {
      const parameters =
        bodyLength >= 12
          ? `m_cost ${view.getUint32(bodyStart)} KiB / t_cost ${view.getUint32(bodyStart + 4)} / p_cost ${view.getUint32(bodyStart + 8)}`
          : 'パラメータの長さが足りません。';
      return {
        kind: 'slot0',
        label: 'Slot 0 (マスターパスワード)',
        bodyDetail: `Argon2id: ${parameters}。続く salt、nonce、DEK を包んだ暗号文とタグも含みます。`,
      };
    }
    case 1:
      return {
        kind: 'slot1',
        label: 'Slot 1 (WebAuthn PRF)',
        bodyDetail:
          'HKDF-SHA256 の salt、nonce、DEK を包んだ暗号文とタグ。この Playground では使いません。',
      };
    case 2:
      return {
        kind: 'slot2',
        label: 'Slot 2 (リカバリーコード)',
        bodyDetail: 'HKDF-SHA256 の salt、nonce、DEK を包んだ暗号文とタグ。',
      };
    default:
      return {
        kind: 'unknownSlot',
        label: `未知のスロット (slot_id ${slotId})`,
        bodyDetail: '解錠に使わず、解釈せずに保持される部分。',
      };
  }
}

/**
 * Vault ファイルのバイト列を、区間に分ける。
 *
 * 構造として読めない位置からは、残りを `unparsed` の 1 区間にして、`error` に理由を入れる。
 * 例外は投げない。ヘッダーの `version` が 1 でない場合は、本体を解析しない。
 *
 * @param bytes Vault ファイルのバイト列。
 * @returns 区間の並びと、構造をたどれなかった理由。
 */
export function describeVaultLayout(bytes: Uint8Array): VaultLayout {
  const segments: VaultSegment[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  /** 長さ 0 でない区間を追加する。 */
  const push = (
    kind: SegmentKind,
    role: SegmentRole,
    start: number,
    end: number,
    label: string,
    detail: string,
  ): void => {
    if (end > start) {
      segments.push({ kind, role, start, end, label, detail });
    }
  };

  /** `start` から末尾までを未解析の区間にして、結果を返す。 */
  const giveUp = (start: number, error: string): VaultLayout => {
    push(
      'unparsed',
      'body',
      start,
      bytes.length,
      '未解析',
      '構造としてたどれなかった部分。',
    );
    return { segments, error };
  };

  if (bytes.length === 0) {
    return { segments, error: 'ファイルが空です。' };
  }
  if (bytes.length < HEADER_LENGTH) {
    return giveUp(0, 'ヘッダーの 14 バイトに満たないファイルです。');
  }

  const version = view.getUint8(4);
  const suiteId = view.getUint8(5);
  const epoch = view.getBigUint64(6);
  push(
    'header',
    'frame',
    0,
    HEADER_LENGTH,
    'ヘッダー',
    `magic ${magicText(bytes)} / version ${version} / suite_id ${suiteId} (${suiteName(suiteId)}) / epoch_id ${epoch}`,
  );
  if (!hasMagic(bytes)) {
    return giveUp(HEADER_LENGTH, 'magic が FVAU と一致しません。');
  }
  if (version !== SUPPORTED_VERSION) {
    return giveUp(
      HEADER_LENGTH,
      `version ${version} は解析の対象外です (対象は 1)。`,
    );
  }

  let cursor = HEADER_LENGTH;
  if (cursor + 1 > bytes.length) {
    return giveUp(cursor, 'slot_count がありません。');
  }
  const slotCount = view.getUint8(cursor);
  push(
    'slotCount',
    'frame',
    cursor,
    cursor + 1,
    'スロットの数',
    `slot_count ${slotCount}`,
  );
  cursor += 1;

  for (let index = 0; index < slotCount; index += 1) {
    const slotStart = cursor;
    if (slotStart + SLOT_FRAME_LENGTH > bytes.length) {
      return giveUp(
        slotStart,
        `スロット ${index} の枠の途中で終わっています。`,
      );
    }
    const slotId = view.getUint8(slotStart);
    const kdfKind = view.getUint8(slotStart + 1);
    const bodyLength = view.getUint16(slotStart + 2);
    const bodyStart = slotStart + SLOT_FRAME_LENGTH;
    const bodyEnd = bodyStart + bodyLength;
    if (bodyEnd > bytes.length) {
      return giveUp(
        slotStart,
        `スロット ${index} の中身の途中で終わっています。`,
      );
    }
    const { kind, label, bodyDetail } = describeSlot(
      slotId,
      view,
      bodyStart,
      bodyLength,
    );
    push(
      kind,
      'frame',
      slotStart,
      bodyStart,
      label,
      `slot_id ${slotId} / kdf_kind ${kdfKind} / len ${bodyLength}`,
    );
    push(kind, 'body', bodyStart, bodyEnd, label, bodyDetail);
    cursor = bodyEnd;
  }

  if (cursor + 2 > bytes.length) {
    return giveUp(cursor, 'record_count がありません。');
  }
  const recordCount = view.getUint16(cursor);
  push(
    'recordCount',
    'frame',
    cursor,
    cursor + 2,
    'レコードの数',
    `record_count ${recordCount}`,
  );
  cursor += 2;

  let manifestSeen = false;
  for (let index = 0; index < recordCount; index += 1) {
    const recordStart = cursor;
    if (recordStart + RECORD_FRAME_LENGTH > bytes.length) {
      return giveUp(
        recordStart,
        `レコード ${index} の枠の途中で終わっています。`,
      );
    }
    const tag = view.getUint8(recordStart);
    const payloadLength = view.getUint8(recordStart + 1);
    const payloadStart = recordStart + RECORD_FRAME_LENGTH;
    const payloadEnd = payloadStart + payloadLength;
    if (payloadEnd > bytes.length) {
      return giveUp(
        recordStart,
        `レコード ${index} の中身の途中で終わっています。`,
      );
    }
    let kind: SegmentKind;
    let label: string;
    let payloadDetail: string;
    if (tag !== ENTRY_CHUNK_TAG) {
      kind = 'unknownRecord';
      label = `未知のレコード (tag ${tag})`;
      payloadDetail = '解釈せずに保持される部分。';
    } else if (!manifestSeen) {
      manifestSeen = true;
      kind = 'manifest';
      label = 'マニフェストのチャンク';
      payloadDetail =
        'nonce、暗号文、認証タグ。先頭の tag 1 のレコードが、マニフェストの先頭のチャンクになります。復号するまで中身は読めません。';
    } else {
      kind = 'entry';
      label = 'エントリのチャンク';
      payloadDetail =
        'nonce、暗号文、認証タグ。エントリが多いとマニフェストも複数のチャンクになり、その続きがここに並びます。復号するまで、エントリとの区別はつきません。';
    }
    push(
      kind,
      'frame',
      recordStart,
      payloadStart,
      label,
      `tag ${tag} / len ${payloadLength}`,
    );
    push(kind, 'body', payloadStart, payloadEnd, label, payloadDetail);
    cursor = payloadEnd;
  }

  if (cursor < bytes.length) {
    return giveUp(cursor, '最後のレコードの後ろに余分なバイトがあります。');
  }
  return { segments, error: undefined };
}
