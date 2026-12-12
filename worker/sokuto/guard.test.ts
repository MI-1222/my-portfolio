/**
 * Cloud Run のインスタンスの状態と、回数の上限を持つ `GuardCore` のテスト。
 *
 * 状態 (cold、warming、ready) とイベントの全組み合わせを表にし、1 セルを 1 ケースにする。
 * 時間で起きる遷移は、時刻を引数で渡して境界の直前、ちょうど、直後を検査する。
 * 期待値は、「起動の呼び出しを 1 回にまとめる」「上限に達した日は書き込まずに拒否する」という役割から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIMITS,
  GuardCore,
  type GuardLimits,
  type InstancePhase,
  type InstanceRecord,
} from './guard';
import { MemoryStore } from './memoryStore';

/** テストで使う上限。小さな値にして、境界を作りやすくする。 */
const LIMITS: GuardLimits = {
  dailyWarmups: 2,
  dailyJudges: 3,
  dailySessions: 2,
  sessionLifetimeMs: 15 * 60 * 1000,
  sessionMaxJudges: 2,
  warmingTimeoutMs: 120_000,
  idleTimeoutMs: 14 * 60 * 1000,
  probeIntervalMs: 3000,
};

/** 2026-12-12 12:00:00 UTC。 */
const T0 = Date.UTC(2026, 11, 12, 12, 0, 0);

/** 指定した状態のストアとコアを作る。 */
function setup(
  phase: InstancePhase,
  overrides: Partial<InstanceRecord> = {},
  limits: GuardLimits = LIMITS,
) {
  const store = new MemoryStore();
  store.instance = {
    phase,
    phaseSince: T0 - 1000,
    lastActivityAt: phase === 'ready' ? T0 - 2000 : 0,
    lastProbeAt: T0 - 500,
    ...overrides,
  };
  let counter = 0;
  const core = new GuardCore(store, limits, () => `session-${(counter += 1)}`);
  return { store, core };
}

/** 状態の結果から probeDue を取り出す。セッションが無効で項目が無い場合は、検査を失敗させる。 */
function probeDueOf(result: object): boolean {
  assert.ok('probeDue' in result, 'probeDue を持たない結果です。');
  return (result as { probeDue: boolean }).probeDue;
}

/** 有効なセッションを 1 つ作って ID を返す。 */
function withSession(
  store: MemoryStore,
  judges = 0,
  expiresAt = T0 + 600_000,
): string {
  store.sessions.set('s', { expiresAt, judges });
  store.writes = 0;
  return 's';
}

