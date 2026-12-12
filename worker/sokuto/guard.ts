/**
 * Cloud Run のインスタンスの状態と、回数の上限を管理する `GuardCore`。
 *
 * Durable Object の中で、1 つのインスタンスだけが動く。入出力は `GuardStore` に隔て、
 * 時刻は引数で受け取るため、状態遷移を時計なしでテストできる。
 *
 * インスタンスの状態は次の 3 つで、遷移は `GuardCore` の各メソッドの冒頭で時間の経過を評価してから行う。
 *
 * - `cold`: 停止中。`warmup` で `warming` に移る (起動の回数の上限内に限る)。
 * - `warming`: 起動中。`/ready` が 200 なら `ready` に、120 秒で準備できなければ `cold` に移る。
 * - `ready`: 準備完了。判定が 503 なら `warming` に、最後の通信から 14 分で `cold` に移る。
 *
 * 状態とは別に、UTC の日ごとの回数の上限 (起動、判定、セッション) を数える。
 * 上限に達した場合は、拒否の判断では何も書き込まない (Durable Object の書き込みの上限を、拒否の繰り返しで消費しないため。時間の経過による `cold` への遷移だけは書く)。
 */

/** インスタンスの状態。 */
export type InstancePhase = 'cold' | 'warming' | 'ready';

/** インスタンスの状態の記録。時刻はエポックミリ秒。 */
export interface InstanceRecord {
  readonly phase: InstancePhase;
  /** 今の状態になった時刻。`warming` の時間切れの起点。 */
  readonly phaseSince: number;
  /** 最後に判定が成功した、または `ready` になった時刻。`ready` の無通信の起点。 */
  readonly lastActivityAt: number;
  /** 最後に `/ready` の確認を指示した時刻。確認の間隔を空けるのに使う。 */
  readonly lastProbeAt: number;
}

/** UTC の 1 日の回数。 */
export interface DailyCounts {
  readonly warmups: number;
  readonly judges: number;
  readonly sessions: number;
}

/** セッションの記録。 */
export interface SessionRecord {
  readonly expiresAt: number;
  readonly judges: number;
}

/** 上限と時間の設定。 */
export interface GuardLimits {
  /** 1 日の起動の回数。 */
  readonly dailyWarmups: number;
  /** 1 日の判定の回数。 */
  readonly dailyJudges: number;
  /** 1 日のセッションの数。 */
  readonly dailySessions: number;
  /** セッションの有効期間 (ミリ秒)。 */
  readonly sessionLifetimeMs: number;
  /** 1 セッションの判定の回数。 */
  readonly sessionMaxJudges: number;
  /** 起動の待ちの上限 (ミリ秒)。超えたら `cold` に戻す。 */
  readonly warmingTimeoutMs: number;
  /** 無通信で `cold` とみなすまでの時間 (ミリ秒)。 */
  readonly idleTimeoutMs: number;
  /** `/ready` の確認の最小の間隔 (ミリ秒)。 */
  readonly probeIntervalMs: number;
}

/** 既定の上限。回数は仮の値で、実機の測定で見直す。 */
export const DEFAULT_LIMITS: GuardLimits = {
  dailyWarmups: 30,
  dailyJudges: 300,
  dailySessions: 100,
  sessionLifetimeMs: 15 * 60 * 1000,
  sessionMaxJudges: 20,
  warmingTimeoutMs: 120 * 1000,
  idleTimeoutMs: 14 * 60 * 1000,
  probeIntervalMs: 3000,
};

/** 状態の保存先。Durable Object では SQLite、テストではメモリ。 */
export interface GuardStore {
  getInstance(): InstanceRecord;
  setInstance(record: InstanceRecord): void;
  getDaily(day: string): DailyCounts;
  setDaily(day: string, counts: DailyCounts): void;
  getSession(id: string): SessionRecord | undefined;
  setSession(id: string, record: SessionRecord): void;
  /** 期限 (`expiresAt`) が `now` 以前のセッションを消す。 */
  deleteExpiredSessions(now: number): void;
}

/** 回数の上限の種類。 */
export type LimitScope = 'sessions' | 'warmups' | 'session' | 'daily';

/** `status` の結果。セッションが無効なら、状態を明かさない。 */
export type StatusResult =
  | { readonly session: null }
  | {
      readonly session: {
        readonly remainingJudges: number;
        readonly expiresAt: number;
      };
      readonly phase: InstancePhase;
      /** 1 日の判定の上限に達している。 */
      readonly dailyJudgesExhausted: boolean;
      /** 呼び出し側が、`/ready` を 1 回確かめる番であること。真を返した時点で、確認の時刻を記録済み。 */
      readonly probeDue: boolean;
    };

