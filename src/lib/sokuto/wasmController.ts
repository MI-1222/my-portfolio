/**
 * WASM モードの画面の状態を持つコントローラー。
 *
 * 実行環境の準備 (ダウンロードを含む)、中断、判定の実行と、その失敗の表示を受け持つ。
 * 画面の部品には依存せず、購読 (`subscribe`) で状態の変化を知らせる。
 * 実行環境の作成、保存済みの確認、時計は引数で差し替えられる。
 */
import type { JudgeRequest, JudgeResult } from './types';
import { WasmEngineError } from './wasmEngine';
import { ModelLoadError } from './wasmModelStore';
import type { WasmRuntime, WasmRuntimeProgress } from './wasmRuntime';

/** 準備の状況。 */
export type WasmPhase =
  /** 準備前。 */
  | 'idle'
  /** 準備中 (ダウンロード、読み込み、セッションの作成)。 */
  | 'preparing'
  /** 判定できる。 */
  | 'ready'
  /** 準備に失敗した。やり直せる。 */
  | 'failed';

/** 判定の状況。 */
export type WasmOutcome =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly result: JudgeResult }
  | { readonly status: 'error'; readonly message: string };

/** コントローラーの状態。 */
export interface WasmControllerState {
  readonly phase: WasmPhase;
  /** 準備中の最新の進捗。準備中でなければ `undefined`。 */
  readonly progress: WasmRuntimeProgress | undefined;
  /** 準備が済んだ実行環境の情報。準備前は `undefined`。 */
  readonly info: WasmRuntime['info'] | undefined;
  /** 準備の失敗の文。失敗していなければ `undefined`。 */
  readonly errorMessage: string | undefined;
  /**
   * モデルが保存済みか。確認前は `undefined`。
   * 確認は `init` の 1 回と、準備の完了時だけ行う。準備の失敗や中断の途中で保存が進んでも、反映しない。
   * モデルを削除しても更新しない。削除後の保存状況は、配布物の確認 (`inspectWasmDistribution`) の結果を使う。
   */
  readonly modelCached: boolean | undefined;
  /** 実行中の判定があるか。 */
  readonly busy: 'none' | 'judging';
  readonly outcome: WasmOutcome;
}

/** {@link createWasmController} の設定。 */
export interface WasmControllerOptions {
  /** 実行環境を作る。進捗の通知と中断の指定を渡す。 */
  readonly createRuntime: (options: {
    readonly onProgress: (progress: WasmRuntimeProgress) => void;
    readonly signal: AbortSignal;
  }) => Promise<WasmRuntime>;
  /** モデルが保存済みかを返す。 */
  readonly checkModelCached: () => Promise<boolean>;
  /** 現在時刻 (ミリ秒)。進捗の通知の間引きに使う。 */
  readonly now: () => number;
  /** 進捗の通知を、同じ段階の間は、この間隔 (ミリ秒) より短く更新しない。既定は 100。 */
  readonly progressIntervalMs?: number;
}

/** コントローラー。 */
export interface WasmController {
  getState(): WasmControllerState;
  /** 状態の変化を購読する。解除する関数を返す。 */
  subscribe(listener: () => void): () => void;
  /** 保存済みかを確かめる。通信はしない。 */
  init(): Promise<void>;
  /** 準備を始める。準備中と準備完了のときは、何もしない。 */
  prepare(): Promise<void>;
  /** 準備を中断する。準備中でなければ、何もしない。 */
  cancel(): void;
  /** 判定を実行する。準備完了でない、または実行中のときは、何もしない。 */
  judge(request: JudgeRequest): Promise<void>;
  /** 判定の結果を消す。 */
  clearOutcome(): void;
  /** 準備を中断し、実行環境を解放して、以後の状態の更新をやめる。 */
  dispose(): Promise<void>;
}

/** エラーを、利用者へ示す文にするときの場面。 */
export type WasmErrorContext = 'prepare' | 'judge';

/**
 * 例外から、利用者へ示す文を求める。
 *
 * @param error 例外。
 * @param context 準備中か、判定中か。
 * @returns 日本語の文。
 */
export function wasmErrorMessage(
  error: unknown,
  context: WasmErrorContext,
): string {
  if (
    context === 'prepare' &&
    error instanceof DOMException &&
    error.name === 'AbortError'
  ) {
    return '準備を中断しました。';
  }
  if (error instanceof ModelLoadError) {
    switch (error.kind) {
      case 'http':
        return 'モデルのダウンロードに失敗しました。接続を確かめて、もう一度試してください。';
      case 'size':
        return 'ダウンロードしたモデルのサイズが、想定と異なります。もう一度試してください。';
      case 'integrity':
        return 'ダウンロードしたモデルの SHA-256 が、想定と一致しません。使わずに破棄しました。もう一度試してください。';
    }
  }
  if (error instanceof WasmEngineError) {
    switch (error.kind) {
      case 'too-long':
        return '入力が長すぎて判定できません。State や候補の説明を短くしてください。';
      case 'pipeline':
        return `入力を判定できませんでした。${error.message}`;
      case 'unsupported-tier':
      case 'unsupported-gating':
        return 'この設定は、WASM モードでは使えません。';
      case 'invalid-output':
        return '判定に失敗しました。モデルの出力が想定の形ではありませんでした。';
    }
  }
  return context === 'prepare'
    ? 'WASM モードの準備に失敗しました。ページを読み込み直して、もう一度試してください。'
    : '判定に失敗しました。もう一度試してください。';
}