describe('遷移表', () => {
  describe('warmup (新しいセッション)', () => {
    test('cold: warming に移り、起動の呼び出しを 1 回だけ指示し、起動の回数を数える。', () => {
      const { store, core } = setup('cold');
      const result = core.warmup(undefined, T0);
      assert.deepEqual(result, {
        kind: 'ok',
        sessionId: 'session-1',
        created: true,
        startInstance: true,
        phase: 'warming',
      });
      assert.deepEqual(store.instance, {
        phase: 'warming',
        phaseSince: T0,
        lastActivityAt: 0,
        lastProbeAt: T0,
      });
      assert.equal(store.getDaily('2026-12-12').warmups, 1);
    });

    test('warming: 呼び出しに合流する。状態、起動の回数、プローブの時刻を変えない。', () => {
      const { store, core } = setup('warming');
      const before = store.getInstance();
      const result = core.warmup(undefined, T0);
      assert.equal(result.kind, 'ok');
      assert.equal(result.kind === 'ok' && result.startInstance, false);
      assert.equal(result.kind === 'ok' && result.phase, 'warming');
      assert.deepEqual(store.instance, before);
      assert.equal(store.getDaily('2026-12-12').warmups, 0);
    });

    test('ready: 起動の呼び出しを指示せず、状態を変えない。', () => {
      const { store, core } = setup('ready');
      const before = store.getInstance();
      const result = core.warmup(undefined, T0);
      assert.equal(result.kind === 'ok' && result.startInstance, false);
      assert.equal(result.kind === 'ok' && result.phase, 'ready');
      assert.deepEqual(store.instance, before);
    });

    test('同時に何人押しても、起動の呼び出しの指示は 1 回だけ。', () => {
      const { core } = setup('cold');
      const results = [
        core.warmup(undefined, T0),
        core.warmup(undefined, T0 + 1),
      ];
      const starts = results.filter((r) => r.kind === 'ok' && r.startInstance);
      assert.equal(starts.length, 1);
    });
  });

  describe('probeOk (/ready が 200)', () => {
    test('cold: 無視する (遅れて届いた結果。次の準備の呼び出しで確かめ直す)。', () => {
      const { store, core } = setup('cold');
      const before = store.getInstance();
      core.recordProbe(true, T0);
      assert.deepEqual(store.instance, before);
    });
    test('warming: ready に移り、最後の通信の時刻を今にする。', () => {
      const { store, core } = setup('warming');
      core.recordProbe(true, T0);
      assert.equal(store.instance.phase, 'ready');
      assert.equal(store.instance.lastActivityAt, T0);
    });
    test('ready: 無視する。最後の通信の時刻を延ばさない。', () => {
      const { store, core } = setup('ready');
      const before = store.getInstance();
      core.recordProbe(true, T0);
      assert.deepEqual(store.instance, before);
    });
  });

  describe('probeFail (/ready が失敗)', () => {
    for (const phase of ['cold', 'warming', 'ready'] as const) {
      test(`${phase}: 状態を変えない (warming は時間切れまで待つ)。`, () => {
        const { store, core } = setup(phase);
        const before = store.getInstance();
        core.recordProbe(false, T0);
        assert.deepEqual(store.instance, before);
      });
    }
  });

  describe('judgeServed (判定が 200)', () => {
    test('cold: 200 の応答は動いている証拠なので、ready にして時刻を今にする。', () => {
      const { store, core } = setup('cold');
      core.recordJudgeOutcome('served', T0);
      assert.equal(store.instance.phase, 'ready');
      assert.equal(store.instance.phaseSince, T0);
      assert.equal(store.instance.lastActivityAt, T0);
    });
    test('warming: ready にする。', () => {
      const { store, core } = setup('warming');
      core.recordJudgeOutcome('served', T0);
      assert.equal(store.instance.phase, 'ready');
      assert.equal(store.instance.lastActivityAt, T0);
    });
    test('ready: 最後の通信の時刻を今にする。', () => {
      const { store, core } = setup('ready');
      core.recordJudgeOutcome('served', T0);
      assert.equal(store.instance.phase, 'ready');
      assert.equal(store.instance.lastActivityAt, T0);
    });
  });

  describe('judgeUnavailable (判定が 503 相当)', () => {
    test('cold: 無視する。', () => {
      const { store, core } = setup('cold');
      const before = store.getInstance();
      core.recordJudgeOutcome('unavailable', T0);
      assert.deepEqual(store.instance, before);
    });
    test('warming: 無視する (起動の時刻を延ばさない)。', () => {
      const { store, core } = setup('warming');
      const before = store.getInstance();
      core.recordJudgeOutcome('unavailable', T0);
      assert.deepEqual(store.instance, before);
    });
    test('ready: warming に戻り、確認の時刻は変えない (最小の間隔を守る)。', () => {
      const { store, core } = setup('ready', { lastProbeAt: T0 - 500 });
      core.recordJudgeOutcome('unavailable', T0);
      assert.equal(store.instance.phase, 'warming');
      assert.equal(store.instance.phaseSince, T0);
      assert.equal(store.instance.lastProbeAt, T0 - 500);
    });
  });

  describe('時間の経過', () => {
    test('warming: 120 秒の 1 ミリ秒前は warming のまま。', () => {
      const { store, core } = setup('warming', { phaseSince: T0 });
      core.status(undefined, T0 + 119_999);
      assert.equal(store.instance.phase, 'warming');
    });
    test('warming: 120 秒ちょうどで cold に戻る。', () => {
      const { store, core } = setup('warming', { phaseSince: T0 });
      core.status(undefined, T0 + 120_000);
      assert.equal(store.instance.phase, 'cold');
    });
    test('ready: 最後の通信から 14 分の 1 ミリ秒前は ready のまま。', () => {
      const { store, core } = setup('ready', { lastActivityAt: T0 });
      core.status(undefined, T0 + 14 * 60_000 - 1);
      assert.equal(store.instance.phase, 'ready');
    });
    test('ready: 最後の通信から 14 分ちょうどで cold に戻る。', () => {
      const { store, core } = setup('ready', { lastActivityAt: T0 });
      core.status(undefined, T0 + 14 * 60_000);
      assert.equal(store.instance.phase, 'cold');
    });
    test('時間切れの後に届いた probeOk は、cold のまま無視する。', () => {
      const { store, core } = setup('warming', { phaseSince: T0 });
      core.recordProbe(true, T0 + 120_000);
      assert.equal(store.instance.phase, 'cold');
    });
    test('時間切れの後の warmup は、新しい起動として数える。', () => {
      const { store, core } = setup('warming', { phaseSince: T0 });
      const result = core.warmup(undefined, T0 + 120_000);
      assert.equal(result.kind === 'ok' && result.startInstance, true);
      assert.equal(store.instance.phase, 'warming');
      assert.equal(store.instance.phaseSince, T0 + 120_000);
    });
    test('ready の idle の後の judge は、cold なので not_ready。', () => {
      const { store, core } = setup('ready', { lastActivityAt: T0 });
      const id = withSession(store, 0, T0 + 3_600_000);
      assert.deepEqual(core.admitJudge(id, T0 + 14 * 60_000), {
        kind: 'not_ready',
        phase: 'cold',
      });
    });
  });
});

