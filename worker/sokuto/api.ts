/**
 * ライブ推論の API (`/api/sokuto/*`) の処理。
 *
 * - `GET /status`: サイトキーと、セッションの状態、インスタンスの状態を返す。起動中は、`/ready` を確かめる。
 * - `POST /warmup`: Turnstile を検証し、セッションを作り、停止中なら Cloud Run を起動させる。
 * - `POST /judge`: 入力を検査し、回数を減らして、Cloud Run の `/v1/systemone` に転送する。
 *
 * 入口の検査は、パス、Origin、停止スイッチ、設定、の順に行う。回数と状態は Durable Object (`GuardClient`) が持つ。
 * Turnstile、Cloud Run、ID トークンは、`ApiDeps` で差し替えられる。
 */
import { TURNSTILE_ACTION } from '../../src/lib/sokuto/turnstileAction';
import { readBodyLimited } from './body';
import { DEFAULT_LIMITS, type InstancePhase, type LimitScope } from './guard';
import {
  createGuardClient,
  type GuardClient,
  type GuardNamespaceLike,
} from './guardClient';
import { getSharedIdTokenProvider, type FetchLike } from './jwt';
import { logEvent, safeErrorName } from './log';
import { isOriginAllowed, matchSokutoRoute } from './route';
import {
  buildClearCookie,
  buildSessionCookie,
  isLiveEnabled,
  normalizeCloudRunUrl,
  parseSessionId,
} from './session';
import { verifyTurnstile } from './turnstile';
import {
  apiErrorForUpstream,
  errorResponse,
  UPSTREAM_RETRY_AFTER_SECONDS,
} from './upstream';
import {
  buildUpstreamBody,
  MAX_BODY_BYTES,
  parseJudgeRequest,
} from './validate';

/** Worker の環境のうち、ライブ推論が使う項目。 */
export interface SokutoEnv {
  /** 停止スイッチ。文字列の `true` のときだけ受け付ける。 */
  SOKUTO_LIVE_ENABLED?: string;
  /** Cloud Run のサービスの URL。 */
  SOKUTO_CLOUD_RUN_URL?: string;
  /** サービスアカウントの鍵の JSON (シークレット)。 */
  SOKUTO_SERVICE_ACCOUNT_KEY?: string;
  /** Turnstile の秘密鍵 (シークレット)。 */
  TURNSTILE_SECRET_KEY?: string;
  /** Turnstile のサイトキー。画面に渡す。 */
  TURNSTILE_SITE_KEY?: string;
  /** 回数の上限と状態を持つ Durable Object。 */
  SOKUTO_GUARD?: GuardNamespaceLike;
}

/** 差し替えられる依存。省略した項目は、環境から作る。 */
export interface ApiDeps {
  guard?: GuardClient;
  fetch?: FetchLike;
  /** Cloud Run を呼ぶための ID トークンを返す。 */
  getIdToken?: () => Promise<string>;
}

/** 応答の後も続ける処理を登録する窓口。 */
export interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** Turnstile の `action`。画面と一致させる。 */
export const WARMUP_ACTION = TURNSTILE_ACTION;

/** `warmup` の本文の上限 (バイト)。Turnstile のトークンは最大 2,048 文字。 */
const MAX_WARMUP_BODY_BYTES = 4096;

/** `/ready` と判定の転送を待つ上限 (ミリ秒)。 */
const READY_TIMEOUT_MS = 10_000;
const JUDGE_TIMEOUT_MS = 55_000;

