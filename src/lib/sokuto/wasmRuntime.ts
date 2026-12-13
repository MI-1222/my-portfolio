/**
 * WASM モードの実行環境の組み立て。
 *
 * 配布物のマニフェストを読み、sokuto-wasm と onnxruntime-web を `/demos/` から動的に読み込み、
 * モデルを取得 (検証と保存を含む) してセッションを作り、`SokutoEngine` にまとめる。
 * ブラウザの API に依存するため、単体のテストは持たない。実ブラウザで検証する。
 */
import type { SokutoEngine } from './engine';
import { chooseThreadCount, type ThreadEnvironment } from './wasmEnvironment';
import { createWasmEngine, type WasmPipeline } from './wasmEngine';
import {
  createOrtForward,
  type OrtSessionLike,
  type OrtTensorConstructor,
} from './wasmForward';
import {
  findFileEntry,
  findModelFileEntry,
  parseWasmManifest,
  type WasmManifest,
} from './wasmManifest';
import {
  hasCachedModelFile,
  loadModelFile,
  sha256Hex,
  type ModelCache,
  type ModelLoadProgress,
} from './wasmModelStore';

/** 取得するモデル関連のファイル名。小さいものから順に取得する。 */
const MODEL_FILE_NAMES = ['tokenizer.json', 'calibration.json', 'model.onnx'];

/** 配布物のマニフェストの URL。版を上げるときは、この定数と配布物を同時に更新する。 */
export const WASM_MANIFEST_URL = '/demos/sokuto/0.4.0-beta.2/manifest.json';

/** モデルのファイルを保存する Cache Storage の名前。キーはリビジョンを固定した URL のため、版は名前に含めない。 */
export const MODEL_CACHE_NAME = 'sokuto-wasm-model';

/** 準備の段階。 */
export type WasmRuntimePhase =
  'manifest' | 'libraries' | 'download' | 'verify' | 'session';

/** 準備の進捗の通知。 */
export interface WasmRuntimeProgress {
  readonly phase: WasmRuntimePhase;
  /** `download` と `verify` のときの、いま扱っているファイル名。 */
  readonly fileName?: string;
  /** `download` と `verify` のときの、全ファイルの合計で見た、受け取ったバイト数。 */
  readonly loadedBytes?: number;
  /** `download` と `verify` のときの、全ファイルの合計のバイト数。 */
  readonly totalBytes?: number;
}

/** 準備の指定。 */
export interface WasmRuntimeOptions {
  readonly environment: ThreadEnvironment;
  /**
   * onnxruntime-web を専用の Worker で動かし、推論の間も画面のスレッドを止めないか。既定は `true`。
   * Chromium では、13 問の推論 (約 0.8 秒) の間、画面のスレッドが約 650ms 止まったが、`true` では止まらなかった。
   */
  readonly proxy?: boolean;
  readonly onProgress?: (progress: WasmRuntimeProgress) => void;
  readonly signal?: AbortSignal;
}

/** 準備にかかった時間と、使った設定。 */
export interface WasmRuntimeInfo {
  readonly sokutoVersion: string;
  readonly onnxruntimeWebVersion: string;
  readonly modelRepository: string;
  readonly modelRevision: string;
  readonly threads: number;
  /** モデルを、保存済みのものから読み込んだか (`false` ならダウンロードした)。 */
  readonly modelFromCache: boolean;
  /** ライブラリの読み込みの時間 (ミリ秒)。 */
  readonly librariesMs: number;
  /** モデルの取得 (ダウンロードまたは保存済みの検証) の時間 (ミリ秒)。 */
  readonly modelMs: number;
  /** セッションの作成の時間 (ミリ秒)。 */
  readonly sessionMs: number;
}

/** 組み立てた実行環境。 */
export interface WasmRuntime {
  readonly engine: SokutoEngine;
  readonly info: WasmRuntimeInfo;
  /** セッションなどの資源を解放する。 */
  dispose(): Promise<void>;
}

/** onnxruntime-web のモジュールのうち、ここで使う部分。 */
interface OrtModule {
  readonly Tensor: OrtTensorConstructor;
  readonly env: {
    readonly wasm: {
      wasmPaths?: string;
      numThreads?: number;
      proxy?: boolean;
    };
    readonly versions?: { readonly web?: string };
  };
  readonly InferenceSession: {
    create(
      model: Uint8Array,
      options?: { readonly executionProviders?: readonly string[] },
    ): Promise<OrtSessionLike & { release?(): Promise<void> }>;
  };
}

/** sokuto-wasm のモジュールのうち、ここで使う部分。 */
interface SokutoWasmModule {
  default(input: { module_or_path: string }): Promise<unknown>;
  readonly SokutoPipeline: new (
    tokenizerJson: string,
    calibrationJson: string,
  ) => WasmPipeline & { free(): void };
}

/** パスのディレクトリ部分 (末尾の `/` を含む)。 */
function directoryOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/') + 1);
}

/** 経過時間 (ミリ秒) を測る。 */
async function timed<T>(
  action: () => Promise<T>,
): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await action();
  return { value, ms: performance.now() - start };
}