describe('status', () => {
  test('セッションが無ければ、セッションなしだけを返す (状態を明かさない)。', () => {
    const { core } = setup('ready');
    assert.deepEqual(core.status(undefined, T0), { session: null });
    assert.deepEqual(core.status('unknown', T0), { session: null });
  });

  test('有効なセッションなら、状態、残りの判定の回数、期限を返す。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 1, T0 + 600_000);
    assert.deepEqual(core.status(id, T0), {
      session: { remainingJudges: 1, expiresAt: T0 + 600_000 },
      phase: 'ready',
      dailyJudgesExhausted: false,
      probeDue: false,
    });
  });

  test('期限ちょうどのセッションは、無効。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 0, T0);
    assert.deepEqual(core.status(id, T0), { session: null });
  });

  test('warming で、前回のプローブから 3 秒たっていれば probeDue を真にし、時刻を記録する。', () => {
    const { store, core } = setup('warming', {
      lastProbeAt: T0 - 3000,
      phaseSince: T0 - 3000,
    });
    const id = withSession(store);
    const first = core.status(id, T0);
    assert.equal(probeDueOf(first), true);
    assert.equal(store.instance.lastProbeAt, T0);
    const second = core.status(id, T0 + 1);
    assert.equal(probeDueOf(second), false);
  });

  test('warming で、前回のプローブから 3 秒に 1 ミリ秒足りなければ probeDue は偽。', () => {
    const { store, core } = setup('warming', {
      lastProbeAt: T0 - 2999,
      phaseSince: T0 - 2999,
    });
    const id = withSession(store);
    const result = core.status(id, T0);
    assert.equal(probeDueOf(result), false);
  });

  for (const phase of ['cold', 'ready'] as const) {
    test(`${phase} では probeDue を真にしない (起動中の間だけ確かめる)。`, () => {
      const { store, core } = setup(phase, { lastProbeAt: 0 });
      const id = withSession(store);
      const result = core.status(id, T0);
      assert.equal(probeDueOf(result), false);
    });
  }

  test('1 日の判定の上限に達していれば、dailyJudgesExhausted を真にする。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store);
    store.daily.set('2026-12-12', { warmups: 0, judges: 3, sessions: 0 });
    const result = core.status(id, T0);
    assert.equal(
      'dailyJudgesExhausted' in result && result.dailyJudgesExhausted,
      true,
    );
  });

  test('状態に変化が無ければ、書き込まない。', () => {
    const { store, core } = setup('ready', { lastActivityAt: T0 });
    const id = withSession(store);
    core.status(id, T0 + 1000);
    assert.equal(store.writes, 0);
  });
});