/** `warmup` の結果。 */
export type WarmupResult =
  | {
      readonly kind: 'ok';
      readonly sessionId: string;
      /** 新しいセッションを作った。 */
      readonly created: boolean;
      /** 呼び出し側が、`/ready` を呼んで起動させる番であること。同時の呼び出しのうち、1 つだけが真になる。 */
      readonly startInstance: boolean;
      readonly phase: InstancePhase;
    }
  | {
      readonly kind: 'limited';
      readonly scope: Extract<LimitScope, 'sessions' | 'warmups'>;
      readonly retryAfterSeconds: number;
    };

/** `admitJudge` の結果。 */
export type JudgeAdmission =
  | { readonly kind: 'ok'; readonly remainingJudges: number }
  | { readonly kind: 'no_session' }
  | {
      readonly kind: 'limited';
      readonly scope: Extract<LimitScope, 'session' | 'daily'>;
      readonly retryAfterSeconds: number;
    }
  | { readonly kind: 'not_ready'; readonly phase: 'cold' | 'warming' };

/** 1 日のミリ秒。 */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 時刻から、UTC の日付の文字列 (`YYYY-MM-DD`) を返す。
 *
 * @param now エポックミリ秒。
 * @returns UTC の日付。
 */
function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** 次の UTC の日の始まりまでの秒数 (切り上げ)。 */
function secondsUntilNextUtcDay(now: number): number {
  const nextDay = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
  return Math.ceil((nextDay - now) / 1000);
}

/** ミリ秒を、切り上げた秒にする。 */
function ceilSeconds(milliseconds: number): number {
  return Math.ceil(milliseconds / 1000);
}

/** インスタンスの状態と、回数の上限を管理する。 */
export class GuardCore {
  private readonly store: GuardStore;
  private readonly limits: GuardLimits;
  private readonly newSessionId: () => string;

  /**
   * @param store 状態の保存先。
   * @param limits 上限と時間の設定。
   * @param newSessionId 新しいセッション ID を作る関数 (推測できない乱数であること)。
   */
  constructor(
    store: GuardStore,
    limits: GuardLimits,
    newSessionId: () => string,
  ) {
    this.store = store;
    this.limits = limits;
    this.newSessionId = newSessionId;
  }

  /**
   * 状態を返す。`warming` の間に、確認の間隔が空いていれば、確認する番であることを知らせる。
   *
   * @param sessionId セッション ID。
   * @param now 現在時刻 (エポックミリ秒)。
   * @returns 状態。セッションが無効なら `{ session: null }`。
   */
  status(sessionId: string | undefined, now: number): StatusResult {
    const instance = this.settle(now);
    const session = this.validSession(sessionId, now);
    if (session === undefined) {
      return { session: null };
    }
    let probeDue = false;
    if (
      instance.phase === 'warming' &&
      now - instance.lastProbeAt >= this.limits.probeIntervalMs
    ) {
      probeDue = true;
      this.store.setInstance({ ...instance, lastProbeAt: now });
    }
    return {
      session: {
        remainingJudges: Math.max(
          0,
          this.limits.sessionMaxJudges - session.judges,
        ),
        expiresAt: session.expiresAt,
      },
      phase: instance.phase,
      dailyJudgesExhausted:
        this.store.getDaily(utcDay(now)).judges >= this.limits.dailyJudges,
      probeDue,
    };
  }

  /**
   * 実行準備の要求を受ける。セッションを作り (有効なものを持っていれば再利用)、停止中なら起動を指示する。
   * 上限に達していれば、何も書き込まずに拒否する。
   *
   * @param sessionId 既存のセッション ID。
   * @param now 現在時刻 (エポックミリ秒)。
   * @returns セッションと状態、または上限による拒否。
   */
  warmup(sessionId: string | undefined, now: number): WarmupResult {
    const instance = this.settle(now);
    const day = utcDay(now);
    const daily = this.store.getDaily(day);
    const existing = this.validSession(sessionId, now);

    if (existing === undefined && daily.sessions >= this.limits.dailySessions) {
      return {
        kind: 'limited',
        scope: 'sessions',
        retryAfterSeconds: secondsUntilNextUtcDay(now),
      };
    }
    const mustStart = instance.phase === 'cold';
    if (mustStart && daily.warmups >= this.limits.dailyWarmups) {
      return {
        kind: 'limited',
        scope: 'warmups',
        retryAfterSeconds: secondsUntilNextUtcDay(now),
      };
    }

    let nextPhase = instance.phase;
    if (mustStart) {
      nextPhase = 'warming';
      this.store.setInstance({
        ...instance,
        phase: 'warming',
        phaseSince: now,
        lastProbeAt: now,
      });
    }
    let nextDaily = daily;
    let resultId = sessionId ?? '';
    if (existing === undefined) {
      this.store.deleteExpiredSessions(now);
      resultId = this.newSessionId();
      this.store.setSession(resultId, {
        expiresAt: now + this.limits.sessionLifetimeMs,
        judges: 0,
      });
      nextDaily = { ...nextDaily, sessions: nextDaily.sessions + 1 };
    }
    if (mustStart) {
      nextDaily = { ...nextDaily, warmups: nextDaily.warmups + 1 };
    }
    if (nextDaily !== daily) {
      this.store.setDaily(day, nextDaily);
    }
    return {
      kind: 'ok',
      sessionId: resultId,
      created: existing === undefined,
      startInstance: mustStart,
      phase: nextPhase,
    };
  }

