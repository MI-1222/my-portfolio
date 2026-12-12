/**
 * `SqliteGuardStore` と `SokutoGuard` の、SQLite を使った動作のテスト。
 *
 * Node の `node:sqlite` を、Durable Object の `sql.exec` の代役にする。
 * 状態の保存と読み出し、SQL の文法、内部の呼び出しの経路を確かめる。時刻は、保存する値を固定して比べる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { GuardCore, DEFAULT_LIMITS } from './guard';
import { createGuardClient } from './guardClient';
import { SokutoGuard, type GuardStateLike } from './guardObject';
import { MemoryStore } from './memoryStore';
import {
  initSchema,
  SqliteGuardStore,
  type SqlStorageLike,
} from './sqliteStore';

/** 実行した SELECT 以外の文の数 (書き込みの回数)。`createSql` の代役ごとに数える。 */
const writeCounts = new WeakMap<SqlStorageLike, number>();

/** `node:sqlite` を、`sql.exec` の形にする代役。 */
function createSql(): SqlStorageLike {
  const db = new DatabaseSync(':memory:');
  const sql: SqlStorageLike = {
    exec(query, ...bindings) {
      if (!/^\s*SELECT/iu.test(query)) {
        writeCounts.set(sql, (writeCounts.get(sql) ?? 0) + 1);
      }
      const rows = db.prepare(query).all(...bindings) as Record<
        string,
        string | number | null
      >[];
      return { toArray: () => rows };
    },
  };
  return sql;
}

describe('SqliteGuardStore', () => {
  test('初期値: 停止中、回数 0、セッションなし。', () => {
    const sql = createSql();
    initSchema(sql);
    const store = new SqliteGuardStore(sql);
    assert.deepEqual(store.getInstance(), {
      phase: 'cold',
      phaseSince: 0,
      lastActivityAt: 0,
      lastProbeAt: 0,
    });
    assert.deepEqual(store.getDaily('2026-12-12'), {
      warmups: 0,
      judges: 0,
      sessions: 0,
    });
    assert.equal(store.getSession('x'), undefined);
  });

  test('テーブルの作成は、何度行っても安全。', () => {
    const sql = createSql();
    initSchema(sql);
    initSchema(sql);
  });

  test('保存した値を、そのまま読み出せる (上書きも)。', () => {
    const sql = createSql();
    initSchema(sql);
    const store = new SqliteGuardStore(sql);
    const record = {
      phase: 'ready',
      phaseSince: 1,
      lastActivityAt: 2,
      lastProbeAt: 3,
    } as const;
    store.setInstance(record);
    assert.deepEqual(store.getInstance(), record);
    store.setInstance({ ...record, phase: 'warming' });
    assert.equal(store.getInstance().phase, 'warming');
    store.setDaily('2026-12-12', { warmups: 1, judges: 2, sessions: 3 });
    store.setDaily('2026-12-12', { warmups: 4, judges: 5, sessions: 6 });
    assert.deepEqual(store.getDaily('2026-12-12'), {
      warmups: 4,
      judges: 5,
      sessions: 6,
    });
    store.setSession('a', { expiresAt: 100, judges: 1 });
    store.setSession('a', { expiresAt: 200, judges: 2 });
    assert.deepEqual(store.getSession('a'), { expiresAt: 200, judges: 2 });
  });

  test('新しい日の行を書くと、前の日の行を消す。', () => {
    const sql = createSql();
    initSchema(sql);
    const store = new SqliteGuardStore(sql);
    store.setDaily('2026-12-11', { warmups: 1, judges: 1, sessions: 1 });
    store.setDaily('2026-12-12', { warmups: 2, judges: 2, sessions: 2 });
    assert.deepEqual(store.getDaily('2026-12-11'), {
      warmups: 0,
      judges: 0,
      sessions: 0,
    });
    assert.equal(store.getDaily('2026-12-12').warmups, 2);
  });

  test('期限が now 以前のセッションだけを消す。', () => {
    const sql = createSql();
    initSchema(sql);
    const store = new SqliteGuardStore(sql);
    store.setSession('past', { expiresAt: 99, judges: 0 });
    store.setSession('now', { expiresAt: 100, judges: 0 });
    store.setSession('future', { expiresAt: 101, judges: 0 });
    store.deleteExpiredSessions(100);
    assert.equal(store.getSession('past'), undefined);
    assert.equal(store.getSession('now'), undefined);
    assert.notEqual(store.getSession('future'), undefined);
  });

  test('壊れた状態の値は、停止中として読む。', () => {
    const sql = createSql();
    initSchema(sql);
    sql.exec("INSERT INTO instance VALUES (1, 'broken', 1, 1, 1)");
    assert.equal(new SqliteGuardStore(sql).getInstance().phase, 'cold');
  });

  test('GuardCore と組み合わせて、準備から判定の受け付けまで通る。', () => {
    const sql = createSql();
    initSchema(sql);
    const core = new GuardCore(
      new SqliteGuardStore(sql),
      DEFAULT_LIMITS,
      () => 'sid',
    );
    const t = Date.UTC(2026, 11, 12, 12);
    const warm = core.warmup(undefined, t);
    assert.deepEqual(warm, {
      kind: 'ok',
      sessionId: 'sid',
      created: true,
      startInstance: true,
      phase: 'warming',
    });
    assert.deepEqual(core.admitJudge('sid', t + 1), {
      kind: 'not_ready',
      phase: 'warming',
    });
    core.recordProbe(true, t + 2);
    assert.deepEqual(core.admitJudge('sid', t + 3), {
      kind: 'ok',
      remainingJudges: DEFAULT_LIMITS.sessionMaxJudges - 1,
    });
  });
});

