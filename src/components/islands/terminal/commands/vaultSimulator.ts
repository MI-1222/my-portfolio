import { describeVaultLayout, type VaultLayout } from '../../vault/vaultLayout';

/** 擬似 Vault セッションの状態。 */
export type VaultSimPhase = 'uninitialized' | 'unlocked' | 'locked';

/** L1 改ざん・巻き戻し攻撃の種別。 */
export type TamperKind = 'record' | 'version' | 'magic' | 'rollback';

/** `tamper` 操作で受け付けるアクション。 */
export type TamperAction = TamperKind | 'restore';

/** 擬似 Vault シミュレータのエラー識別子。 */
export type VaultSimErrorCode =
  | 'invalidArgs'
  | 'notInitialized'
  | 'invalidState'
  | 'closed'
  | 'authenticationFailed'
  | 'unsupportedVersion'
  | 'executionFailed'
  | 'notFound'
  | 'cannotRollback';

/** 保存世代ごとのスナップショット。 */
export interface VaultSnapshot {
  /** 保存時の世代番号。 */
  readonly epoch: bigint;
  /** 当該世代に保存されていたエントリ群。 */
  readonly entries: Readonly<Record<string, string>>;
  /** 当該世代の擬似バイナリ列。 */
  readonly bytes: Uint8Array;
}

/** 擬似 Vault シミュレータの全体状態。 */
export interface VaultSimState {
  /** セッションの現在状態。 */
  readonly phase: VaultSimPhase;
  /** 作成時に設定した比較用パスフレーズ。 */
  readonly passphrase: string | undefined;
  /** 作成時に発行されたデモ用リカバリーコード。 */
  readonly recoveryCode: string | undefined;
  /** 現在保管されているファイルの世代番号。 */
  readonly epoch: bigint;
  /** ハンドルの世代番号 (解錠ごとに増加)。 */
  readonly generation: number;
  /** 現在有効なハンドル番号の 16 進表現 (`0x...`)。 */
  readonly handleHex: string | undefined;
  /** 解錠中のセッションメモリに展開されたエントリ群。 */
  readonly entries: Readonly<Record<string, string>>;
  /** 保管ファイル内に暗号化保存されているエントリ群。 */
  readonly storedEntries: Readonly<Record<string, string>>;
  /** 巻き戻し確認用に保持する過去の正常スナップショット列。 */
  readonly snapshots: readonly VaultSnapshot[];
  /** 現在保管されている擬似 Vault v1 バイナリ。 */
  readonly activeBytes: Uint8Array | undefined;
  /** 現在適用されている改ざん種別。 */
  readonly tamperKind: TamperKind | undefined;
  /** 改ざんを加えたバイト位置 (オフセット)。 */
  readonly tamperedOffset: number | undefined;
}

/** 擬似 Vault シミュレータの操作エラー情報。 */
export interface VaultSimError {
  /** エラー識別子 (SDK / Wasm 仕様に準拠)。 */
  readonly code: VaultSimErrorCode;
  /** エラーを検知または拒否した層。 */
  readonly layer: 'CLI' | 'SDK (JS)' | 'vault.wasm';
  /** 利用者向けの日本語説明。 */
  readonly message: string;
}

/** シミュレータ操作の共通結果型。 */
export type VaultSimResult<T> =
  | {
      readonly ok: true;
      readonly state: VaultSimState;
      readonly data: T;
    }
  | {
      readonly ok: false;
      readonly state: VaultSimState;
      readonly error: VaultSimError;
    };

/** `init` 成功時の結果データ。 */
export interface InitResultData {
  readonly epoch: bigint;
  readonly handleHex: string;
  readonly recoveryCode: string;
  readonly byteLength: number;
}

/** `unlock` 成功時の結果データ。 */
export interface UnlockResultData {
  readonly epoch: bigint;
  readonly handleHex: string;
  readonly entryCount: number;
  /** 巻き戻されたファイルで解錠してしまった場合に true。 */
  readonly rollbackOccurred: boolean;
}

