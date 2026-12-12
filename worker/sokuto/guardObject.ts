/**
 * Cloud Run のインスタンスの状態と回数の上限を持つ Durable Object (SQLite)。
 *
 * 全体で 1 つだけを使う (`createGuardClient`)。Worker からの内部の `fetch` を受け、`GuardCore` に渡す。
 * `cloudflare:workers` の `DurableObject` を継承せず、`fetch` だけを持つクラスにして、Node のテストから読み込めるようにしている。
 */
import { GuardCore, DEFAULT_LIMITS } from './guard';
import {
  initSchema,
  SqliteGuardStore,
  type SqlStorageLike,
} from './sqliteStore';

/** Durable Object の状態のうち、使う範囲の型。 */
export interface GuardStateLike {
  readonly storage: { readonly sql: SqlStorageLike };
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

/** 推測できないセッション ID を作る (256 ビットの乱数の 16 進数)。 */
function randomSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/** 内部の呼び出しの本文から、文字列の項目を読む。 */
function readString(
  body: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = body[key];
  return typeof value === 'string' ? value : undefined;
}

/** `GuardCore` を持つ Durable Object。 */
export class SokutoGuard {
  private readonly core: GuardCore;

  /**
   * @param state Durable Object の状態。
   * @param _env 環境 (使わない)。
   */
  constructor(state: GuardStateLike, _env?: unknown) {
    void state.blockConcurrencyWhile(async () => {
      initSchema(state.storage.sql);
    });
    this.core = new GuardCore(
      new SqliteGuardStore(state.storage.sql),
      DEFAULT_LIMITS,
      randomSessionId,
    );
  }

  /**
   * 内部の呼び出しを処理する。呼び出しは `POST` で、本文は JSON。
   *
   * @param request Worker からの内部のリクエスト。
   * @returns 結果の JSON。未知のパスは 404。
   */
  async fetch(request: Request): Promise<Response> {
    const now = Date.now();
    const parsed: unknown = await request.json().catch(() => ({}));
    const body: Record<string, unknown> =
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    switch (new URL(request.url).pathname) {
      case '/status':
        return Response.json(
          this.core.status(readString(body, 'sessionId'), now),
        );
      case '/warmup':
        return Response.json(
          this.core.warmup(readString(body, 'sessionId'), now),
        );
      case '/admit':
        return Response.json(
          this.core.admitJudge(readString(body, 'sessionId'), now),
        );
      case '/probe':
        this.core.recordProbe(body.succeeded === true, now);
        return Response.json({});
      case '/outcome':
        this.core.recordJudgeOutcome(
          body.outcome === 'served' ? 'served' : 'unavailable',
          now,
        );
        return Response.json({});
      default:
        return new Response('not found', { status: 404 });
    }
  }
}
