/**
 * WASM モードのモデルのファイルの取得。
 *
 * 取得したバイト列は、マニフェストのサイズと SHA-256 で検証してから返す。
 * 検証に通ったものだけを Cache Storage に保存し、次の訪問では、同じ検証を通してから再利用する。
 * キャッシュのキーはリビジョンを固定した URL で、内容が変わらない。
 * ブラウザの API (`fetch`、Cache Storage、`crypto.subtle`) は依存として受け取り、テストで差し替えられる。
 */
import type { WasmModelFileEntry } from './wasmManifest';

/** Cache Storage の `Cache` のうち、このモジュールが使う部分。 */
export interface ModelCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
}

/** 取得に使う依存。 */
export interface ModelStoreDependencies {
  /** `fetch`。 */
  readonly fetch: typeof fetch;
  /** 保存先。使えない環境では `null`。 */
  readonly cache: ModelCache | null;
  /** バイト列の SHA-256 を、小文字の 16 進数で返す。 */
  readonly sha256Hex: (bytes: Uint8Array) => Promise<string>;
}

/** 取得の段階。 */
export type ModelLoadPhase = 'download' | 'verify';

/** 取得の進捗。 */
export interface ModelLoadProgress {
  readonly phase: ModelLoadPhase;
  /** 受け取ったバイト数。`verify` では全体のバイト数。 */
  readonly loadedBytes: number;
  /** マニフェストに書かれた全体のバイト数。 */
  readonly totalBytes: number;
}

/** 取得の結果。 */
export interface ModelLoadResult {
  /** 検証済みのバイト列。 */
  readonly bytes: Uint8Array;
  /** 取得元。`cache` は、保存済みのものを再利用した場合。 */
  readonly source: 'cache' | 'network';
  /** この呼び出しで、保存先に書き込めたか。`cache` のときは `false`。 */
  readonly stored: boolean;
}

/** 取得を呼ぶときの指定。 */
export interface ModelLoadOptions {
  readonly onProgress?: (progress: ModelLoadProgress) => void;
  readonly signal?: AbortSignal;
}

/** 取得の失敗の種別。 */
export type ModelLoadErrorKind =
  /** HTTP の応答が成功でない、または本文が無い。 */
  | 'http'
  /** 受け取ったバイト数が、マニフェストのサイズと異なる。 */
  | 'size'
  /** SHA-256 が、マニフェストと異なる。 */
  | 'integrity';

/** モデルのファイルの取得の失敗を表す例外。 */
export class ModelLoadError extends Error {
  readonly kind: ModelLoadErrorKind;

  constructor(kind: ModelLoadErrorKind, message: string) {
    super(message);
    this.name = 'ModelLoadError';
    this.kind = kind;
  }
}

/**
 * バイト列の SHA-256 を、小文字の 16 進数で返す。`crypto.subtle` を使う。
 *
 * @param bytes 対象のバイト列。
 * @returns 小文字の 16 進数 64 桁。
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // `subtle.digest` は、`subarray` でも、見ているバッファ全体ではなく、その範囲だけを対象にする。
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/**
 * 保存先に、検証前のモデルのファイルがあるかを返す。内容の検証はしない。
 *
 * @param entry マニフェストの記述。
 * @param cache 保存先。使えない環境では `null`。
 * @returns 保存先にあれば `true`。読み出しに失敗した場合は `false`。
 */
export async function hasCachedModelFile(
  entry: WasmModelFileEntry,
  cache: ModelCache | null,
): Promise<boolean> {
  if (cache === null) {
    return false;
  }
  try {
    return (await cache.match(entry.url)) !== undefined;
  } catch {
    return false;
  }
}

/** バイト列が、マニフェストのサイズと SHA-256 に一致するか。 */
async function matchesEntry(
  bytes: Uint8Array,
  entry: WasmModelFileEntry,
  sha256: ModelStoreDependencies['sha256Hex'],
): Promise<boolean> {
  return bytes.length === entry.size && (await sha256(bytes)) === entry.sha256;
}