/** `lock` 成功時の結果データ。 */
export interface LockResultData {
  readonly closedHandleHex: string;
}

/** `set` 成功時の結果データ。 */
export interface SetResultData {
  readonly key: string;
  readonly epoch: bigint;
  readonly byteLength: number;
  readonly updated: boolean;
}

/** `get` 成功時の結果データ。 */
export interface GetResultData {
  readonly key: string;
  readonly value: string;
  readonly handleHex: string;
}

/** `list` 成功時の結果データ。 */
export interface ListResultData {
  readonly keys: readonly string[];
  readonly epoch: bigint;
}

/** `tamper` 成功時の結果データ。 */
export interface TamperResultData {
  readonly action: TamperAction;
  readonly epoch: bigint;
  readonly tamperedOffset: number | undefined;
  readonly summary: string;
}

/** `inspect` 成功時の結果データ。 */
export interface InspectResultData {
  readonly epoch: bigint;
  readonly byteLength: number;
  readonly tamperKind: TamperKind | undefined;
  readonly tamperedOffset: number | undefined;
  readonly layout: VaultLayout;
  readonly hexPreview: string;
}

/** 擬似 Vault シミュレータの初期状態。 */
export const INITIAL_VAULT_SIM_STATE: VaultSimState = {
  phase: 'uninitialized',
  passphrase: undefined,
  recoveryCode: undefined,
  epoch: 0n,
  generation: 0,
  handleHex: undefined,
  entries: {},
  storedEntries: {},
  snapshots: [],
  activeBytes: undefined,
  tamperKind: undefined,
  tamperedOffset: undefined,
};

/** Vault v1 のヘッダー先頭 `magic` (`FVAU`)。 */
const VAULT_MAGIC = [0x46, 0x56, 0x41, 0x55] as const;

/** UTF-8 エンコーダ。 */
const textEncoder = new TextEncoder();

/** 32 ビット符号なし整数をビッグエンディアン 4 バイト配列へ変換する。 */
function encodeUint32BE(value: number): number[] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

/** 64 ビット符号なし整数をビッグエンディアン 8 バイト配列へ変換する。 */
function encodeUint64BE(value: bigint): number[] {
  const bytes: number[] = [];
  for (let shift = 56n; shift >= 0n; shift -= 8n) {
    bytes.push(Number((value >> shift) & 0xffn));
  }
  return bytes;
}

/** ハンドル表の世代と添字 0 から `u32` ハンドル表現を生成する。 */
function formatHandleHex(generation: number): string {
  const packed = ((generation << 8) | 0) >>> 0;
  return `0x${packed.toString(16).padStart(8, '0')}`;
}

/** 擬似暗号化チャンクのバイト列 (非ゼロの擬似ランダムパターン) を生成する。 */
function buildPseudoCipherBytes(length: number, seed: number): number[] {
  const out: number[] = [];
  let state = (seed ^ 0x5a3c) & 0xff;
  for (let i = 0; i < length; i += 1) {
    state = (state * 73 + 41 + i) & 0xff;
    out.push(state);
  }
  return out;
}