/** 状態を返す応答に使う JSON。 */
function jsonResponse(
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/** 上限の種類から、エラーの識別子を返す。 */
function limitCode(scope: LimitScope): string {
  return scope === 'session' ? 'session_limit' : 'daily_limit';
}

/** 上限に達したときの説明。 */
function limitMessage(scope: LimitScope): string {
  return scope === 'session'
    ? 'このセッションの判定の回数の上限に達しました。'
    : '本日の利用の上限に達しました。日付が変わる (UTC) と再開します。';
}

/** 準備ができていないときのエラーを返す。 */
function notReadyResponse(phase: 'cold' | 'warming'): Response {
  return errorResponse(
    503,
    phase === 'warming' ? 'instance_warming' : 'instance_cold',
    phase === 'warming'
      ? '判定のサーバーを起動しています。準備ができるまで待ってください。'
      : '判定のサーバーが停止しています。「実行の準備」を押してください。',
    { retryAfterSeconds: UPSTREAM_RETRY_AFTER_SECONDS },
  );
}

/**
 * ライブ推論の API のリクエストを処理する。
 *
 * @param request リクエスト。
 * @param env Worker の環境。
 * @param ctx 応答の後も続ける処理を登録する窓口。
 * @param deps 差し替える依存。
 * @returns 応答。`/api/sokuto` の配下でなければ `null` (呼び出し側が静的アセットを返す)。
 */
export async function handleSokutoApi(
  request: Request,
  env: SokutoEnv,
  ctx: WaitUntilContext,
  deps: ApiDeps = {},
): Promise<Response | null> {
  const url = new URL(request.url);
  const route = matchSokutoRoute(request.method, url.pathname);
  if (route === null) {
    return null;
  }
  if (route.kind === 'not_found') {
    return errorResponse(404, 'not_found', '見つかりません。');
  }
  if (route.kind === 'method_not_allowed') {
    return errorResponse(
      405,
      'method_not_allowed',
      '許可していないメソッドです。',
      {
        headers: { Allow: route.allow },
      },
    );
  }
  if (!isOriginAllowed(request)) {
    return errorResponse(
      403,
      'forbidden_origin',
      'このオリジンからの要求は受け付けません。',
    );
  }
  if (!isLiveEnabled(env.SOKUTO_LIVE_ENABLED)) {
    return errorResponse(503, 'disabled', 'ライブ推論は一時停止中です。');
  }
  const cloudRunUrl = normalizeCloudRunUrl(env.SOKUTO_CLOUD_RUN_URL);
  const guard =
    deps.guard ??
    (env.SOKUTO_GUARD === undefined
      ? undefined
      : createGuardClient(env.SOKUTO_GUARD));
  if (
    cloudRunUrl === undefined ||
    guard === undefined ||
    !env.SOKUTO_SERVICE_ACCOUNT_KEY ||
    !env.TURNSTILE_SECRET_KEY ||
    !env.TURNSTILE_SITE_KEY
  ) {
    return errorResponse(
      503,
      'not_configured',
      'ライブ推論の設定が済んでいません。',
    );
  }

  const fetchFn: FetchLike =
    deps.fetch ?? ((input, init) => fetch(input, init));
  const getIdToken =
    deps.getIdToken ??
    (() =>
      getSharedIdTokenProvider(
        env.SOKUTO_SERVICE_ACCOUNT_KEY,
        cloudRunUrl,
        fetchFn,
      ).getIdToken());
  const context: Context = {
    request,
    url,
    secure: url.protocol === 'https:',
    env,
    siteKey: env.TURNSTILE_SITE_KEY,
    turnstileSecret: env.TURNSTILE_SECRET_KEY,
    cloudRunUrl,
    guard,
    fetchFn,
    getIdToken,
    ctx,
  };

  try {
    switch (route.endpoint) {
      case 'status':
        return await handleStatus(context);
      case 'warmup':
        return await handleWarmup(context);
      case 'judge':
        return await handleJudge(context);
    }
  } catch (error) {
    logEvent({
      event: 'sokuto_internal_error',
      errorName: safeErrorName(error),
    });
    return errorResponse(500, 'internal_error', '内部のエラーが起きました。', {
      retryAfterSeconds: UPSTREAM_RETRY_AFTER_SECONDS,
    });
  }
}

/** 各 API の処理が使う、検査済みの値と依存。 */
interface Context {
  readonly request: Request;
  readonly url: URL;
  readonly secure: boolean;
  readonly env: SokutoEnv;
  readonly siteKey: string;
  readonly turnstileSecret: string;
  readonly cloudRunUrl: string;
  readonly guard: GuardClient;
  readonly fetchFn: FetchLike;
  readonly getIdToken: () => Promise<string>;
  readonly ctx: WaitUntilContext;
}

/**
 * Cloud Run の `/ready` を 1 回確かめ、結果を Durable Object に記録する。例外は外へ出さない。
 *
 * @returns 200 が返れば `true`。
 */
async function probeReady(context: Context): Promise<boolean> {
  let ready = false;
  try {
    const token = await context.getIdToken();
    const response = await context.fetchFn(`${context.cloudRunUrl}/ready`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(READY_TIMEOUT_MS),
    });
    ready = response.status === 200;
    // 本文は使わない。接続を解放するため、読まずに捨てる。
    await response.body?.cancel();
    // 起動中の 503 は想定の応答。認証の失敗など、それ以外は設定の誤りの手がかりとして残す。
    if (!ready && response.status !== 503) {
      logEvent({
        event: 'sokuto_probe_failed',
        upstreamStatus: response.status,
      });
    }
  } catch (error) {
    ready = false;
    logEvent({
      event: 'sokuto_probe_failed',
      errorName: safeErrorName(error),
    });
  }
  try {
    await context.guard.recordProbe(ready);
  } catch {
    // 記録できなくても、次の確認で取り戻せる。
  }
  return ready;
}