/**
 * Cache Storage を開く。使えない環境 (非セキュアコンテキストなど) では `null`。
 * 開けない場合も、保存せずに続けられるよう `null` を返す。
 */
async function openModelCache(): Promise<ModelCache | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  try {
    return await caches.open(MODEL_CACHE_NAME);
  } catch {
    return null;
  }
}

/**
 * 保存先が既にある場合だけ、開く。読むだけの確認で、空の保存先を作らないために使う。
 * 無い、または使えない環境では `null`。
 */
async function openExistingModelCache(): Promise<ModelCache | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  try {
    return (await caches.has(MODEL_CACHE_NAME))
      ? await caches.open(MODEL_CACHE_NAME)
      : null;
  } catch {
    return null;
  }
}

/**
 * ブラウザに、保存したデータを自動で消さないよう頼む。結果は使わない。
 * 許可されるかはブラウザ次第で、許可されなくても動作に影響しない。
 * 許可の確認を待つブラウザ (Firefox) では、結果が返らないことがあるため、呼び出し側は待たない。
 */
async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // 頼めない環境では何もしない。
  }
}

/**
 * マニフェストを取得して検証する。
 *
 * @param signal 中断の指定。
 * @returns 検証済みのマニフェスト。
 * @throws 取得の失敗、JSON の解析の失敗、{@link WasmManifestError}。
 */
async function fetchManifest(signal?: AbortSignal): Promise<WasmManifest> {
  const manifestResponse = await fetch(WASM_MANIFEST_URL, { signal });
  if (!manifestResponse.ok) {
    throw new Error(
      `マニフェストの取得が、HTTP ${manifestResponse.status} の応答が原因で失敗しました。`,
    );
  }
  let manifestJson: unknown;
  try {
    manifestJson = await manifestResponse.json();
  } catch {
    throw new Error(
      'マニフェストが JSON として解析できないことが原因で失敗しました。',
    );
  }
  return parseWasmManifest(manifestJson);
}

/** ダウンロード前に見せる、配布物の情報。 */
export interface WasmDistributionInspection {
  /** モデルの取得元のリポジトリ。 */
  readonly modelRepository: string;
  /** モデル関連のファイルの合計 (バイト)。保存済みかどうかに依らない。 */
  readonly totalBytes: number;
  /** これから取得する量 (バイト)。保存先に無いファイルの合計で、全て保存済みなら 0。 */
  readonly downloadBytes: number;
  /** モデル関連のファイルが、すべて保存先にあるか。 */
  readonly modelCached: boolean;
}

/**
 * 配布物の情報を調べる。モデルは取得しない (マニフェストの取得と、保存先の確認だけ)。
 * 保存済みかは、保存先にあるかどうかだけを見る。サイズと SHA-256 の検証は、準備のときに行う。
 * 破損したものがあれば、準備のときに破棄して取得し直すため、ここで示す量より増えることがある。
 *
 * @param signal 中断の指定。
 * @returns ダウンロードの量と、保存済みかどうか。
 * @throws マニフェストの取得や検証の失敗、中断。
 */
export async function inspectWasmDistribution(
  signal?: AbortSignal,
): Promise<WasmDistributionInspection> {
  const manifest = await fetchManifest(signal);
  signal?.throwIfAborted();
  const cache = await openExistingModelCache();
  const files = MODEL_FILE_NAMES.map((name) =>
    findModelFileEntry(manifest.model.files, name),
  );
  const cachedFlags = await Promise.all(
    files.map((file) => hasCachedModelFile(file, cache)),
  );
  signal?.throwIfAborted();
  let totalBytes = 0;
  let downloadBytes = 0;
  files.forEach((file, index) => {
    totalBytes += file.size;
    if (!cachedFlags[index]) {
      downloadBytes += file.size;
    }
  });
  return {
    modelRepository: manifest.model.repository,
    totalBytes,
    downloadBytes,
    modelCached: cachedFlags.every(Boolean),
  };
}

/**
 * このブラウザに保存した、モデルのファイルをすべて削除する。
 * 保存先 ({@link MODEL_CACHE_NAME}) は、モデルのファイル専用で、旧版の URL で保存したものも含めて消える。
 * マニフェストを使わないため、オフラインでも削除できる。
 * 読み込み済みの実行環境には影響しない。次に準備するときは、改めて取得する。
 *
 * @throws 保存先の削除を、ブラウザが拒否した場合。
 */
export async function deleteSavedWasmModel(): Promise<void> {
  if (typeof caches === 'undefined') {
    return;
  }
  await caches.delete(MODEL_CACHE_NAME);
}