/** Vault フォーマット v1 仕様に沿った擬似バイナリ列を生成する。 */
function buildSimVaultBytes(
  epoch: bigint,
  entries: Readonly<Record<string, string>>,
): Uint8Array {
  const epochSeed = Number(epoch & 0xffn);

  // ヘッダー (14 B): magic(4) | version(1) | suite_id(1) | epoch_id(8)。
  const header = [...VAULT_MAGIC, 1, 1, ...encodeUint64BE(epoch)];

  // Slot 0 (Argon2id: m_cost=47104 KiB, t_cost=1, p_cost=1)
  const slot0BodyLen = 64;
  const slot0Header = [
    ...encodeUint32BE(47104),
    ...encodeUint32BE(1),
    ...encodeUint32BE(1),
  ];
  const slot0Rest = buildPseudoCipherBytes(
    slot0BodyLen - slot0Header.length,
    epochSeed + 1,
  );
  const slot0 = [
    0,
    1,
    slot0BodyLen >> 8,
    slot0BodyLen & 0xff,
    ...slot0Header,
    ...slot0Rest,
  ];

  // Slot 2 (HKDF-SHA256 リカバリーコード)。
  const slot2BodyLen = 52;
  const slot2 = [
    2,
    3,
    slot2BodyLen >> 8,
    slot2BodyLen & 0xff,
    ...buildPseudoCipherBytes(slot2BodyLen, epochSeed + 2),
  ];

  // レコード列: 先頭がマニフェスト、続いて各エントリのチャンク (tag=1)。
  const manifestLen = 48;
  const manifestRecord = [
    1,
    manifestLen,
    ...buildPseudoCipherBytes(manifestLen, epochSeed + 10),
  ];

  const entryRecords = Object.entries(entries).map(([key, value], index) => {
    const plainBytes =
      textEncoder.encode(key).length + textEncoder.encode(value).length;
    // nonce(24) + 暗号文 + AEADタグ(16) の概算長を u8 上限 (240) 内に収める。
    const chunkLen = Math.min(240, Math.max(44, plainBytes + 40));
    return [
      1,
      chunkLen,
      ...buildPseudoCipherBytes(chunkLen, epochSeed + 20 + index),
    ];
  });

  const allRecords = [manifestRecord, ...entryRecords];
  const recordCount = allRecords.length;

  return Uint8Array.from([
    ...header,
    2,
    ...slot0,
    ...slot2,
    (recordCount >> 8) & 0xff,
    recordCount & 0xff,
    ...allRecords.flat(),
  ]);
}

/** バイト列の Hex プレビュー文字列 (先頭 32 バイトおよび末尾 16 バイト) を整形する。 */
function formatHexPreview(bytes: Uint8Array): string {
  const formatSlice = (offsetStart: number, slice: Uint8Array): string => {
    const rows: string[] = [];
    for (let i = 0; i < slice.length; i += 16) {
      const chunk = slice.subarray(i, i + 16);
      const addr = (offsetStart + i).toString(16).padStart(4, '0');
      const hex = Array.from(chunk, (b) =>
        b.toString(16).padStart(2, '0'),
      ).join(' ');
      rows.push(`${addr}: ${hex}`);
    }
    return rows.join('\n');
  };

  if (bytes.length <= 48) {
    return formatSlice(0, bytes);
  }

  const head = formatSlice(0, bytes.subarray(0, 32));
  const tailOffset = bytes.length - 16;
  const tail = formatSlice(tailOffset, bytes.subarray(tailOffset));
  return `${head}\n  ...\n${tail}`;
}

/** エラー結果を生成する補助関数。 */
function fail<T>(
  state: VaultSimState,
  code: VaultSimErrorCode,
  layer: VaultSimError['layer'],
  message: string,
): VaultSimResult<T> {
  return {
    ok: false,
    state,
    error: { code, layer, message },
  };
}

/** 成功結果を生成する補助関数。 */
function succeed<T>(state: VaultSimState, data: T): VaultSimResult<T> {
  return {
    ok: true,
    state,
    data,
  };
}

