/**
 * ライブ推論の画面の状態を持つコントローラー。
 *
 * 実行準備 (Turnstile のトークンを渡して warmup)、準備完了までの状態の確認、判定の実行と、
 * その失敗の表示を受け持つ。画面の部品には依存せず、購読 (`subscribe`) で状態の変化を知らせる。
 * タイマーと時計は引数で差し替えられる。
 */
import {
  createLiveEngine,
  LiveApiError,
  liveStateOf,
  type LiveClient,
  type LiveState,
  type LiveStatus,
} from './liveApi';
import type { JudgeRequest, JudgeResult } from './types';

/** 起動中の状態の確認の間隔 (ミリ秒)。Worker 側の `/ready` の確認の最小の間隔 (3 秒) に合わせる。 */
export const POLL_INTERVAL_MS = 3000;

/** 実行準備から準備完了までを待つ上限 (ミリ秒)。Cloud Run の起動の待ちの上限 (120 秒) より少し長い。 */
export const PREPARE_TIMEOUT_MS = 150_000;

/** 判定の状況。`idle` は、まだ判定していない状態。 */
export type LiveOutcome =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly result: JudgeResult }
  | { readonly status: 'error'; readonly message: string };

/** コントローラーの状態。 */
export interface LiveControllerState {
  /** 直近に取得した API の状態。 */
  readonly status: LiveStatus | undefined;
  /** 画面に出す状態。 */
  readonly live: LiveState;
  /** 直近の API のエラーの `code`。 */
  readonly errorCode: string | undefined;
  /** 準備完了を一度でも見たか。 */
  readonly wasReady: boolean;
  /** 実行中の操作。 */
  readonly busy: 'none' | 'preparing' | 'judging';
  /** 判定の状況。 */
  readonly outcome: LiveOutcome;
}

/** {@link createLiveController} の設定。 */
export interface LiveControllerOptions {
  readonly client: LiveClient;
  /** 一定時間後に関数を呼ぶ。取り消す関数を返す。 */
  readonly schedule: (callback: () => void, delayMs: number) => () => void;
  /** 現在時刻 (ミリ秒)。 */
  readonly now: () => number;
}

/** コントローラー。 */
export interface LiveController {
  getState(): LiveControllerState;
  /** 状態の変化を購読する。解除する関数を返す。 */
  subscribe(listener: () => void): () => void;
  /** 状態を取得し直す。起動中なら、準備完了まで確認を続ける。 */
  refresh(): Promise<void>;
  /**
   * 実行準備を行う。トークンを取得し、warmup を呼び、準備完了まで状態を確認する。
   *
   * @param getToken Turnstile のトークンを取得する関数。
   */
  prepare(getToken: () => Promise<string>): Promise<void>;
  /** 判定を実行する。 */
  judge(request: JudgeRequest): Promise<void>;
  /** 判定の結果を消す。 */
  clearOutcome(): void;
  /** タイマーを止め、以後の状態の更新をやめる。 */
  dispose(): void;
}

/** エラーの `code` ごとの、利用者へ示す文。 */
const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  no_session:
    'セッションの期限が切れました。「実行の準備」からやり直してください。',
  instance_cold: 'サーバーが停止しています。「実行の準備」を押してください。',
  instance_warming:
    'サーバーを起動しています。準備完了と表示されるまで待ってください。',
  upstream_unavailable:
    'サーバーが起動中または再起動中です。準備完了と表示されるまで待ってください。',
  upstream_auth:
    '判定のサーバーへの認証に失敗しました。時間をおいて、もう一度試してください。',
  upstream_error:
    '判定のサーバーから想定外の応答がありました。時間をおいて、もう一度試してください。',
  internal_error:
    '内部のエラーが起きました。時間をおいて、もう一度試してください。',
  daily_limit:
    '本日の利用の上限に達しました。UTC の日付が変わった後に試してください。',
  session_limit:
    'このセッションの判定の回数の上限に達しました。セッションの期限が切れた後に試してください。',
  turnstile_failed:
    '人間かどうかの確認に失敗しました。もう一度「実行の準備」を押してください。',
  turnstile_unavailable:
    '人間かどうかの確認を行えませんでした。しばらくしてから試してください。',
  rejected_input: '入力を判定できませんでした。内容を見直してください。',
  input_too_large: '入力が、受け付けられる上限を超えています。',
  invalid_body: '入力が、想定の形ではありません。',
  disabled: 'ライブ推論は一時停止中です。事前計算の結果をご利用ください。',
  not_configured: 'ライブ推論は準備中です。事前計算の結果をご利用ください。',
  network: '通信に失敗しました。接続を確かめて、もう一度試してください。',
  prepare_timeout:
    'サーバーが準備完了になりませんでした。しばらくしてから、もう一度「実行の準備」を押してください。',
  invalid_response: 'サーバーの応答を読み取れませんでした。',
};