describe('warmup と回数の上限', () => {
  test('新しいセッションを作り、その日のセッション数を数える。期限は 15 分後。', () => {
    const { store, core } = setup('ready');
    const result = core.warmup(undefined, T0);
    assert.equal(result.kind === 'ok' && result.sessionId, 'session-1');
    assert.deepEqual(store.sessions.get('session-1'), {
      expiresAt: T0 + 15 * 60_000,
      judges: 0,
    });
    assert.equal(store.getDaily('2026-12-12').sessions, 1);
  });

  test('有効なセッションを持っていれば、再利用し、セッション数を増やさない。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store);
    const result = core.warmup(id, T0);
    assert.deepEqual(result, {
      kind: 'ok',
      sessionId: id,
      created: false,
      startInstance: false,
      phase: 'ready',
    });
    assert.equal(store.writes, 0);
  });

  test('期限切れのセッションは再利用せず、新しく作る。期限切れの行は消す。', () => {
    const { store, core } = setup('ready');
    store.sessions.set('old', { expiresAt: T0, judges: 0 });
    const result = core.warmup('old', T0);
    assert.equal(result.kind === 'ok' && result.created, true);
    assert.equal(store.sessions.has('old'), false);
  });

  test('1 日のセッション数の上限に達していれば、書き込まずに sessions で拒否する。', () => {
    const { store, core } = setup('cold');
    store.daily.set('2026-12-12', { warmups: 0, judges: 0, sessions: 2 });
    store.writes = 0;
    const result = core.warmup(undefined, T0);
    assert.equal(result.kind, 'limited');
    assert.equal(result.kind === 'limited' && result.scope, 'sessions');
    assert.equal(store.writes, 0);
    assert.equal(store.instance.phase, 'cold');
  });

  test('起動の回数の上限に達していて cold なら、書き込まずに warmups で拒否する (セッションも作らない)。', () => {
    const { store, core } = setup('cold');
    store.daily.set('2026-12-12', { warmups: 2, judges: 0, sessions: 0 });
    store.writes = 0;
    const result = core.warmup(undefined, T0);
    assert.equal(result.kind === 'limited' && result.scope, 'warmups');
    assert.equal(store.writes, 0);
    assert.equal(store.sessions.size, 0);
  });

  test('起動の回数の上限に達していても、warming や ready なら受け付ける (起動を指示しない)。', () => {
    for (const phase of ['warming', 'ready'] as const) {
      const { store, core } = setup(phase);
      store.daily.set('2026-12-12', { warmups: 2, judges: 0, sessions: 0 });
      const result = core.warmup(undefined, T0);
      assert.equal(result.kind, 'ok', phase);
      assert.equal(result.kind === 'ok' && result.startInstance, false, phase);
    }
  });

  test('起動の回数の上限ちょうどまでは起動でき、その次は拒否する。', () => {
    const { store, core } = setup('cold');
    store.daily.set('2026-12-12', { warmups: 1, judges: 0, sessions: 0 });
    assert.equal(core.warmup(undefined, T0).kind, 'ok');
    store.instance = { ...store.instance, phase: 'cold' };
    const next = core.warmup(undefined, T0 + 1);
    assert.equal(next.kind === 'limited' && next.scope, 'warmups');
  });

  test('セッション数の上限ちょうどまでは作れ、その次は sessions で拒否する。', () => {
    const { store, core } = setup('ready');
    store.daily.set('2026-12-12', { warmups: 0, judges: 0, sessions: 1 });
    assert.equal(core.warmup(undefined, T0).kind, 'ok');
    const next = core.warmup(undefined, T0 + 1);
    assert.equal(next.kind === 'limited' && next.scope, 'sessions');
  });

  test('拒否の Retry-After は、日の上限なら次の UTC の日の始まりまでの秒数 (切り上げ)。', () => {
    const { store, core } = setup('cold');
    store.daily.set('2026-12-12', { warmups: 2, judges: 0, sessions: 0 });
    const result = core.warmup(
      undefined,
      Date.UTC(2026, 11, 12, 23, 59, 59, 500),
    );
    assert.equal(result.kind === 'limited' && result.retryAfterSeconds, 1);
    const early = core.warmup(undefined, Date.UTC(2026, 11, 12, 0, 0, 0));
    assert.equal(early.kind === 'limited' && early.retryAfterSeconds, 86_400);
  });
});

describe('UTC の日の切り替え', () => {
  test('日が変われば、上限に達していても新しい日の数え直しになる。', () => {
    const { store, core } = setup('ready', {
      lastActivityAt: Date.UTC(2026, 11, 12, 23, 59, 0),
    });
    store.daily.set('2026-12-12', { warmups: 0, judges: 3, sessions: 2 });
    const id = withSession(store, 0, Date.UTC(2026, 11, 13, 1));
    const lastMoment = Date.UTC(2026, 11, 12, 23, 59, 59, 999);
    assert.equal(core.admitJudge(id, lastMoment).kind, 'limited');
    const nextDay = Date.UTC(2026, 11, 13, 0, 0, 0, 0);
    assert.equal(core.admitJudge(id, nextDay).kind, 'ok');
    assert.equal(store.getDaily('2026-12-13').judges, 1);
    assert.equal(store.getDaily('2026-12-12').judges, 3);
  });
});