/** 保存済みのものを読み出す。無い、読めない、検証に通らない場合は `null` (通らないものは消す)。 */
async function readCached(
  entry: WasmModelFileEntry,
  dependencies: ModelStoreDependencies,
  onProgress: ModelLoadOptions['onProgress'],
): Promise<Uint8Array | null> {
  const { cache } = dependencies;
  if (cache === null) {
    return null;
  }
  let bytes: Uint8Array;
  try {
    const response = await cache.match(entry.url);
    if (response === undefined) {
      return null;
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
  onProgress?.({
    phase: 'verify',
    loadedBytes: bytes.length,
    totalBytes: entry.size,
  });
  if (await matchesEntry(bytes, entry, dependencies.sha256Hex)) {
    return bytes;
  }
  try {
    await cache.delete(entry.url);
  } catch {
    // 消せなくても、ダウンロードし直した結果で上書きを試みる。
  }
  return null;
}

/**
 * 応答の本文を、マニフェストのサイズの配列に読み込む。
 * サイズを先に確保し、受け取りながら書き込むため、メモリを二重に使わない。
 */
async function readBody(
  response: Response,
  entry: WasmModelFileEntry,
  options: ModelLoadOptions,
): Promise<Uint8Array> {
  if (!response.ok) {
    // 本文を読まないため、接続を解放する。
    await response.body?.cancel().catch(() => undefined);
    throw new ModelLoadError(
      'http',
      `${entry.name} の取得が、HTTP ${response.status} の応答が原因で失敗しました。`,
    );
  }
  if (response.body === null) {
    throw new ModelLoadError(
      'http',
      `${entry.name} の応答に本文が無いことが原因で失敗しました。`,
    );
  }
  const bytes = new Uint8Array(entry.size);
  const reader = response.body.getReader();
  let loaded = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (loaded + value.length > entry.size) {
        throw new ModelLoadError(
          'size',
          `${entry.name} の本文が、マニフェストのサイズ (${entry.size} バイト) を超えたことが原因で失敗しました。`,
        );
      }
      bytes.set(value, loaded);
      loaded += value.length;
      options.onProgress?.({
        phase: 'download',
        loadedBytes: loaded,
        totalBytes: entry.size,
      });
    }
  } catch (error) {
    // 途中の失敗では、受信を打ち切って接続を解放する。
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  if (loaded !== entry.size) {
    throw new ModelLoadError(
      'size',
      `${entry.name} の本文 (${loaded} バイト) が、マニフェストのサイズ (${entry.size} バイト) より短いことが原因で失敗しました。`,
    );
  }
  return bytes;
}

/**
 * モデルのファイルを取得する。保存済みで検証に通れば再利用し、そうでなければダウンロードする。
 *
 * - 保存済みのものが、サイズか SHA-256 の検証に通らなければ、保存先から消してダウンロードし直す。
 * - ダウンロードしたものが検証に通らなければ、保存せずに {@link ModelLoadError} を投げる。
 * - 保存に失敗した (容量の不足など) 場合は、保存せずに結果を返す (`stored` が `false`)。
 * - `signal` で中断した場合は、`fetch` の例外 (`AbortError`) をそのまま投げる。
 *
 * @param entry マニフェストの記述。
 * @param dependencies ブラウザの API。
 * @param options 進捗の通知と、中断の指定。
 * @returns 検証済みのバイト列と、取得元。
 * @throws {ModelLoadError} HTTP の失敗、サイズや SHA-256 の不一致の場合。
 */
export async function loadModelFile(
  entry: WasmModelFileEntry,
  dependencies: ModelStoreDependencies,
  options: ModelLoadOptions = {},
): Promise<ModelLoadResult> {
  options.signal?.throwIfAborted();
  const cached = await readCached(entry, dependencies, options.onProgress);
  options.signal?.throwIfAborted();
  if (cached !== null) {
    return { bytes: cached, source: 'cache', stored: false };
  }

  // `fetch` は、`this` が `window` や Worker のグローバルでないと失敗するため、メソッドとして呼ばない。
  const { fetch: fetchModel } = dependencies;
  const response = await fetchModel(entry.url, {
    credentials: 'omit',
    signal: options.signal,
  });
  const bytes = await readBody(response, entry, options);
  options.onProgress?.({
    phase: 'verify',
    loadedBytes: bytes.length,
    totalBytes: entry.size,
  });
  const digest = await dependencies.sha256Hex(bytes);
  options.signal?.throwIfAborted();
  if (digest !== entry.sha256) {
    throw new ModelLoadError(
      'integrity',
      `${entry.name} の SHA-256 が、マニフェストと一致しないことが原因で失敗しました。`,
    );
  }

  let stored = false;
  if (dependencies.cache !== null) {
    try {
      await dependencies.cache.put(
        entry.url,
        new Response(bytes as BufferSource),
      );
      stored = true;
    } catch {
      // 容量の不足など。保存できなくても、読み込んだ内容は使える。
    }
  }
  return { bytes, source: 'network', stored };
}