/**
 * エラーの `code` から、利用者へ示す文を返す。
 *
 * @param code API のエラーの `code`。
 * @returns 日本語の文。知らない `code` には、汎用の文を返す。
 */
export function liveErrorMessage(code: string): string {
  return (
    ERROR_MESSAGES[code] ??
    '判定に失敗しました。しばらくしてから試してください。'
  );
}

/** 確認を続けても回復しない `code`。 */
const FATAL_CODES = new Set(['disabled', 'not_configured']);

/**
 * 期限の取り直しの間隔の最小 (ミリ秒)。期限はサーバーの時計、待ちは端末の時計で測るため、端末が進んでいても、
 * 状態の取得を短い間隔で繰り返さない。取り直しに失敗したときの再試行の間隔にも使う。
 */
const EXPIRY_REFRESH_MIN_MS = 30_000;

/** 判定の失敗の後に状態を取り直しても、消さない `code`。状態の表示を決めるため。 */
const STICKY_CODES = new Set([
  'daily_limit',
  'session_limit',
  'disabled',
  'not_configured',
]);

/**
 * コントローラーを作る。
 *
 * @param options クライアント、タイマー、時計。
 * @returns コントローラー。
 */
export function createLiveController(
  options: LiveControllerOptions,
): LiveController {
  const { client, schedule, now } = options;
  const engine = createLiveEngine(client);
  const listeners = new Set<() => void>();
  let disposed = false;
  let polling = false;
  let cancelPoll: (() => void) | undefined;
  let cancelExpiry: (() => void) | undefined;
  let pollDeadline = 0;
  let state: LiveControllerState = {
    status: undefined,
    live: 'stopped',
    errorCode: undefined,
    wasReady: false,
    busy: 'none',
    outcome: { status: 'idle' },
  };

  /** 状態を更新し、購読者へ知らせる。`live` は、他の項目から求め直す。 */
  function update(patch: Partial<Omit<LiveControllerState, 'live'>>): void {
    if (disposed) {
      return;
    }
    const merged = { ...state, ...patch };
    state = {
      ...merged,
      live: liveStateOf({
        status: merged.status,
        errorCode: merged.errorCode,
        wasReady: merged.wasReady,
      }),
    };
    for (const listener of [...listeners]) {
      listener();
    }
  }

  /** 例外から、エラーの `code` を求める。 */
  function codeOf(error: unknown, fallback = 'unknown'): string {
    return error instanceof LiveApiError ? error.code : fallback;
  }

  /** セッションの期限の直後に、状態を取り直す予約を入れ直す。期限が切れると、残り回数の上限の表示も戻る。 */
  function scheduleExpiryRefresh(status: LiveStatus): void {
    if (status.session === null) {
      cancelExpiry?.();
      cancelExpiry = undefined;
      return;
    }
    scheduleExpiryRefreshIn(
      Math.max(EXPIRY_REFRESH_MIN_MS, status.session.expiresAt - now() + 1000),
    );
  }

  /** 状態の取り直しを、指定の時間の後に 1 回だけ予約する。前の予約は取り消す。 */
  function scheduleExpiryRefreshIn(delay: number): void {
    cancelExpiry?.();
    cancelExpiry = undefined;
    if (disposed) {
      return;
    }
    cancelExpiry = schedule(() => {
      cancelExpiry = undefined;
      void refresh();
    }, delay);
  }

  /** 状態を取得して反映する。失敗したときは `code` を返す。 */
  async function fetchStatus(clearError = true): Promise<string | undefined> {
    try {
      const status = await client.getStatus();
      let wasReady = state.wasReady;
      if (status.phase === 'ready') {
        wasReady = true;
      } else if (status.phase === 'cold' || status.session === null) {
        // 停止した後や、セッションが切れた後の起動は、再起動ではなく、新しい起動として表示する。
        wasReady = false;
      }
      update({
        status,
        wasReady,
        ...(clearError ? { errorCode: undefined } : {}),
      });
      scheduleExpiryRefresh(status);
      return undefined;
    } catch (error) {
      const code = codeOf(error);
      update({ errorCode: code });
      // 取り直しに失敗しても、古い状態 (上限に達した、など) のままにならないよう、後で試し直す。
      if (state.status?.session) {
        scheduleExpiryRefreshIn(EXPIRY_REFRESH_MIN_MS);
      }
      return code;
    }
  }

  /** 準備完了を待つ確認を終える。 */
  function stopPolling(): void {
    polling = false;
    cancelPoll = undefined;
  }

  /** 次の確認を予約する。 */
  function scheduleNext(): void {
    cancelPoll = schedule(() => {
      cancelPoll = undefined;
      void pollOnce();
    }, POLL_INTERVAL_MS);
  }

  /** 起動中の間、状態の確認を続ける。続けている間は、二重には始めない。 */
  function startPolling(): void {
    if (disposed || polling) {
      return;
    }
    polling = true;
    pollDeadline = now() + PREPARE_TIMEOUT_MS;
    scheduleNext();
  }

  /** 状態を 1 回確かめ、準備完了、失敗、時間切れのいずれかで終える。通信の失敗では続ける。 */
  async function pollOnce(): Promise<void> {
    const failure = await fetchStatus();
    if (disposed) {
      return;
    }
    if (failure !== undefined && FATAL_CODES.has(failure)) {
      stopPolling();
      return;
    }
    const phase = state.status?.phase;
    if (failure === undefined && phase === 'ready') {
      stopPolling();
      return;
    }
    // 起動が時間切れで失敗すると、Worker は状態を停止中へ戻す。起動中でなくなったら、失敗として知らせる。
    if (
      (failure === undefined && phase !== 'warming') ||
      now() >= pollDeadline
    ) {
      stopPolling();
      update({ errorCode: 'prepare_timeout' });
      return;
    }
    scheduleNext();
  }

  /** 状態を取得し、起動中なら確認を続ける。 */
  async function refresh(): Promise<void> {
    const failure = await fetchStatus();
    if (failure === undefined && state.status?.phase === 'warming') {
      startPolling();
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    async prepare(getToken) {
      if (state.busy !== 'none') {
        return;
      }
      update({ busy: 'preparing', errorCode: undefined });
      let token: string;
      try {
        token = await getToken();
      } catch (error) {
        update({ busy: 'none', errorCode: codeOf(error, 'turnstile_failed') });
        return;
      }
      if (disposed) {
        return;
      }
      let phase: string;
      try {
        phase = await client.warmup(token);
      } catch (error) {
        update({ busy: 'none', errorCode: codeOf(error) });
        return;
      }
      // 状態を取得し終えるまで準備中のままにして、停止中の表示とボタンの再押下を避ける。
      await refresh();
      update({ busy: 'none' });
      if (phase === 'warming') {
        startPolling();
      }
      if (polling) {
        // 準備を押し直したときは、待つ時間も数え直す。
        pollDeadline = now() + PREPARE_TIMEOUT_MS;
      }
    },
    async judge(request) {
      if (state.busy !== 'none') {
        return;
      }
      update({ busy: 'judging', outcome: { status: 'loading' } });
      try {
        const result = await engine.judge(request);
        const { status } = state;
        update({
          busy: 'none',
          wasReady: true,
          errorCode: undefined,
          // 残りの回数は、成功のたびに 1 減らす。失敗の側は、状態の取り直しで合わせる。
          status:
            status?.session === null || status === undefined
              ? status
              : {
                  ...status,
                  session: {
                    ...status.session,
                    remainingJudges: Math.max(
                      0,
                      status.session.remainingJudges - 1,
                    ),
                  },
                },
          outcome: { status: 'ready', result },
        });
      } catch (error) {
        const code = codeOf(error);
        update({
          busy: 'none',
          errorCode: code,
          outcome: { status: 'error', message: liveErrorMessage(code) },
        });
        // サーバーは、上流を呼ぶ前に回数を数え、失敗でも戻さない。残りの回数とインスタンスの状態を、取り直して合わせる。
        const failure = await fetchStatus(false);
        if (failure === undefined && !STICKY_CODES.has(code)) {
          update({ errorCode: undefined });
        }
        if (state.status?.phase === 'warming') {
          startPolling();
        }
      }
    },
    clearOutcome() {
      update({ outcome: { status: 'idle' } });
    },
    dispose() {
      disposed = true;
      cancelPoll?.();
      cancelExpiry?.();
      cancelPoll = undefined;
      cancelExpiry = undefined;
      listeners.clear();
    },
  };
}