describe('admitJudge', () => {
  test('セッションが無い、または未知なら no_session (書き込まない)。', () => {
    const { store, core } = setup('ready');
    assert.deepEqual(core.admitJudge(undefined, T0), { kind: 'no_session' });
    assert.deepEqual(core.admitJudge('unknown', T0), { kind: 'no_session' });
    assert.equal(store.writes, 0);
  });

  test('期限ちょうどのセッションは no_session。1 ミリ秒前なら有効。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 0, T0 + 1000);
    assert.equal(core.admitJudge(id, T0 + 999).kind, 'ok');
    assert.deepEqual(core.admitJudge(id, T0 + 1000), { kind: 'no_session' });
  });

  test('ready なら、セッションと 1 日の判定の回数を 1 つずつ減らす。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 0);
    const result = core.admitJudge(id, T0);
    assert.deepEqual(result, { kind: 'ok', remainingJudges: 1 });
    assert.equal(store.sessions.get(id)?.judges, 1);
    assert.equal(store.getDaily('2026-12-12').judges, 1);
  });

  for (const phase of ['cold', 'warming'] as const) {
    test(`${phase} なら not_ready で、回数を減らさない。`, () => {
      const { store, core } = setup(phase);
      const id = withSession(store, 0);
      assert.deepEqual(core.admitJudge(id, T0), { kind: 'not_ready', phase });
      assert.equal(store.writes, 0);
    });
  }

  test('セッションの上限 (2 回) に達したら、セッションの期限までの秒数つきで session の拒否。書き込まない。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 2, T0 + 90_500);
    const result = core.admitJudge(id, T0);
    assert.deepEqual(result, {
      kind: 'limited',
      scope: 'session',
      retryAfterSeconds: 91,
    });
    assert.equal(store.writes, 0);
  });

  test('セッションの上限ちょうどまでは通り、その次は拒否する。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 0);
    assert.equal(core.admitJudge(id, T0).kind, 'ok');
    assert.equal(core.admitJudge(id, T0).kind, 'ok');
    assert.equal(core.admitJudge(id, T0).kind, 'limited');
  });

  test('1 日の判定の上限 (3 回) に達したら daily の拒否。書き込まない。', () => {
    const { store, core } = setup('ready');
    const id = withSession(store, 0);
    store.daily.set('2026-12-12', { warmups: 0, judges: 3, sessions: 0 });
    store.writes = 0;
    const result = core.admitJudge(id, T0);
    assert.equal(result.kind === 'limited' && result.scope, 'daily');
    assert.equal(store.writes, 0);
  });

  test('1 日の判定の上限は、セッションをまたいで数える。', () => {
    const { store, core } = setup('ready');
    store.sessions.set('a', { expiresAt: T0 + 600_000, judges: 0 });
    store.sessions.set('b', { expiresAt: T0 + 600_000, judges: 0 });
    assert.equal(core.admitJudge('a', T0).kind, 'ok');
    assert.equal(core.admitJudge('a', T0).kind, 'ok');
    assert.equal(core.admitJudge('b', T0).kind, 'ok');
    assert.equal(core.admitJudge('b', T0).kind, 'limited');
  });

  test('1 日の判定の上限に達していれば、cold でも not_ready より先に daily を返す。', () => {
    const { store, core } = setup('cold');
    const id = withSession(store, 0);
    store.daily.set('2026-12-12', { warmups: 0, judges: 3, sessions: 0 });
    const result = core.admitJudge(id, T0);
    assert.equal(result.kind === 'limited' && result.scope, 'daily');
  });
});