/** `GET /api/sokuto/status`。 */
async function handleStatus(context: Context): Promise<Response> {
  const sessionId = parseSessionId(context.request, context.secure);
  const anonymous = { turnstileSiteKey: context.siteKey, session: null };
  if (sessionId === undefined) {
    return jsonResponse(anonymous);
  }
  const status = await context.guard.status(sessionId);
  if (status.session === null) {
    return jsonResponse(anonymous, {
      'Set-Cookie': buildClearCookie(context.secure),
    });
  }
  let phase: InstancePhase = status.phase;
  if (status.probeDue && (await probeReady(context))) {
    // 時間切れの評価などで、記録が反映されないことがある。応答は、Durable Object が持つ状態に合わせる。
    try {
      const after = await context.guard.status(sessionId);
      if (after.session !== null) {
        phase = after.phase;
      }
    } catch {
      // 取り直せなければ、記録の前の状態を返す。
    }
  }
  return jsonResponse({
    turnstileSiteKey: context.siteKey,
    session: status.session,
    instance: { phase },
    dailyJudgesExhausted: status.dailyJudgesExhausted,
  });
}

/** `POST /api/sokuto/warmup`。 */
async function handleWarmup(context: Context): Promise<Response> {
  const body = await readBodyLimited(context.request, MAX_WARMUP_BODY_BYTES);
  if (!body.ok) {
    return errorResponse(413, 'input_too_large', '要求が大きすぎます。');
  }
  let token: unknown;
  try {
    token = (JSON.parse(body.text) as { turnstileToken?: unknown } | null)
      ?.turnstileToken;
  } catch {
    token = undefined;
  }
  if (typeof token !== 'string' || token === '') {
    return errorResponse(
      400,
      'invalid_body',
      '要求の本文が、想定の形ではありません。',
    );
  }
  const verified = await verifyTurnstile({
    secret: context.turnstileSecret,
    token,
    expectedHostname: context.url.hostname,
    expectedAction: WARMUP_ACTION,
    fetch: context.fetchFn,
  });
  if (!verified.ok) {
    if (verified.reason === 'unavailable') {
      logEvent({ event: 'sokuto_turnstile_unavailable' });
      return errorResponse(
        503,
        'turnstile_unavailable',
        '人間かどうかの確認ができませんでした。しばらくしてから試してください。',
        {
          retryAfterSeconds: UPSTREAM_RETRY_AFTER_SECONDS,
        },
      );
    }
    return errorResponse(
      403,
      'turnstile_failed',
      '人間かどうかの確認に失敗しました。',
    );
  }

  const result = await context.guard.warmup(
    parseSessionId(context.request, context.secure),
  );
  if (result.kind === 'limited') {
    return errorResponse(
      429,
      limitCode(result.scope),
      limitMessage(result.scope),
      {
        retryAfterSeconds: result.retryAfterSeconds,
      },
    );
  }
  if (result.startInstance) {
    context.ctx.waitUntil(probeReady(context));
  }
  const headers: Record<string, string> = {};
  if (result.created) {
    headers['Set-Cookie'] = buildSessionCookie(
      result.sessionId,
      context.secure,
      SESSION_LIFETIME_SECONDS,
    );
  }
  return jsonResponse({ instance: { phase: result.phase } }, headers);
}

