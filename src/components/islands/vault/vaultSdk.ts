/**
 * fidelogic-vault の SDK (`@fidelogic/vault`) を、配布物から読み込む層。
 *
 * 配布物は `public/demos/` に平置きしてあり、バンドルせずに、ページと同じオリジンから実行時に読み込む。
 * 型定義 (`.d.ts`) は、Release の配布物にはあるが、サイトの `public/demos/` には置いていないため、この Playground が使う範囲だけを、ここに書き写している。
 * SDK の版を上げるときは、{@link VAULT_SDK_VERSION} と、ここの型を SDK の公開の型に合わせて直す。
 * 版の表示と文書の URL は定数に追従するため、次の手書きの内容も新しい版に合わせて見直す。
 * `projects.ts` の `vaultFigures` と `Verified Target`、ターミナルの監査の再生 (`terminal/commands/vault/auditReplay.tsx`)、保証マトリクスの表 (`assuranceMatrix.ts`)。
 */

/**
 * 配布物の SDK の版 (先頭の `v` を含まない)。
 * 配布物のパス、Playground のページとターミナルに表示する版、保証の範囲の文書の URL を、ここから導く。
 */
export const VAULT_SDK_VERSION = '0.2.0-beta.1';

/** 配布物を置いたパス。末尾に `/` を含む。`public/demos/fidelogic-vault/` の下の版のディレクトリと一致させる。 */
export const VAULT_SDK_BASE_PATH = `/demos/fidelogic-vault/${VAULT_SDK_VERSION}/`;

/** Vault のヘッダーから読み取る、秘密でない情報。 */
export interface VaultMetadata {
  /** フォーマットのバージョン。 */
  readonly version: number;
  /** 暗号スイートの識別子。 */
  readonly suiteId: number;
  /** 世代。保存のたびに 1 つ進む。 */
  readonly epoch: bigint;
}

/** 一覧の 1 件。値は UTF-8 のバイト列で、値の無いフィールドはプロパティを持たない。 */
export interface EntrySummary {
  /** エントリの識別子 (小文字の 16 進数の 32 文字)。 */
  readonly entryId: string;
  readonly title?: Uint8Array;
  readonly username?: Uint8Array;
  readonly url?: Uint8Array;
  /** 更新日時 (Unix 秒)。 */
  readonly updatedAt?: bigint;
  /** 秘密のフィールドの有無。 */
  readonly secretFields: {
    readonly password: boolean;
    readonly totp: boolean;
    readonly notes: boolean;
  };
}

/** 追加と更新で渡すフィールド。値は UTF-8 のバイト列である。 */
export interface EntryFields {
  readonly title?: Uint8Array;
  readonly username?: Uint8Array;
  readonly password?: Uint8Array;
  readonly url?: Uint8Array;
}

/** セッションが、`lock()` によらずに施錠された理由。 */
export type LockReason = 'expired' | 'hidden' | 'pagehide';

/** `openVault` に渡す設定のうち、この Playground が使うもの。 */
export interface OpenVaultOptions {
  /** `lock()` によらずに施錠されたときに呼ぶ。 */
  readonly onLocked?: (_reason: LockReason) => void;
  /** 無操作の期限 (ミリ秒)。解錠してから、操作が無いままこの時間が経つと施錠する。既定は 300,000。 */
  readonly idleLimitMs?: number;
  /** 再認証の有効期間 (ミリ秒)。特権操作は、直前の再認証からこの間だけ許可する。既定は 60,000。 */
  readonly reauthWindowMs?: number;
  /** 再認証の連続失敗の上限。この回数に達すると施錠する。既定は 5。 */
  readonly maxReauthFailures?: number;
}

/** 1 件の Vault のセッション。 */
export interface VaultSession {
  /** 現在のヘッダーの情報。保存に成功すると世代が進む。 */
  readonly metadata: VaultMetadata;
  /** マスターパスワードで解錠する。渡した配列はゼロで上書きされる。 */
  unlockWithPassword(_password: Uint8Array): Promise<void>;
  /** リカバリーコードで解錠する。渡した配列はゼロで上書きされる。 */
  unlockWithRecoveryCode(_code: Uint8Array): Promise<void>;
  /** PRF の出力で解錠する。渡した配列はゼロで上書きされる。 */
  unlockWithPrf(_prfOutput: Uint8Array): Promise<void>;
  /** 解錠したセッションを、マスターパスワードで再認証する。渡した配列はゼロで上書きされる。 */
  reauthWithPassword(_password: Uint8Array): Promise<void>;
  /** マスターパスワードを変える。直前の再認証から有効期間の間だけ実行できる。渡した配列はゼロで上書きされる。 */
  changePassword(_newPassword: Uint8Array): Promise<void>;
  /** Slot 1 (WebAuthn PRF) を追加する。再認証が要る。渡した `prfOutput` はゼロで上書きされる。 */
  addPrfSlot(_prfOutput: Uint8Array, _salt: Uint8Array): Promise<void>;
  /** Slot 1 (WebAuthn PRF) を取り除く。再認証が要る。 */
  removePrfSlot(): Promise<void>;
  /** 全エントリの要約を取得する。 */
  listEntries(): Promise<EntrySummary[]>;
  /** エントリを追加する。渡した配列はゼロで上書きされる。 */
  upsertEntry(_fields: EntryFields): Promise<string>;
  /** 世代を進めた Vault のバイト列を取得する。 */
  seal(_expectedEpoch: bigint): Promise<{
    readonly vault: Uint8Array;
    readonly metadata: VaultMetadata;
  }>;
  /** 施錠して、Worker を停止する。 */
  lock(): Promise<void>;
}