describe('確認の間隔と、無通信の時間の境界', () => {
  test('応答できずに warming に戻った直後でも、前回の確認から 3 秒たつまでは確認を促さない。', () => {
    const { core, store } = setup('ready', { lastProbeAt: T0 });
    const id = withSession(store);
    core.recordJudgeOutcome('unavailable', T0 + 1000);
    const early = core.status(id, T0 + 1100);
    assert.ok('probeDue' in early);
    assert.equal(early.probeDue, false);
    const late = core.status(id, T0 + 3000);
    assert.ok('probeDue' in late);
    assert.equal(late.probeDue, true);
  });

  test('受け付けた判定が 14 分の境界をまたいで成功しても、ready に戻す (他の呼び出しが cold にしていても)。', () => {
    const { core, store } = setup('ready', { lastActivityAt: T0 });
    const id = withSession(store, 0, T0 + 20 * 60 * 1000);
    const admitted = T0 + LIMITS.idleTimeoutMs - 1000;
    assert.equal(core.admitJudge(id, admitted).kind, 'ok');
    core.status(id, T0 + LIMITS.idleTimeoutMs + 500);
    assert.equal(store.instance.phase, 'cold');
    core.recordJudgeOutcome('served', T0 + LIMITS.idleTimeoutMs + 2000);
    assert.equal(store.instance.phase, 'ready');
    assert.equal(
      store.instance.lastActivityAt,
      T0 + LIMITS.idleTimeoutMs + 2000,
    );
  });

  test('判定を受け付けただけでは、無通信の時計を延ばさない (Cloud Run に届かない失敗が続いても cold になる)。', () => {
    const { core, store } = setup('ready', { lastActivityAt: T0 });
    const id = withSession(store, 0, T0 + 20 * 60 * 1000);
    const admitted = T0 + LIMITS.idleTimeoutMs - 1000;
    core.admitJudge(id, admitted);
    assert.equal(store.instance.lastActivityAt, T0);
    core.status(id, T0 + LIMITS.idleTimeoutMs);
    assert.equal(store.instance.phase, 'cold');
  });

  test('受け付けた後に応答できなかった判定は、要求どおり warming になる。', () => {
    const { core, store } = setup('ready', { lastActivityAt: T0 });
    const id = withSession(store, 0, T0 + 20 * 60 * 1000);
    const admitted = T0 + LIMITS.idleTimeoutMs - 1000;
    core.admitJudge(id, admitted);
    core.recordJudgeOutcome('unavailable', admitted + 500);
    assert.equal(store.instance.phase, 'warming');
  });
});

describe('有効なセッションを持つ warmup と、待ち時間の通知', () => {
  test('cold で有効なセッションを持つ warmup は、セッションを増やさず、起動の回数だけを数える。', () => {
    const { core, store } = setup('cold');
    const id = withSession(store);
    const result = core.warmup(id, T0);
    assert.deepEqual(result, {
      kind: 'ok',
      sessionId: id,
      created: false,
      startInstance: true,
      phase: 'warming',
    });
    assert.deepEqual(store.getDaily('2026-12-12'), {
      warmups: 1,
      judges: 0,
      sessions: 0,
    });
  });

  test('cold で有効なセッションを持っていても、起動の回数の上限なら拒否する。', () => {
    const { core, store } = setup('cold');
    const id = withSession(store);
    store.daily.set('2026-12-12', { warmups: 2, judges: 0, sessions: 0 });
    const result = core.warmup(id, T0);
    assert.equal(result.kind, 'limited');
    assert.ok(result.kind === 'limited' && result.scope === 'warmups');
  });

  test('待ち時間は、セッションの上限は期限まで、日次の上限は次の UTC の日まで。', () => {
    const { core, store } = setup('ready');
    const id = withSession(store, 2, T0 + 600_000);
    const session = core.admitJudge(id, T0);
    assert.ok(session.kind === 'limited');
    assert.equal(session.retryAfterSeconds, 600);
    const other = setup('ready');
    const otherId = withSession(other.store);
    other.store.daily.set('2026-12-12', { warmups: 0, judges: 3, sessions: 0 });
    const daily = other.core.admitJudge(otherId, T0);
    assert.ok(daily.kind === 'limited');
    assert.equal(daily.retryAfterSeconds, 12 * 3600);
    const sessions = setup('cold');
    sessions.store.daily.set('2026-12-12', {
      warmups: 0,
      judges: 0,
      sessions: 2,
    });
    const created = sessions.core.warmup(undefined, T0);
    assert.ok(created.kind === 'limited');
    assert.equal(created.retryAfterSeconds, 12 * 3600);
  });
});

describe('既定の上限', () => {
  test('既定の値は、設計で決めた暫定の値と一致する。', () => {
    assert.deepEqual(DEFAULT_LIMITS, {
      dailyWarmups: 30,
      dailyJudges: 300,
      dailySessions: 100,
      sessionLifetimeMs: 900_000,
      sessionMaxJudges: 20,
      warmingTimeoutMs: 120_000,
      idleTimeoutMs: 840_000,
      probeIntervalMs: 3000,
    });
  });
});
