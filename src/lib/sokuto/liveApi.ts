/**
 * ライブ推論の API (`/api/sokuto/*`) を呼ぶクライアントと、状態の表示の対応。
 *
 * 画面は、`createLiveEngine` が返すエンジンの `judge` を、事前計算のエンジンと同じ形で呼ぶ。
 * API のエラーは {@link LiveApiError} にそろえ、画面が `code` で表示を選べるようにする。
 */
import type { SokutoEngine } from './engine';
import type {
  GatingMode,
  JudgeRequest,
  JudgeResult,
  SystemOneResponse,
} from './types';

/** `fetch` と同じ形の関数。テストで差し替えるために受け取る。 */
export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** Cloud Run のインスタンスの状態。 */
export type InstancePhase = 'cold' | 'warming' | 'ready';

/** API が返すセッションの状態。 */
export interface LiveSession {
  /** 残りの判定の回数。 */
  readonly remainingJudges: number;
  /** セッションの期限 (UNIX 時刻のミリ秒)。 */
  readonly expiresAt: number;
}

/** `GET /api/sokuto/status` の応答。 */
export interface LiveStatus {
  /** Turnstile のサイトキー。 */
  readonly turnstileSiteKey: string;
  /** セッション。無ければ `null`。 */
  readonly session: LiveSession | null;
  /** インスタンスの状態。セッションが無いと分からないため、省略されうる。 */
  readonly phase: InstancePhase | undefined;
  /** 1 日の判定の上限に達したか。 */
  readonly dailyJudgesExhausted: boolean;
}

/** 画面に出す、ライブ推論の状態。 */
export type LiveState =
  'stopped' | 'starting' | 'ready' | 'restarting' | 'limit' | 'paused';

/** API のエラー。`status` が 0 のときは、通信の失敗。 */
export class LiveApiError extends Error {
  readonly status: number;
  /** API のエラーの `code`。読み取れなければ `unknown`、通信の失敗なら `network`。 */
  readonly code: string;
  /** `Retry-After` の秒数。無ければ `undefined`。 */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'LiveApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** オブジェクトか。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 0 以上の整数か。 */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * `GET /api/sokuto/status` の応答を読み取る。
 *
 * @param value 応答の JSON。
 * @returns 状態。
 * @throws {TypeError} 想定の形でない場合。
 */
export function parseLiveStatus(value: unknown): LiveStatus {
  if (!isRecord(value) || typeof value.turnstileSiteKey !== 'string') {
    throw new TypeError('status の応答が、想定の形ではありません。');
  }
  const { session, instance, dailyJudgesExhausted } = value;
  let parsedSession: LiveSession | null;
  if (session === null) {
    parsedSession = null;
  } else if (
    isRecord(session) &&
    isCount(session.remainingJudges) &&
    isCount(session.expiresAt)
  ) {
    parsedSession = {
      remainingJudges: session.remainingJudges,
      expiresAt: session.expiresAt,
    };
  } else {
    throw new TypeError('status の session が、想定の形ではありません。');
  }
  let phase: InstancePhase | undefined;
  if (instance !== undefined) {
    if (
      !isRecord(instance) ||
      (instance.phase !== 'cold' &&
        instance.phase !== 'warming' &&
        instance.phase !== 'ready')
    ) {
      throw new TypeError('status の instance が、想定の形ではありません。');
    }
    phase = instance.phase;
  }
  if (
    dailyJudgesExhausted !== undefined &&
    typeof dailyJudgesExhausted !== 'boolean'
  ) {
    throw new TypeError(
      'status の dailyJudgesExhausted が、真偽値ではありません。',
    );
  }
  return {
    turnstileSiteKey: value.turnstileSiteKey,
    session: parsedSession,
    phase,
    dailyJudgesExhausted: dailyJudgesExhausted ?? false,
  };
}

/** {@link liveStateOf} の入力。 */
export interface LiveStateInput {
  /** 直近に取得した状態。 */
  readonly status?: LiveStatus;
  /** 直近の API のエラーの `code`。 */
  readonly errorCode?: string;
  /** 準備完了を一度でも見たか。見た後の起動中は、再起動中と表示する。 */
  readonly wasReady?: boolean;
}

/**
 * API の状態とエラーから、画面に出す状態を決める。
 * 優先順位は、一時停止中、上限に達した、インスタンスの状態の順。
 *
 * @param input 直近の状態、エラーの `code`、準備完了の履歴。
 * @returns 画面に出す状態。
 */
export function liveStateOf(input: LiveStateInput): LiveState {
  const { status, errorCode, wasReady } = input;
  if (errorCode === 'disabled' || errorCode === 'not_configured') {
    return 'paused';
  }
  if (
    errorCode === 'daily_limit' ||
    errorCode === 'session_limit' ||
    status?.dailyJudgesExhausted === true ||
    status?.session?.remainingJudges === 0
  ) {
    return 'limit';
  }
  switch (status?.phase) {
    case 'ready':
      return 'ready';
    case 'warming':
      return wasReady === true ? 'restarting' : 'starting';
    default:
      return 'stopped';
  }
}

/**
 * 要求から、API へ送るゲーティングの設定の選び方を求める。
 *
 * @param request 判定の要求。
 * @returns `gating` が無ければ `default`、あれば `tuned`。
 */
export function gatingModeOf(request: JudgeRequest): GatingMode {
  return request.gating === undefined ? 'default' : 'tuned';
}

/** ライブ推論の API のクライアント。 */
export interface LiveClient {
  /** セッションとインスタンスの状態を取得する。 */
  getStatus(): Promise<LiveStatus>;
  /** Turnstile のトークンを渡して、セッションを作り、インスタンスを起こす。 */
  warmup(turnstileToken: string): Promise<InstancePhase>;
  /** 判定を行う。 */
  judge(request: JudgeRequest): Promise<SystemOneResponse>;
}

/** {@link createLiveClient} の設定。 */
export interface LiveClientOptions {
  /** `fetch`。既定では、グローバルの `fetch`。 */
  readonly fetch?: FetchLike;
  /** API のパスの前に付ける文字列。同じオリジンなら空。 */
  readonly baseUrl?: string;
}

/** 1 回の API の呼び出しを待つ上限 (ミリ秒)。 */
const REQUEST_TIMEOUT_MS = 70_000;

/** 秒数の文字列を読む。数でなければ `undefined`。 */
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/u.test(value.trim())) {
    return undefined;
  }
  return Number(value.trim());
}