/** コンパイル済みのモジュールを保持し、Vault の作成と読み込みを行う。 */
export interface VaultClient {
  /**
   * マスターパスワードから Vault を作る。
   * `useRecoveryCode` の決着を待ってから Vault を返す。渡したコードの配列は、その後にゼロで上書きされる。
   */
  createVault(
    _password: Uint8Array,
    _useRecoveryCode: (_recoveryCode: Uint8Array) => unknown,
  ): Promise<{ readonly vault: Uint8Array; readonly metadata: VaultMetadata }>;
  /** Vault のバイト列を読み込み、施錠状態のセッションを開く。 */
  openVault(
    _vault: Uint8Array,
    _options?: OpenVaultOptions,
  ): Promise<VaultSession>;
}

/** SDK のエラー型。`code` は種類ごとに固定の識別子で、`message` は日本語の固定文である。 */
export interface SdkErrorClass {
  new (..._args: never[]): Error & { readonly code: string };
}

/** 読み込んだ SDK のモジュールのうち、この Playground が使う範囲。 */
export interface VaultSdk {
  readonly VaultClient: {
    load(
      _source: { readonly url: string; readonly integrity: string },
      _options?: Record<string, never>,
    ): Promise<VaultClient>;
  };
  /** ヘッダーを読み、秘密でない情報を返す。 */
  readVaultMetadata(_vault: Uint8Array): VaultMetadata;
  readonly VaultError: SdkErrorClass;
  readonly SessionWorkerError: SdkErrorClass;
  readonly VaultLoadError: SdkErrorClass;
}

/** 読み込んだ SDK と、`vault.wasm` を読み込んだクライアント。 */
export interface LoadedVault {
  readonly sdk: VaultSdk;
  readonly client: VaultClient;
}

/** 失敗の表示用の情報。 */
export interface FailureReport {
  /** 利用者に見せる説明。 */
  readonly message: string;
  /** 失敗の識別子。SDK のエラーでない場合は `unexpected`。 */
  readonly code: string;
}

/**
 * SDK を読み込み、`vault.wasm` を SRI のハッシュで検証して取得し、クライアントを作る。
 *
 * 読み込みはページと同じオリジンから行う。CSP の `'wasm-unsafe-eval'` が無いページでは、
 * `VaultLoadError` の `invalidModule` で失敗する。
 *
 * @returns 読み込んだ SDK とクライアント。
 * @throws {Error} 配布物の取得に失敗した場合 (`integrity.json` の取得を含む)。
 */
export async function loadVault(): Promise<LoadedVault> {
  const sdk = (await import(
    /* @vite-ignore */ `${VAULT_SDK_BASE_PATH}index.js`
  )) as VaultSdk;
  const response = await fetch(`${VAULT_SDK_BASE_PATH}integrity.json`);
  if (!response.ok) {
    throw new Error('integrity.json の取得に失敗しました。');
  }
  const manifest = (await response.json()) as {
    'vault.wasm'?: { integrity?: string };
  };
  const integrity = manifest['vault.wasm']?.integrity;
  if (typeof integrity !== 'string') {
    throw new Error('integrity.json に vault.wasm のハッシュがありません。');
  }
  const client = await sdk.VaultClient.load({
    url: `${VAULT_SDK_BASE_PATH}vault.wasm`,
    integrity,
  });
  return { sdk, client };
}

/**
 * 失敗を、表示用のメッセージと識別子にする。
 * SDK のエラーは、種類ごとに固定の日本語の文を持つため、そのまま表示できる。
 *
 * @param sdk 読み込んだ SDK。まだ読み込めていない場合は `undefined`。
 * @param error 捕捉した失敗。
 */
export function describeFailure(
  sdk: VaultSdk | undefined,
  error: unknown,
): FailureReport {
  if (
    sdk !== undefined &&
    (error instanceof sdk.VaultError ||
      error instanceof sdk.SessionWorkerError ||
      error instanceof sdk.VaultLoadError)
  ) {
    return { message: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { message: error.message, code: 'unexpected' };
  }
  return { message: '予期しない失敗が起きました。', code: 'unexpected' };
}