/** 擬似 Vault を新規作成して解錠状態にする。 */
export function simInitVault(
  state: VaultSimState,
  passphrase: string,
  force = false,
): VaultSimResult<InitResultData> {
  const trimmed = passphrase.trim();
  if (!trimmed) {
    return fail(
      state,
      'invalidArgs',
      'CLI',
      'パスフレーズを指定してください (例: fv init test-pass)。※ 実際のパスワードは入力しないでください。',
    );
  }

  if (state.phase !== 'uninitialized' && !force) {
    return fail(
      state,
      'invalidState',
      'CLI',
      'すでに Vault が存在します。作り直す場合は --force を付けて実行してください。',
    );
  }

  const epoch = 1n;
  const nextGeneration = state.generation + 1;
  const handleHex = formatHandleHex(nextGeneration);
  const recoveryCode = `FV-DEMO-${String(nextGeneration).padStart(4, '0')}-9A3C`;
  const initialBytes = buildSimVaultBytes(epoch, {});

  const nextState: VaultSimState = {
    phase: 'unlocked',
    passphrase: trimmed,
    recoveryCode,
    epoch,
    generation: nextGeneration,
    handleHex,
    entries: {},
    storedEntries: {},
    snapshots: [{ epoch, entries: {}, bytes: initialBytes }],
    activeBytes: initialBytes,
    tamperKind: undefined,
    tamperedOffset: undefined,
  };

  return succeed(nextState, {
    epoch,
    handleHex,
    recoveryCode,
    byteLength: initialBytes.length,
  });
}