/** エラーの応答を {@link LiveApiError} にする。 */
async function toApiError(response: Response): Promise<LiveApiError> {
  let code = 'unknown';
  let message = '判定の API からエラーが返りました。';
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && isRecord(body.error)) {
      if (typeof body.error.code === 'string') {
        code = body.error.code;
      }
      if (typeof body.error.message === 'string') {
        message = body.error.message;
      }
    }
  } catch {
    // 本文を読めないときは、既定の code と文を使う。
  }
  return new LiveApiError(
    response.status,
    code,
    message,
    parseRetryAfter(response.headers.get('Retry-After')),
  );
}

/**
 * ライブ推論の API のクライアントを作る。
 *
 * @param options 設定。
 * @returns クライアント。失敗は {@link LiveApiError} で拒否する。
 */
export function createLiveClient(options: LiveClientOptions = {}): LiveClient {
  const baseUrl = options.baseUrl ?? '';
  // `this` を失わないよう、グローバルの fetch は包んで呼ぶ。
  const fetchFn: FetchLike =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  /** 要求を送り、成功なら応答の JSON を返す。 */
  async function request(path: string, init: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchFn(`${baseUrl}/api/sokuto/${path}`, {
        ...init,
        credentials: 'same-origin',
        // 応答が返らないまま操作の中のままにならないよう、Worker の判定の待ち (55 秒) より少し長い時間で打ち切る。
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new LiveApiError(0, 'network', '通信に失敗しました。');
    }
    if (!response.ok) {
      throw await toApiError(response);
    }
    try {
      return await response.json();
    } catch {
      throw new LiveApiError(
        response.status,
        'invalid_response',
        '応答を読み取れませんでした。',
      );
    }
  }

  return {
    async getStatus() {
      try {
        return parseLiveStatus(await request('status', { method: 'GET' }));
      } catch (error) {
        if (error instanceof TypeError) {
          throw new LiveApiError(
            200,
            'invalid_response',
            '応答を読み取れませんでした。',
          );
        }
        throw error;
      }
    },
    async warmup(turnstileToken) {
      const body = await request('warmup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turnstileToken }),
      });
      const phase =
        isRecord(body) && isRecord(body.instance)
          ? body.instance.phase
          : undefined;
      if (phase !== 'cold' && phase !== 'warming' && phase !== 'ready') {
        throw new LiveApiError(
          200,
          'invalid_response',
          '応答を読み取れませんでした。',
        );
      }
      return phase;
    },
    async judge(judgeRequest) {
      const body = await request('judge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: judgeRequest.state,
          questions: judgeRequest.questions,
          gatingMode: gatingModeOf(judgeRequest),
        }),
      });
      if (!isRecord(body) || !isRecord(body.answers)) {
        throw new LiveApiError(
          200,
          'invalid_response',
          '応答を読み取れませんでした。',
        );
      }
      return body as unknown as SystemOneResponse;
    },
  };
}

/**
 * ライブ推論のエンジンを作る。Tier 1 だけを扱い、Tier 2 の要求は送らずに拒否する。
 *
 * @param client API のクライアント。
 * @returns `judge` が API を呼ぶエンジン。サーバー内の時間は測れないため、`timing` は `null`。
 */
export function createLiveEngine(client: LiveClient): SokutoEngine {
  return {
    id: 'live',
    judge: async (judgeRequest): Promise<JudgeResult> => {
      if (judgeRequest.tier !== 'tier1') {
        throw new RangeError('ライブ推論は Tier 1 だけに対応しています。');
      }
      return { response: await client.judge(judgeRequest), timing: null };
    },
  };
}