/** 進捗の通知を間引く既定の間隔 (ミリ秒)。 */
const DEFAULT_PROGRESS_INTERVAL_MS = 100;

/**
 * コントローラーを作る。
 *
 * @param options 実行環境の作成、保存済みの確認、時計。
 * @returns コントローラー。
 */
export function createWasmController(
  options: WasmControllerOptions,
): WasmController {
  const progressInterval =
    options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS;
  const listeners = new Set<() => void>();
  let disposed = false;
  let runtime: WasmRuntime | undefined;
  let abort: AbortController | undefined;
  let lastProgressAt = 0;
  let state: WasmControllerState = {
    phase: 'idle',
    progress: undefined,
    info: undefined,
    errorMessage: undefined,
    modelCached: undefined,
    busy: 'none',
    outcome: { status: 'idle' },
  };

  /**
   * 状態を更新し、購読者へ知らせる。解放後は何もしない。
   * 購読者の例外は握りつぶし、残りの購読者への通知と、呼び出し元の処理を妨げない。
   */
  function update(patch: Partial<WasmControllerState>): void {
    if (disposed) {
      return;
    }
    state = { ...state, ...patch };
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // 描画側の失敗は、コントローラーの状態に影響させない。
      }
    }
  }

  /**
   * 進捗を反映する。同じ段階の間は、間隔より短く更新しない。
   * 段階の最後の通知 (全バイトの受信) は、表示が途中で止まらないよう、間引かずに反映する。
   */
  function reportProgress(progress: WasmRuntimeProgress): void {
    const time = options.now();
    const samePhase = state.progress?.phase === progress.phase;
    const completed =
      progress.totalBytes !== undefined &&
      progress.totalBytes > 0 &&
      (progress.loadedBytes ?? 0) >= progress.totalBytes;
    if (samePhase && !completed && time - lastProgressAt < progressInterval) {
      return;
    }
    lastProgressAt = time;
    update({ progress });
  }

  async function init(): Promise<void> {
    let cached = false;
    try {
      cached = await options.checkModelCached();
    } catch {
      cached = false;
    }
    // 準備の完了で保存済みと分かった後に、遅れて届いた確認の結果で上書きしない。
    if (state.modelCached === undefined) {
      update({ modelCached: cached });
    }
  }

  async function prepare(): Promise<void> {
    if (disposed || state.phase === 'preparing' || state.phase === 'ready') {
      return;
    }
    const controller = new AbortController();
    abort = controller;
    lastProgressAt = 0;
    update({
      phase: 'preparing',
      progress: undefined,
      errorMessage: undefined,
    });
    let created: WasmRuntime;
    try {
      created = await options.createRuntime({
        onProgress: (progress) => {
          if (abort === controller) {
            reportProgress(progress);
          }
        },
        signal: controller.signal,
      });
    } catch (error) {
      if (abort !== controller) {
        // 中断された、または解放された。状態は、中断した側が更新済み。
        return;
      }
      abort = undefined;
      update({
        phase: 'failed',
        progress: undefined,
        errorMessage: wasmErrorMessage(error, 'prepare'),
      });
      return;
    }
    if (abort !== controller) {
      // 中断された後に出来上がったものは、使わずに解放する。
      await created.dispose().catch(() => undefined);
      return;
    }
    abort = undefined;
    runtime = created;
    update({
      phase: 'ready',
      progress: undefined,
      info: created.info,
      modelCached: true,
    });
  }

  function cancel(): void {
    if (state.phase !== 'preparing' || abort === undefined) {
      return;
    }
    abort.abort();
    abort = undefined;
    update({ phase: 'idle', progress: undefined });
  }

  async function judge(request: JudgeRequest): Promise<void> {
    if (
      disposed ||
      state.phase !== 'ready' ||
      state.busy !== 'none' ||
      runtime === undefined
    ) {
      return;
    }
    update({ busy: 'judging', outcome: { status: 'loading' } });
    try {
      const result = await runtime.engine.judge(request);
      update({ busy: 'none', outcome: { status: 'ready', result } });
    } catch (error) {
      update({
        busy: 'none',
        outcome: {
          status: 'error',
          message: wasmErrorMessage(error, 'judge'),
        },
      });
    }
  }

  async function dispose(): Promise<void> {
    if (disposed) {
      return;
    }
    abort?.abort();
    abort = undefined;
    const current = runtime;
    runtime = undefined;
    disposed = true;
    listeners.clear();
    await current?.dispose().catch(() => undefined);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    init,
    prepare,
    cancel,
    judge,
    clearOutcome() {
      // 判定中に消すと、busy と outcome が食い違うため、判定の完了を待つ。
      if (state.busy === 'none') {
        update({ outcome: { status: 'idle' } });
      }
    },
    dispose,
  };
}