/**
 * 実行環境を組み立てる。ダウンロードを含むため、利用者の同意を得てから呼ぶ。
 *
 * 1. マニフェストを読み、検証する。
 * 2. onnxruntime-web と sokuto-wasm を読み込み、初期化する。
 * 3. モデル、トークナイザ、較正の設定を取得する (保存済みなら、検証して再利用する)。
 * 4. セッションとパイプラインを作り、エンジンにまとめる。
 *
 * スレッド数と `proxy` の指定は、onnxruntime-web が最初のセッションを作るときに確定する。
 * 同じページで作り直しても、新しい指定は効かない (`info.threads` は、指定から決めた値を示す)。
 * セッションを作った後に失敗した場合は、資源を解放してから例外を投げる。
 *
 * @param options 実行環境の値、進捗の通知、中断の指定。
 * @returns 実行環境。
 * @throws マニフェストの不正、読み込みの失敗、{@link ModelLoadError} など。
 */
export async function createWasmRuntime(
  options: WasmRuntimeOptions,
): Promise<WasmRuntime> {
  const report = options.onProgress ?? (() => undefined);
  const signal = options.signal;

  report({ phase: 'manifest' });
  const manifest = await fetchManifest(signal);

  signal?.throwIfAborted();
  report({ phase: 'libraries' });
  const threads = chooseThreadCount(options.environment);
  const libraries = await timed(async () => {
    const ortEntry = findFileEntry(
      manifest.onnxruntimeWeb.files,
      'ort.wasm.min.mjs',
    );
    const ort = (await import(/* @vite-ignore */ ortEntry.path)) as OrtModule;
    ort.env.wasm.wasmPaths = directoryOf(ortEntry.path);
    ort.env.wasm.numThreads = threads;
    ort.env.wasm.proxy = options.proxy ?? true;

    const pipelineScript = findFileEntry(
      manifest.pipeline.files,
      'sokuto_wasm.js',
    );
    const pipelineBinary = findFileEntry(
      manifest.pipeline.files,
      'sokuto_wasm_bg.wasm',
    );
    const wasm = (await import(
      /* @vite-ignore */ pipelineScript.path
    )) as SokutoWasmModule;
    await wasm.default({ module_or_path: pipelineBinary.path });
    return { ort, wasm };
  });
  signal?.throwIfAborted();
  const cache = await openModelCache();
  // Firefox は、許可の確認が済むまで `persist()` の結果を返さない。待たずに、頼むだけにする。
  void requestPersistence();
  const modelFiles = MODEL_FILE_NAMES.map((name) =>
    findModelFileEntry(manifest.model.files, name),
  );
  const totalBytes = modelFiles.reduce((sum, file) => sum + file.size, 0);
  let completedBytes = 0;
  let modelFromCache = true;
  const loaded = await timed(async () => {
    const byName = new Map<string, Uint8Array>();
    for (const file of modelFiles) {
      const result = await loadModelFile(
        file,
        { fetch, cache, sha256Hex },
        {
          signal,
          onProgress: (progress: ModelLoadProgress) =>
            report({
              phase: progress.phase,
              fileName: file.name,
              loadedBytes: completedBytes + progress.loadedBytes,
              totalBytes,
            }),
        },
      );
      completedBytes += file.size;
      modelFromCache &&= result.source === 'cache';
      byName.set(file.name, result.bytes);
    }
    return byName;
  });

  signal?.throwIfAborted();
  report({ phase: 'session' });
  const decoder = new TextDecoder();
  const session = await timed(async () => {
    const created = await libraries.value.ort.InferenceSession.create(
      loaded.value.get('model.onnx') as Uint8Array,
      { executionProviders: ['wasm'] },
    );
    return created;
  });
  // セッションが自分のコピーを持つため、約 500 MiB のバイト列は、すぐに手放す。
  loaded.value.delete('model.onnx');

  // セッションの作成後に失敗した場合、呼び出し側は `dispose` を持たないため、ここで解放する。
  let pipeline: (WasmPipeline & { free(): void }) | undefined;
  try {
    signal?.throwIfAborted();
    pipeline = new libraries.value.wasm.SokutoPipeline(
      decoder.decode(loaded.value.get('tokenizer.json')),
      decoder.decode(loaded.value.get('calibration.json')),
    );
    const engine = createWasmEngine({
      pipeline,
      forward: createOrtForward(libraries.value.ort.Tensor, session.value),
      modelLabel: `${manifest.model.repository} (WASM)`,
    });
    const readyPipeline = pipeline;
    return {
      engine,
      info: {
        sokutoVersion: manifest.sokutoVersion,
        onnxruntimeWebVersion: manifest.onnxruntimeWeb.version,
        modelRepository: manifest.model.repository,
        modelRevision: manifest.model.revision,
        threads,
        modelFromCache,
        librariesMs: libraries.ms,
        modelMs: loaded.ms,
        sessionMs: session.ms,
      },
      async dispose() {
        try {
          readyPipeline.free();
        } finally {
          await session.value.release?.();
        }
      },
    };
  } catch (error) {
    pipeline?.free();
    await session.value.release?.().catch(() => undefined);
    throw error;
  } finally {
    // 返すオブジェクトのクロージャが、この関数のスコープを保持する。
    // 約 500 MiB のモデルのバイト列が、セッションを作った後も残らないよう、手放す。
    loaded.value.clear();
  }
}