/** セッションの Cookie の有効期間 (秒)。Durable Object のセッションの有効期間と合わせる。 */
const SESSION_LIFETIME_SECONDS = DEFAULT_LIMITS.sessionLifetimeMs / 1000;

/** `POST /api/sokuto/judge`。 */
async function handleJudge(context: Context): Promise<Response> {
  const sessionId = parseSessionId(context.request, context.secure);
  if (sessionId === undefined) {
    return errorResponse(
      401,
      'no_session',
      'セッションがありません。「実行の準備」を押してください。',
    );
  }
  const body = await readBodyLimited(context.request, MAX_BODY_BYTES);
  if (!body.ok) {
    return errorResponse(
      413,
      'input_too_large',
      '入力が、受け付けられる上限を超えています。',
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(body.text);
  } catch {
    return errorResponse(
      400,
      'invalid_body',
      '要求の本文が、想定の形ではありません。',
    );
  }
  const parsed = parseJudgeRequest(raw);
  if (!parsed.ok) {
    return errorResponse(parsed.status, parsed.code, parsed.message);
  }

  const admission = await context.guard.admitJudge(sessionId);
  switch (admission.kind) {
    case 'no_session':
      return errorResponse(
        401,
        'no_session',
        'セッションが切れました。「実行の準備」を押してください。',
        {
          headers: { 'Set-Cookie': buildClearCookie(context.secure) },
        },
      );
    case 'limited':
      return errorResponse(
        429,
        limitCode(admission.scope),
        limitMessage(admission.scope),
        {
          retryAfterSeconds: admission.retryAfterSeconds,
        },
      );
    case 'not_ready':
      return notReadyResponse(admission.phase);
    case 'ok':
      break;
  }

  let token: string;
  try {
    token = await context.getIdToken();
  } catch (error) {
    logEvent({
      event: 'sokuto_token_error',
      errorName: safeErrorName(error),
    });
    return errorResponse(
      502,
      'upstream_auth',
      '判定のサーバーへの認証に失敗しました。',
    );
  }

  let upstream: Response | undefined;
  try {
    upstream = await context.fetchFn(`${context.cloudRunUrl}/v1/systemone`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildUpstreamBody(parsed.value)),
      signal: AbortSignal.timeout(JUDGE_TIMEOUT_MS),
    });
  } catch {
    upstream = undefined;
  }

  if (upstream?.ok) {
    context.ctx.waitUntil(recordOutcome(context, 'served'));
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
  // 失敗した応答の本文は使わない。接続を解放するため、読まずに捨てる。
  await upstream?.body?.cancel().catch(() => undefined);
  const error = apiErrorForUpstream(upstream?.status);
  logEvent({
    event: error.unavailable
      ? 'sokuto_upstream_unavailable'
      : error.code === 'upstream_auth'
        ? 'sokuto_upstream_auth'
        : 'sokuto_upstream_error',
    upstreamStatus: upstream?.status,
  });
  if (error.unavailable) {
    context.ctx.waitUntil(recordOutcome(context, 'unavailable'));
  }
  return errorResponse(error.status, error.code, error.message, {
    retryAfterSeconds: error.retryAfterSeconds,
  });
}

/** 判定の結果を Durable Object に記録する。失敗しても応答には影響させない。 */
async function recordOutcome(
  context: Context,
  outcome: 'served' | 'unavailable',
): Promise<void> {
  try {
    await context.guard.recordJudgeOutcome(outcome);
  } catch {
    // 記録できなくても、無通信の時間切れで状態は戻る。
  }
}