/** 施錠中の擬似 Vault をパスフレーズで解錠する。 */
export function simUnlockVault(
  state: VaultSimState,
  passphrase: string,
): VaultSimResult<UnlockResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。先に `fv init <passphrase>` を実行してください。',
      );
    case 'unlocked':
      return fail(
        state,
        'invalidState',
        'vault.wasm',
        'Vault はすでに解錠されています。再認証ややり直しは `fv lock` の後に実行してください。',
      );
    case 'locked': {
      if (!passphrase.trim()) {
        return fail(
          state,
          'invalidArgs',
          'CLI',
          '解錠用パスフレーズを指定してください (例: fv unlock test-pass)。',
        );
      }

      if (state.tamperKind === 'magic') {
        return fail(
          state,
          'executionFailed',
          'vault.wasm',
          'executionFailed: magic バイトが FVAU と一致せず、コンテナを解釈できませんでした。',
        );
      }

      if (state.tamperKind === 'version') {
        return fail(
          state,
          'unsupportedVersion',
          'vault.wasm',
          'unsupportedVersion: 未対応のフォーマットバージョンを検出しました (対応: v1)。',
        );
      }

      if (passphrase.trim() !== state.passphrase) {
        return fail(
          state,
          'authenticationFailed',
          'vault.wasm',
          'authenticationFailed: 認証に失敗しました (パスフレーズ誤り・タグ不一致を同一エラーで返却)。',
        );
      }

      if (state.tamperKind === 'record') {
        return fail(
          state,
          'authenticationFailed',
          'vault.wasm',
          'authenticationFailed: AEAD 認証タグ検証に失敗しました (1 バイト改ざんを検知)。',
        );
      }

      const nextGeneration = state.generation + 1;
      const handleHex = formatHandleHex(nextGeneration);
      const restoredEntries = { ...state.storedEntries };
      const rollbackOccurred = state.tamperKind === 'rollback';

      const nextState: VaultSimState = {
        ...state,
        phase: 'unlocked',
        generation: nextGeneration,
        handleHex,
        entries: restoredEntries,
      };

      return succeed(nextState, {
        epoch: state.epoch,
        handleHex,
        entryCount: Object.keys(restoredEntries).length,
        rollbackOccurred,
      });
    }
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 解錠中の擬似 Vault ハンドルを破棄して施錠状態にする。 */
export function simLockVault(
  state: VaultSimState,
): VaultSimResult<LockResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。',
      );
    case 'locked':
      return fail(
        state,
        'closed',
        'SDK (JS)',
        'closed: ハンドルはすでに施錠・破棄済みです。',
      );
    case 'unlocked': {
      const closedHandleHex =
        state.handleHex ?? formatHandleHex(state.generation);
      const nextState: VaultSimState = {
        ...state,
        phase: 'locked',
        handleHex: undefined,
        entries: {},
      };
      return succeed(nextState, { closedHandleHex });
    }
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 解錠中の擬似 Vault にエントリを追加・更新し、世代を 1 つ進めて保存する。 */
export function simSetVaultEntry(
  state: VaultSimState,
  key: string,
  value: string,
): VaultSimResult<SetResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。先に `fv init <passphrase>` を実行してください。',
      );
    case 'locked':
      return fail(
        state,
        'closed',
        'SDK (JS)',
        'closed: 施錠済みハンドルでの書き込みは SDK 層で拒否されました (`fv unlock <passphrase>` で再解錠)。',
      );
    case 'unlocked': {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        return fail(
          state,
          'invalidArgs',
          'CLI',
          'キー名と値を指定してください (例: fv set token demo-secret)。',
        );
      }

      const updated = Object.prototype.hasOwnProperty.call(
        state.entries,
        trimmedKey,
      );
      const nextEntries: Record<string, string> = {
        ...state.entries,
        [trimmedKey]: value,
      };
      const nextEpoch = state.epoch + 1n;
      const nextBytes = buildSimVaultBytes(nextEpoch, nextEntries);
      const nextSnapshots: VaultSnapshot[] = [
        ...state.snapshots,
        { epoch: nextEpoch, entries: { ...nextEntries }, bytes: nextBytes },
      ];

      const nextState: VaultSimState = {
        ...state,
        epoch: nextEpoch,
        entries: nextEntries,
        storedEntries: nextEntries,
        snapshots: nextSnapshots,
        activeBytes: nextBytes,
        tamperKind: undefined,
        tamperedOffset: undefined,
      };

      return succeed(nextState, {
        key: trimmedKey,
        epoch: nextEpoch,
        byteLength: nextBytes.length,
        updated,
      });
    }
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 解錠中の擬似 Vault から指定キーの秘密値を取得する。 */
export function simGetVaultEntry(
  state: VaultSimState,
  key: string,
): VaultSimResult<GetResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。先に `fv init <passphrase>` を実行してください。',
      );
    case 'locked':
      return fail(
        state,
        'closed',
        'SDK (JS)',
        'closed: 施錠・破棄済みハンドルでの読み取りは SDK 層で拒否されました。',
      );
    case 'unlocked': {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        return fail(
          state,
          'invalidArgs',
          'CLI',
          '取得するキー名を指定してください (例: fv get token)。',
        );
      }

      if (!Object.prototype.hasOwnProperty.call(state.entries, trimmedKey)) {
        return fail(
          state,
          'notFound',
          'CLI',
          `エントリ '${trimmedKey}' は存在しません。'fv list' で一覧を確認してください。`,
        );
      }

      return succeed(state, {
        key: trimmedKey,
        value: state.entries[trimmedKey],
        handleHex: state.handleHex ?? formatHandleHex(state.generation),
      });
    }
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 解錠中の擬似 Vault に格納されているキー一覧を取得する。 */
export function simListVaultEntries(
  state: VaultSimState,
): VaultSimResult<ListResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。',
      );
    case 'locked':
      return fail(
        state,
        'closed',
        'SDK (JS)',
        'closed: 施錠・破棄済みハンドルでの一覧取得は SDK 層で拒否されました。',
      );
    case 'unlocked':
      return succeed(state, {
        keys: Object.keys(state.entries),
        epoch: state.epoch,
      });
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 施錠中の擬似 Vault ファイルに対して改ざん・巻き戻し・修復を適用する。 */
export function simTamperVault(
  state: VaultSimState,
  action: TamperAction,
): VaultSimResult<TamperResultData> {
  switch (state.phase) {
    case 'uninitialized':
      return fail(
        state,
        'notInitialized',
        'CLI',
        'Vault がまだ作成されていません。先に `fv init <passphrase>` を実行してください。',
      );
    case 'unlocked':
      return fail(
        state,
        'invalidState',
        'CLI',
        'L1 改ざんは施錠中の保管ファイルに対して実行します。先に `fv lock` で施錠してください。',
      );
    case 'locked': {
      const latestSnapshot = state.snapshots[state.snapshots.length - 1];
      if (!latestSnapshot || !state.activeBytes) {
        return fail(
          state,
          'notInitialized',
          'CLI',
          '保管ファイルがありません。',
        );
      }

      if (action === 'restore') {
        const cleanBytes = new Uint8Array(latestSnapshot.bytes);
        const nextState: VaultSimState = {
          ...state,
          epoch: latestSnapshot.epoch,
          storedEntries: { ...latestSnapshot.entries },
          activeBytes: cleanBytes,
          tamperKind: undefined,
          tamperedOffset: undefined,
        };
        return succeed(nextState, {
          action,
          epoch: latestSnapshot.epoch,
          tamperedOffset: undefined,
          summary: `最新世代 (epoch ${latestSnapshot.epoch}) の正常ファイルへ修復しました。`,
        });
      }

      if (action === 'rollback') {
        if (state.snapshots.length < 2) {
          return fail(
            state,
            'cannotRollback',
            'CLI',
            '巻き戻し先の旧世代スナップショットがありません。解錠後に `fv set` で更新して世代を増やしてからお試しください。',
          );
        }
        const oldest = state.snapshots[0];
        const rolledBytes = new Uint8Array(oldest.bytes);
        const nextState: VaultSimState = {
          ...state,
          epoch: oldest.epoch,
          storedEntries: { ...oldest.entries },
          activeBytes: rolledBytes,
          tamperKind: 'rollback',
          tamperedOffset: 6,
        };
        return succeed(nextState, {
          action,
          epoch: oldest.epoch,
          tamperedOffset: 6,
          summary: `保管ファイルを旧世代 (epoch ${oldest.epoch}) に差し替えました。ファイル単体では正当な署名・タグを持つため、次の解錠では検知されません。`,
        });
      }

      // バイト列改ざんは最新の正常スナップショットをベースに加える。
      const mutated = new Uint8Array(latestSnapshot.bytes);
      let tamperedOffset = 0;
      let summary = '';

      if (action === 'record') {
        tamperedOffset = mutated.length - 1;
        mutated[tamperedOffset] = mutated[tamperedOffset] ^ 0xff;
        summary = `末尾レコードの認証タグ付近 (offset ${tamperedOffset}) を 1 バイト反転しました。`;
      } else if (action === 'version') {
        tamperedOffset = 4;
        mutated[tamperedOffset] = 99;
        summary =
          'ヘッダーのフォーマット version (offset 4) を 1 -> 99 に書き換えました。';
      } else {
        tamperedOffset = 0;
        mutated[0] = 0x58;
        mutated[1] = 0x58;
        mutated[2] = 0x58;
        mutated[3] = 0x58;
        summary =
          'ヘッダー先頭の magic (offset 0..3) を FVAU -> XXXX に破壊しました。';
      }

      const nextState: VaultSimState = {
        ...state,
        epoch: latestSnapshot.epoch,
        storedEntries: { ...latestSnapshot.entries },
        activeBytes: mutated,
        tamperKind: action,
        tamperedOffset,
      };

      return succeed(nextState, {
        action,
        epoch: latestSnapshot.epoch,
        tamperedOffset,
        summary,
      });
    }
    default: {
      const exhaustive: never = state.phase;
      return exhaustive;
    }
  }
}

/** 保管中の擬似 Vault バイナリ構造と Hex プレビューを解析する。 */
export function simInspectVault(
  state: VaultSimState,
): VaultSimResult<InspectResultData> {
  if (state.phase === 'uninitialized' || !state.activeBytes) {
    return fail(
      state,
      'notInitialized',
      'CLI',
      'Vault がまだ作成されていません。先に `fv init <passphrase>` を実行してください。',
    );
  }

  const layout = describeVaultLayout(state.activeBytes);
  return succeed(state, {
    epoch: state.epoch,
    byteLength: state.activeBytes.length,
    tamperKind: state.tamperKind,
    tamperedOffset: state.tamperedOffset,
    layout,
    hexPreview: formatHexPreview(state.activeBytes),
  });
}