describe('SokutoGuard (Durable Object)', () => {
  function createGuard(): SokutoGuard {
    const sql = createSql();
    const state: GuardStateLike = {
      storage: { sql },
      blockConcurrencyWhile: (callback) => callback(),
    };
    return new SokutoGuard(state);
  }

  async function post(guard: SokutoGuard, path: string, body: unknown) {
    const response = await guard.fetch(
      new Request(`https://sokuto-guard.internal${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
    return {
      status: response.status,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      body: (await response.json().catch(() => null)) as any,
    };
  }

  test('準備でセッション ID (64 文字の 16 進数) と起動の指示を返し、プローブの成功の後に判定を受け付ける。', async () => {
    const guard = createGuard();
    const warm = await post(guard, '/warmup', {});
    assert.equal(warm.body.kind, 'ok');
    assert.match(warm.body.sessionId, /^[0-9a-f]{64}$/u);
    assert.equal(warm.body.startInstance, true);
    const before = await post(guard, '/admit', {
      sessionId: warm.body.sessionId,
    });
    assert.deepEqual(before.body, { kind: 'not_ready', phase: 'warming' });
    await post(guard, '/probe', { succeeded: true });
    const after = await post(guard, '/admit', {
      sessionId: warm.body.sessionId,
    });
    assert.equal(after.body.kind, 'ok');
    const status = await post(guard, '/status', {
      sessionId: warm.body.sessionId,
    });
    assert.equal(status.body.phase, 'ready');
  });

  test('セッション ID は、呼び出しごとに異なる。', async () => {
    const guard = createGuard();
    const a = await post(guard, '/warmup', {});
    const b = await post(guard, '/warmup', {});
    assert.notEqual(a.body.sessionId, b.body.sessionId);
  });

  test('判定の結果を記録できる。応答できなければ warming に戻る。', async () => {
    const guard = createGuard();
    const warm = await post(guard, '/warmup', {});
    await post(guard, '/probe', { succeeded: true });
    await post(guard, '/outcome', { outcome: 'unavailable' });
    const status = await post(guard, '/status', {
      sessionId: warm.body.sessionId,
    });
    assert.equal(status.body.phase, 'warming');
  });

  test('未知のパスは 404。', async () => {
    const guard = createGuard();
    assert.equal((await post(guard, '/unknown', {})).status, 404);
  });

  test('本文が JSON でなくても落ちず、セッションなしとして扱う。', async () => {
    const guard = createGuard();
    const response = await guard.fetch(
      new Request('https://sokuto-guard.internal/admit', {
        method: 'POST',
        body: 'not json',
      }),
    );
    assert.deepEqual(await response.json(), { kind: 'no_session' });
  });
});

describe('メモリ版と SQLite 版の同値性', () => {
  /** 同じ操作の列を、保存先を変えて実行し、結果の列を返す。 */
  function run(store: MemoryStore | SqliteGuardStore): unknown[] {
    let counter = 0;
    const core = new GuardCore(
      store,
      {
        dailyWarmups: 2,
        dailyJudges: 3,
        dailySessions: 2,
        sessionLifetimeMs: 15 * 60 * 1000,
        sessionMaxJudges: 2,
        warmingTimeoutMs: 120_000,
        idleTimeoutMs: 14 * 60 * 1000,
        probeIntervalMs: 3000,
      },
      () => `sid-${(counter += 1)}`,
    );
    const day1 = Date.UTC(2026, 11, 12, 12, 0, 0);
    const day2 = Date.UTC(2026, 11, 13, 0, 0, 1);
    const results: unknown[] = [];
    const record = (value: unknown) => results.push(value);
    record(core.warmup(undefined, day1));
    record(core.status('sid-1', day1 + 3000));
    core.recordProbe(true, day1 + 3500);
    record(core.admitJudge('sid-1', day1 + 4000));
    record(core.admitJudge('sid-1', day1 + 5000));
    record(core.admitJudge('sid-1', day1 + 6000));
    record(core.warmup(undefined, day1 + 7000));
    record(core.admitJudge('sid-2', day1 + 8000));
    core.recordJudgeOutcome('unavailable', day1 + 9000);
    record(core.status('sid-2', day1 + 9100));
    record(core.warmup(undefined, day1 + 10_000));
    record(core.status('sid-2', day1 + 20 * 60 * 1000));
    record(core.warmup(undefined, day2));
    record(core.warmup('sid-3', day2 + 1000));
    record(core.status('sid-3', day2 + 2000));
    record(core.admitJudge('sid-3', day2 + 3000));
    return results;
  }

  test('同じ操作の列に対して、結果の列が一致する (日をまたぐ場合を含む)。', () => {
    const sql = createSql();
    initSchema(sql);
    assert.deepEqual(run(new SqliteGuardStore(sql)), run(new MemoryStore()));
  });

  test('上限で拒否するとき、SQLite へ何も書かない (セッション、起動、判定のセッション、判定の日次)。', () => {
    const t = Date.UTC(2026, 11, 12, 12);
    const limits = {
      ...DEFAULT_LIMITS,
      dailySessions: 1,
      dailyWarmups: 1,
      dailyJudges: 1,
      sessionMaxJudges: 1,
    };
    const sql = createSql();
    initSchema(sql);
    const core = new GuardCore(new SqliteGuardStore(sql), limits, () =>
      'a'.repeat(64),
    );
    const writes = () => writeCounts.get(sql) ?? 0;
    core.warmup(undefined, t);
    core.recordProbe(true, t + 1);
    core.admitJudge('a'.repeat(64), t + 2);
    const before = writes();
    const rejected = [
      core.warmup(undefined, t + 3),
      core.admitJudge('a'.repeat(64), t + 4),
    ];
    assert.deepEqual(
      rejected.map((result) => result.kind),
      ['limited', 'limited'],
    );
    assert.equal(writes(), before);
  });
});

describe('createGuardClient (Durable Object を通る経路)', () => {
  function createClient() {
    const sql = createSql();
    const guard = new SokutoGuard({
      storage: { sql },
      blockConcurrencyWhile: (callback) => callback(),
    });
    const requests: { path: string; body: unknown }[] = [];
    const namespace = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (request: Request) => {
          requests.push({
            path: new URL(request.url).pathname,
            body: await request.clone().json(),
          });
          return guard.fetch(request);
        },
      }),
    };
    return { client: createGuardClient(namespace), requests };
  }

  test('各操作が、決まったパスと項目名で呼ばれ、結果を受け取れる。', async () => {
    const { client, requests } = createClient();
    const warm = await client.warmup(undefined);
    assert.ok(warm.kind === 'ok');
    await client.recordProbe(true);
    const admit = await client.admitJudge(warm.sessionId);
    assert.equal(admit.kind, 'ok');
    const status = await client.status(warm.sessionId);
    assert.ok(status.session !== null && status.phase === 'ready');
    await client.recordJudgeOutcome('served');
    await client.recordJudgeOutcome('unavailable');
    assert.deepEqual(
      requests.map((request) => request.path),
      ['/warmup', '/probe', '/admit', '/status', '/outcome', '/outcome'],
    );
    assert.deepEqual(requests[1].body, { succeeded: true });
    assert.deepEqual(requests[2].body, { sessionId: warm.sessionId });
    assert.deepEqual(requests[4].body, { outcome: 'served' });
    assert.deepEqual(requests[5].body, { outcome: 'unavailable' });
    const after = await client.status(warm.sessionId);
    assert.ok(after.session !== null && after.phase === 'warming');
  });

  test('プローブの失敗は、warming を ready にしない。served は ready のまま。', async () => {
    const { client } = createClient();
    const warm = await client.warmup(undefined);
    assert.ok(warm.kind === 'ok');
    await client.recordProbe(false);
    assert.equal((await client.admitJudge(warm.sessionId)).kind, 'not_ready');
    await client.recordProbe(true);
    await client.recordJudgeOutcome('served');
    assert.equal((await client.admitJudge(warm.sessionId)).kind, 'ok');
  });

  test('本文が null の内部の呼び出しでも、落ちない。', async () => {
    const sql = createSql();
    const guard = new SokutoGuard({
      storage: { sql },
      blockConcurrencyWhile: (callback) => callback(),
    });
    const response = await guard.fetch(
      new Request('https://sokuto-guard.internal/admit', {
        method: 'POST',
        body: 'null',
      }),
    );
    assert.deepEqual(await response.json(), { kind: 'no_session' });
  });
});