  /**
   * 判定を受け付けてよいかを調べ、受け付ける場合は回数を減らす。
   * 上限に達している場合と、準備ができていない場合は、何も書き込まない。
   *
   * @param sessionId セッション ID。
   * @param now 現在時刻 (エポックミリ秒)。
   * @returns 受け付ける、または拒否の理由。
   */
  admitJudge(sessionId: string | undefined, now: number): JudgeAdmission {
    const instance = this.settle(now);
    const session = this.validSession(sessionId, now);
    if (session === undefined || sessionId === undefined) {
      return { kind: 'no_session' };
    }
    if (session.judges >= this.limits.sessionMaxJudges) {
      return {
        kind: 'limited',
        scope: 'session',
        retryAfterSeconds: ceilSeconds(session.expiresAt - now),
      };
    }
    const day = utcDay(now);
    const daily = this.store.getDaily(day);
    if (daily.judges >= this.limits.dailyJudges) {
      return {
        kind: 'limited',
        scope: 'daily',
        retryAfterSeconds: secondsUntilNextUtcDay(now),
      };
    }
    if (instance.phase !== 'ready') {
      return { kind: 'not_ready', phase: instance.phase };
    }
    this.store.setSession(sessionId, {
      ...session,
      judges: session.judges + 1,
    });
    this.store.setDaily(day, { ...daily, judges: daily.judges + 1 });
    return {
      kind: 'ok',
      remainingJudges: this.limits.sessionMaxJudges - session.judges - 1,
    };
  }

  /**
   * `/ready` の確認の結果を記録する。`warming` で成功すれば `ready` に移る。それ以外は、状態を変えない。
   *
   * @param succeeded `/ready` が 200 を返したか。
   * @param now 現在時刻 (エポックミリ秒)。
   */
  recordProbe(succeeded: boolean, now: number): void {
    const instance = this.settle(now);
    if (succeeded && instance.phase === 'warming') {
      this.store.setInstance({
        ...instance,
        phase: 'ready',
        lastActivityAt: now,
      });
    }
  }

  /**
   * 判定を Cloud Run に転送した結果を記録する。
   * 成功なら、`ready` にして最後の通信の時刻を更新する。応答できなかった場合は、`ready` から `warming` に戻す。
   * `warming` に戻しても、`/ready` の確認の時刻は変えない (確認の最小の間隔を守る)。
   *
   * @param outcome 転送の結果。`served` は 200 の応答、`unavailable` は起動中、再起動中、通信の失敗。
   * @param now 現在時刻 (エポックミリ秒)。
   */
  recordJudgeOutcome(outcome: 'served' | 'unavailable', now: number): void {
    // 判定の最中に、他の呼び出しが無通信の時間切れで `cold` にしていることがある。時間切れの評価は行わず、保存した状態を読む。
    const instance = this.store.getInstance();
    if (outcome === 'served') {
      // 200 の応答は、インスタンスが動いている証拠なので、どの状態からでも `ready` にする。
      this.store.setInstance({
        ...instance,
        phase: 'ready',
        phaseSince: instance.phase === 'ready' ? instance.phaseSince : now,
        lastActivityAt: now,
      });
      return;
    }
    if (instance.phase === 'ready') {
      this.store.setInstance({
        ...instance,
        phase: 'warming',
        phaseSince: now,
      });
    }
  }

  /** 有効なセッションを返す。期限ちょうどは無効。 */
  private validSession(
    sessionId: string | undefined,
    now: number,
  ): SessionRecord | undefined {
    if (sessionId === undefined) {
      return undefined;
    }
    const session = this.store.getSession(sessionId);
    return session !== undefined && session.expiresAt > now
      ? session
      : undefined;
  }

  /**
   * 時間の経過による遷移を評価し、今のインスタンスの状態を返す。変化があるときだけ書き込む。
   *
   * @param now 現在時刻 (エポックミリ秒)。
   * @returns 評価した後のインスタンスの状態。
   */
  private settle(now: number): InstanceRecord {
    const instance = this.store.getInstance();
    const expired =
      (instance.phase === 'warming' &&
        now - instance.phaseSince >= this.limits.warmingTimeoutMs) ||
      (instance.phase === 'ready' &&
        now - instance.lastActivityAt >= this.limits.idleTimeoutMs);
    if (!expired) {
      return instance;
    }
    const cold: InstanceRecord = {
      ...instance,
      phase: 'cold',
      phaseSince: now,
    };
    this.store.setInstance(cold);
    return cold;
  }
}
