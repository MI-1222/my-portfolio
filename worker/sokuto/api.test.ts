/**
 * ライブ推論の API (`/api/sokuto/*`) のテスト。
 *
 * Turnstile、Cloud Run、ID トークンは偽物に差し替える。回数の上限と状態は、本物の `GuardCore` (メモリのストア) を使う。
 * 期待値は、API の役割 (入口の検査の順序、回数の上限による 429、起動中の 503、停止スイッチ、送信する項目の制限、
 * ログに入力・トークン・鍵・IP を出さない) から手で書く。
 */
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { handleSokutoApi, type SokutoEnv } from './api';
import { DEFAULT_LIMITS, GuardCore, type GuardLimits } from './guard';
import { createDirectGuardClient } from './guardClient';
import { MemoryStore } from './memoryStore';

const ORIGIN = 'https://mi-1222.com';
const CLOUD_RUN = 'https://sokuto-test.a.run.app';
const T0 = Date.UTC(2026, 11, 12, 12, 0, 0);
const SITE_KEY = 'site-key-public';

/** 有効な判定の本文。 */
const VALID_JUDGE = {
  state: 'ログインできません。',
  questions: {
    severity: {
      type: 'choice',
      instructions: '重大度を選んでください。',
      criteria: { high: '重大', low: '軽微' },
    },
  },
};

interface HarnessOptions {
  env?: Partial<SokutoEnv>;
  limits?: GuardLimits;
  upstream?: (request: {
    url: string;
    init: RequestInit;
  }) => Response | Promise<Response>;
  siteverify?: () => Response | Promise<Response>;
}

/** 偽物をそろえた試験の環境。 */
function makeHarness(options: HarnessOptions = {}) {
  const clock = { now: T0 };
  const store = new MemoryStore();
  let counter = 0;
  const core = new GuardCore(store, options.limits ?? DEFAULT_LIMITS, () =>
    (counter += 1).toString(16).padStart(64, '0'),
  );
  const guard = createDirectGuardClient(core, () => clock.now);
  const calls = {
    ready: [] as RequestInit[],
    judge: [] as { url: string; init: RequestInit }[],
    siteverify: [] as RequestInit[],
  };
  const pending: Promise<unknown>[] = [];
  const fetchFake = async (
    url: string | URL,
    init: RequestInit = {},
  ): Promise<Response> => {
    const target = String(url);
    if (target.startsWith('https://challenges.cloudflare.com/')) {
      calls.siteverify.push(init);
      return (
        options.siteverify?.() ??
        Response.json({
          success: true,
          hostname: 'mi-1222.com',
          action: 'sokuto-warmup',
        })
      );
    }
    if (target === `${CLOUD_RUN}/ready`) {
      calls.ready.push(init);
      return (options.upstream?.({ url: target, init }) ??
        new Response('ok')) as Response;
    }
    calls.judge.push({ url: target, init });
    return (
      options.upstream?.({ url: target, init }) ??
      Response.json({ model: 'sokuto', answers: {} })
    );
  };
  const env: SokutoEnv = {
    SOKUTO_LIVE_ENABLED: 'true',
    SOKUTO_CLOUD_RUN_URL: CLOUD_RUN,
    SOKUTO_SERVICE_ACCOUNT_KEY: '{}',
    TURNSTILE_SECRET_KEY: '0x4AAAAAAAreal-secret',
    TURNSTILE_SITE_KEY: SITE_KEY,
    ...options.env,
  };
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
  };

  async function call(
    path: string,
    init: {
      method?: string;
      origin?: string | null;
      cookie?: string;
      body?: unknown;
      rawBody?: string;
      headers?: Record<string, string>;
      protocol?: string;
    } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { ...init.headers };
    if (init.origin !== null) {
      headers.Origin = init.origin ?? ORIGIN;
    }
    if (init.cookie !== undefined) {
      headers.Cookie = init.cookie;
    }
    const method = init.method ?? 'POST';
    const body =
      init.rawBody ??
      (init.body === undefined ? undefined : JSON.stringify(init.body));
    const request = new Request(
      `${init.protocol ?? 'https:'}//${init.protocol === 'http:' ? 'localhost:8787' : 'mi-1222.com'}${path}`,
      {
        method,
        headers,
        body: method === 'GET' ? undefined : body,
      },
    );
    const response = await handleSokutoApi(request, env, ctx, {
      guard,
      fetch: fetchFake,
      getIdToken: async () => 'ID-TOKEN',
    });
    assert.ok(response, `${path} が処理されなかった。`);
    await Promise.all(pending.splice(0));
    return response;
  }

  /** 準備を通し、セッションの Cookie の値を返す。 */
  async function warm(): Promise<string> {
    const response = await call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 200);
    const setCookie = response.headers.get('Set-Cookie');
    assert.ok(setCookie);
    return setCookie.split(';')[0];
  }

  return { clock, store, core, calls, call, warm, env };
}

/** 本文の JSON を読む。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function json(response: Response): Promise<any> {
  return response.json();
}

/** エラーの識別子を読む。 */
async function codeOf(response: Response): Promise<string> {
  return (await json(response)).error.code;
}

describe('パスとメソッド', () => {
  test('API のパスでなければ null を返す (静的アセットに任せる)。', async () => {
    const h = makeHarness();
    const result = await handleSokutoApi(
      new Request(`${ORIGIN}/playground/sokuto/`),
      h.env,
      { waitUntil() {} },
      {},
    );
    assert.equal(result, null);
  });

  test('未知のパスは 404、許可しないメソッドは 405 と Allow。', async () => {
    const h = makeHarness();
    const notFound = await h.call('/api/sokuto/metrics', { method: 'GET' });
    assert.equal(notFound.status, 404);
    const wrongMethod = await h.call('/api/sokuto/judge', { method: 'GET' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('Allow'), 'POST');
  });
});

describe('Origin の検査', () => {
  const cases: [string, string, string | null][] = [
    ['POST', '/api/sokuto/warmup', 'https://evil.example'],
    ['POST', '/api/sokuto/judge', 'https://evil.example'],
    ['POST', '/api/sokuto/judge', null],
    ['GET', '/api/sokuto/status', 'https://evil.example'],
  ];
  for (const [method, path, origin] of cases) {
    test(`${method} ${path} (Origin: ${origin}) は 403。Cloud Run も Turnstile も呼ばない。`, async () => {
      const h = makeHarness();
      const response = await h.call(path, {
        method,
        origin,
        body: VALID_JUDGE,
      });
      assert.equal(response.status, 403);
      assert.equal(await codeOf(response), 'forbidden_origin');
      assert.equal(
        h.calls.siteverify.length + h.calls.ready.length + h.calls.judge.length,
        0,
      );
    });
  }
});

describe('停止スイッチと設定', () => {
  const disabled: (string | undefined)[] = [undefined, '', 'false', '0', 'no'];
  for (const value of disabled) {
    for (const [method, path] of [
      ['GET', '/api/sokuto/status'],
      ['POST', '/api/sokuto/warmup'],
      ['POST', '/api/sokuto/judge'],
    ] as const) {
      test(`SOKUTO_LIVE_ENABLED=${JSON.stringify(value)} なら、${method} ${path} は 503 の disabled。`, async () => {
        const h = makeHarness({ env: { SOKUTO_LIVE_ENABLED: value } });
        const response = await h.call(path, { method, body: VALID_JUDGE });
        assert.equal(response.status, 503);
        assert.equal(await codeOf(response), 'disabled');
        assert.equal(
          h.calls.siteverify.length +
            h.calls.ready.length +
            h.calls.judge.length,
          0,
        );
      });
    }
  }

  const missing: (keyof SokutoEnv)[] = [
    'SOKUTO_CLOUD_RUN_URL',
    'SOKUTO_SERVICE_ACCOUNT_KEY',
    'TURNSTILE_SECRET_KEY',
    'TURNSTILE_SITE_KEY',
  ];
  for (const key of missing) {
    test(`${key} が未設定なら、503 の not_configured。`, async () => {
      const h = makeHarness({ env: { [key]: undefined } });
      const response = await h.call('/api/sokuto/status', { method: 'GET' });
      assert.equal(response.status, 503);
      assert.equal(await codeOf(response), 'not_configured');
    });
  }

  test('Cloud Run の URL が使えない形 (http の外部ホスト) なら、not_configured。', async () => {
    const h = makeHarness({
      env: { SOKUTO_CLOUD_RUN_URL: 'http://example.com' },
    });
    assert.equal(
      await codeOf(await h.call('/api/sokuto/status', { method: 'GET' })),
      'not_configured',
    );
  });

  test('エラーの応答は、キャッシュさせない。', async () => {
    const h = makeHarness({ env: { SOKUTO_LIVE_ENABLED: 'false' } });
    const response = await h.call('/api/sokuto/status', { method: 'GET' });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  });
});

describe('status', () => {
  test('セッションが無ければ、サイトキーと session: null を返す。保存先を呼ばない。', async () => {
    const h = makeHarness();
    const response = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await json(response), {
      turnstileSiteKey: SITE_KEY,
      session: null,
    });
    assert.equal(h.store.writes, 0);
  });

  test('有効なセッションなら、状態と残りの回数を返す。', async () => {
    const h = makeHarness({
      upstream: () => new Response('x', { status: 503 }),
    });
    const cookie = await h.warm();
    const response = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
      cookie,
    });
    const body = await json(response);
    assert.equal(body.turnstileSiteKey, SITE_KEY);
    assert.equal(body.instance.phase, 'warming');
    assert.equal(body.session.remainingJudges, DEFAULT_LIMITS.sessionMaxJudges);
    assert.equal(body.session.expiresAt, T0 + DEFAULT_LIMITS.sessionLifetimeMs);
    assert.equal(body.dailyJudgesExhausted, false);
  });

  test('未知のセッションの Cookie は、session: null にし、Cookie を消す。', async () => {
    const h = makeHarness();
    const cookie = `__Host-sokuto_session=${'f'.repeat(64)}`;
    const response = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
      cookie,
    });
    assert.equal((await json(response)).session, null);
    assert.match(
      response.headers.get('Set-Cookie') ?? '',
      /^__Host-sokuto_session=; Max-Age=0/u,
    );
  });

  test('起動中は、間隔が空いていれば /ready を 1 回確かめ、200 なら ready にする。', async () => {
    let readyStatus = 503;
    const h = makeHarness({
      upstream: () => new Response('x', { status: readyStatus }),
    });
    const cookie = await h.warm();
    assert.equal(h.calls.ready.length, 1);
    readyStatus = 200;
    h.clock.now += 3000;
    const response = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
      cookie,
    });
    assert.equal(h.calls.ready.length, 2);
    assert.equal((await json(response)).instance.phase, 'ready');
  });

  test('起動中でも、前回の確認から 3 秒たっていなければ /ready を呼ばない。', async () => {
    const h = makeHarness({
      upstream: () => new Response('starting', { status: 503 }),
    });
    const cookie = await h.warm();
    h.clock.now += 2999;
    const response = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
      cookie,
    });
    assert.equal(h.calls.ready.length, 1);
    assert.equal((await json(response)).instance.phase, 'warming');
  });

  test('/ready が 503 のままなら warming のまま。120 秒で cold に戻る。', async () => {
    const h = makeHarness({
      upstream: () => new Response('starting', { status: 503 }),
    });
    const cookie = await h.warm();
    h.clock.now += 3000;
    assert.equal(
      (
        await json(
          await h.call('/api/sokuto/status', {
            method: 'GET',
            origin: null,
            cookie,
          }),
        )
      ).instance.phase,
      'warming',
    );
    h.clock.now = T0 + 120_000;
    assert.equal(
      (
        await json(
          await h.call('/api/sokuto/status', {
            method: 'GET',
            origin: null,
            cookie,
          }),
        )
      ).instance.phase,
      'cold',
    );
  });

  test('ready や cold のときは、/ready を呼ばない (無通信の停止が延び続けるのを避ける)。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    const before = h.calls.ready.length;
    h.clock.now += 10_000;
    await h.call('/api/sokuto/status', { method: 'GET', origin: null, cookie });
    assert.equal(h.calls.ready.length, before);
  });
});

describe('warmup', () => {
  test('本文が JSON でない、またはトークンが無ければ 400。Turnstile を呼ばない。', async () => {
    const h = makeHarness();
    for (const init of [
      { rawBody: 'x' },
      { body: {} },
      { body: { turnstileToken: 1 } },
      { body: [] },
      { rawBody: '' },
    ]) {
      const response = await h.call('/api/sokuto/warmup', init);
      assert.equal(response.status, 400);
      assert.equal(await codeOf(response), 'invalid_body');
    }
    assert.equal(h.calls.siteverify.length, 0);
  });

  test('大きすぎる本文は 413。', async () => {
    const h = makeHarness();
    const response = await h.call('/api/sokuto/warmup', {
      rawBody: JSON.stringify({ turnstileToken: 'a'.repeat(5000) }),
    });
    assert.equal(response.status, 413);
  });

  test('Turnstile が拒否すれば 403 の turnstile_failed。セッションも起動もしない。', async () => {
    const h = makeHarness({
      siteverify: () => Response.json({ success: false }),
    });
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 403);
    assert.equal(await codeOf(response), 'turnstile_failed');
    assert.equal(h.store.writes, 0);
    assert.equal(h.calls.ready.length, 0);
  });

  test('hostname が違えば、Turnstile の検証を通さない。', async () => {
    const h = makeHarness({
      siteverify: () =>
        Response.json({
          success: true,
          hostname: 'evil.example',
          action: 'sokuto-warmup',
        }),
    });
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 403);
  });

  test('Turnstile を確かめられなければ 503 の turnstile_unavailable と Retry-After。', async () => {
    const h = makeHarness({
      siteverify: () => new Response('x', { status: 500 }),
    });
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 503);
    assert.equal(await codeOf(response), 'turnstile_unavailable');
    assert.equal(response.headers.get('Retry-After'), '5');
  });

  test('成功: セッションの Cookie を設定し、状態を返し、起動の /ready を 1 回呼ぶ。', async () => {
    const h = makeHarness({
      upstream: () => new Response('starting', { status: 503 }),
    });
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await json(response), { instance: { phase: 'warming' } });
    assert.equal(
      response.headers.get('Set-Cookie'),
      `__Host-sokuto_session=${'1'.padStart(64, '0')}; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Strict`,
    );
    assert.equal(h.calls.ready.length, 1);
    assert.equal(
      new Headers(h.calls.ready[0].headers).get('Authorization'),
      'Bearer ID-TOKEN',
    );
    assert.equal(h.calls.ready[0].method ?? 'GET', 'GET');
  });

  test('起動の /ready が 200 なら、そのまま ready になる。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    const status = await h.call('/api/sokuto/status', {
      method: 'GET',
      origin: null,
      cookie,
    });
    assert.equal((await json(status)).instance.phase, 'ready');
  });

  test('同時に何人押しても、/ready の呼び出しは 1 回にまとめる。', async () => {
    const h = makeHarness({
      upstream: () => new Response('starting', { status: 503 }),
    });
    await Promise.all(
      [1, 2, 3].map(() =>
        h.call('/api/sokuto/warmup', { body: { turnstileToken: 'tok' } }),
      ),
    );
    assert.equal(h.calls.ready.length, 1);
  });

  test('有効なセッションを持っていれば、Cookie を再設定しない。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    const again = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
      cookie,
    });
    assert.equal(again.status, 200);
    assert.equal(again.headers.get('Set-Cookie'), null);
  });

  test('1 日の上限に達していれば 429 の daily_limit と、日の終わりまでの Retry-After。', async () => {
    const h = makeHarness({ limits: { ...DEFAULT_LIMITS, dailySessions: 1 } });
    await h.warm();
    h.clock.now = Date.UTC(2026, 11, 12, 23, 59, 0);
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
    });
    assert.equal(response.status, 429);
    assert.equal(await codeOf(response), 'daily_limit');
    assert.equal(response.headers.get('Retry-After'), '60');
  });

  test('http (手元の開発) では、Secure なしで接頭辞なしの名前の Cookie にする。', async () => {
    const h = makeHarness({
      env: { TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA' },
    });
    const response = await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: 'tok' },
      protocol: 'http:',
      origin: 'http://localhost:8787',
    });
    assert.match(
      response.headers.get('Set-Cookie') ?? '',
      /^sokuto_session=0+1; Max-Age=900; Path=\/; HttpOnly; SameSite=Strict$/u,
    );
  });
});

describe('judge: 入口の検査', () => {
  test('セッションが無ければ 401 の no_session。本文も読まない。', async () => {
    const h = makeHarness();
    const response = await h.call('/api/sokuto/judge', { body: VALID_JUDGE });
    assert.equal(response.status, 401);
    assert.equal(await codeOf(response), 'no_session');
    assert.equal(h.calls.judge.length, 0);
  });

  test('未知のセッションは 401 で、Cookie を消す。', async () => {
    const h = makeHarness();
    const response = await h.call('/api/sokuto/judge', {
      body: VALID_JUDGE,
      cookie: `__Host-sokuto_session=${'e'.repeat(64)}`,
    });
    assert.equal(response.status, 401);
    assert.match(response.headers.get('Set-Cookie') ?? '', /Max-Age=0/u);
  });

  test('本文が 16 KiB を超えれば 413 の input_too_large。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      rawBody: JSON.stringify({ ...VALID_JUDGE, padding: 'a'.repeat(17_000) }),
    });
    assert.equal(response.status, 413);
    assert.equal(await codeOf(response), 'input_too_large');
  });

  test('入力の上限 (State 1,001 文字) を超えれば 413。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      body: { ...VALID_JUDGE, state: 'あ'.repeat(1001) },
    });
    assert.equal(response.status, 413);
    assert.equal(h.calls.judge.length, 0);
  });

  test('JSON でない、または形の誤りは 400 の invalid_body。回数を減らさない。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    const writes = h.store.writes;
    for (const init of [
      { rawBody: '{' },
      { body: { state: 1 } },
      { body: [] },
    ]) {
      const response = await h.call('/api/sokuto/judge', { cookie, ...init });
      assert.equal(response.status, 400);
      assert.equal(await codeOf(response), 'invalid_body');
    }
    assert.equal(h.store.writes, writes);
  });
});

describe('judge: 回数と状態', () => {
  async function ready() {
    const h = makeHarness();
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    return { h, cookie };
  }

  test('成功: Cloud Run の応答をそのまま返し、回数を減らし、最後の通信の時刻を更新する。', async () => {
    const { h, cookie } = await ready();
    h.clock.now += 5000;
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await json(response), { model: 'sokuto', answers: {} });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(h.store.instance.lastActivityAt, T0 + 5000);
    const status = await json(
      await h.call('/api/sokuto/status', {
        method: 'GET',
        origin: null,
        cookie,
      }),
    );
    assert.equal(
      status.session.remainingJudges,
      DEFAULT_LIMITS.sessionMaxJudges - 1,
    );
  });

  test('Cloud Run へは、/v1/systemone に ID トークン付きで、許可した項目だけを送る。', async () => {
    const { h, cookie } = await ready();
    await h.call('/api/sokuto/judge', {
      cookie,
      body: {
        ...VALID_JUDGE,
        gating: { energy_threshold: 99 },
        include_logits: true,
        auto_hierarchical: true,
        state_hash: 'h',
        model: 'm',
        tier: 'tier2',
      },
    });
    assert.equal(h.calls.judge.length, 1);
    const sent = h.calls.judge[0];
    assert.equal(sent.url, `${CLOUD_RUN}/v1/systemone`);
    assert.equal(sent.init.method, 'POST');
    const headers = new Headers(sent.init.headers);
    assert.equal(headers.get('Authorization'), 'Bearer ID-TOKEN');
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(String(sent.init.body)), {
      state: VALID_JUDGE.state,
      questions: VALID_JUDGE.questions,
      gating: { energy_threshold: 2.5 },
    });
  });

  test('gatingMode: default なら gating を送らない。', async () => {
    const { h, cookie } = await ready();
    await h.call('/api/sokuto/judge', {
      cookie,
      body: { ...VALID_JUDGE, gatingMode: 'default' },
    });
    assert.equal(
      'gating' in JSON.parse(String(h.calls.judge[0].init.body)),
      false,
    );
  });

  test('準備ができていなければ 503 (cold は instance_cold、warming は instance_warming) と Retry-After。回数を減らさない。', async () => {
    const h = makeHarness({
      upstream: () => new Response('starting', { status: 503 }),
    });
    const cookie = await h.warm();
    const warming = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.equal(warming.status, 503);
    assert.equal(await codeOf(warming), 'instance_warming');
    assert.equal(warming.headers.get('Retry-After'), '5');
    h.store.instance = { ...h.store.instance, phase: 'cold' };
    const cold = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.equal(await codeOf(cold), 'instance_cold');
    assert.equal(h.calls.judge.length, 0);
    assert.equal(
      h.store.sessions.get(Object.keys(Object.fromEntries(h.store.sessions))[0])
        ?.judges,
      0,
    );
  });

  test('セッションの上限に達すれば 429 の session_limit。Cloud Run を呼ばない。', async () => {
    const { h, cookie } = await ready();
    for (let i = 0; i < DEFAULT_LIMITS.sessionMaxJudges; i += 1) {
      assert.equal(
        (await h.call('/api/sokuto/judge', { cookie, body: VALID_JUDGE }))
          .status,
        200,
      );
    }
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.equal(response.status, 429);
    assert.equal(await codeOf(response), 'session_limit');
    assert.equal(response.headers.get('Retry-After'), '900');
    assert.equal(h.calls.judge.length, DEFAULT_LIMITS.sessionMaxJudges);
  });

  test('1 日の判定の上限に達すれば 429 の daily_limit。', async () => {
    const { h, cookie } = await ready();
    h.store.daily.set('2026-12-12', {
      warmups: 0,
      judges: DEFAULT_LIMITS.dailyJudges,
      sessions: 1,
    });
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.equal(response.status, 429);
    assert.equal(await codeOf(response), 'daily_limit');
  });
});

describe('judge: Cloud Run の応答とエラーの対応', () => {
  const cases: {
    name: string;
    respond: () => Response | Promise<Response>;
    status: number;
    code: string;
    phaseAfter: string;
  }[] = [
    {
      name: '503',
      respond: () => new Response('x', { status: 503 }),
      status: 503,
      code: 'upstream_unavailable',
      phaseAfter: 'warming',
    },
    {
      name: '429 (インスタンスの不足)',
      respond: () => new Response('x', { status: 429 }),
      status: 503,
      code: 'upstream_unavailable',
      phaseAfter: 'warming',
    },
    {
      name: '500',
      respond: () => new Response('x', { status: 500 }),
      status: 503,
      code: 'upstream_unavailable',
      phaseAfter: 'warming',
    },
    {
      name: '通信の失敗',
      respond: () => Promise.reject(new TypeError('network')),
      status: 503,
      code: 'upstream_unavailable',
      phaseAfter: 'warming',
    },
    {
      name: '400',
      respond: () => new Response('x', { status: 400 }),
      status: 422,
      code: 'rejected_input',
      phaseAfter: 'ready',
    },
    {
      name: '401',
      respond: () => new Response('x', { status: 401 }),
      status: 502,
      code: 'upstream_auth',
      phaseAfter: 'ready',
    },
  ];
  for (const { name, respond, status, code, phaseAfter } of cases) {
    test(`Cloud Run の ${name} は、API の ${status} (${code})。状態は ${phaseAfter}。`, async () => {
      const h = makeHarness({ upstream: respond });
      const cookie = await h.warm();
      h.store.instance = {
        ...h.store.instance,
        phase: 'ready',
        lastActivityAt: T0,
      };
      const response = await h.call('/api/sokuto/judge', {
        cookie,
        body: VALID_JUDGE,
      });
      assert.equal(response.status, status);
      assert.equal(await codeOf(response), code);
      assert.equal(h.store.instance.phase, phaseAfter);
      assert.equal(
        response.headers.get('Retry-After'),
        status === 503 ? '5' : null,
      );
    });
  }

  test('Cloud Run の 429 を、API の 429 (回数の上限) と取り違えない。', async () => {
    const h = makeHarness({
      upstream: () => new Response('x', { status: 429 }),
    });
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    const response = await h.call('/api/sokuto/judge', {
      cookie,
      body: VALID_JUDGE,
    });
    assert.notEqual(response.status, 429);
  });

  test('ID トークンを取得できなければ 502 の upstream_auth。', async () => {
    const h = makeHarness();
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    const request = new Request(`${ORIGIN}/api/sokuto/judge`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: cookie },
      body: JSON.stringify(VALID_JUDGE),
    });
    const response = await handleSokutoApi(
      request,
      h.env,
      { waitUntil() {} },
      {
        guard: createDirectGuardClient(h.core, () => h.clock.now),
        fetch: async () => new Response('x'),
        getIdToken: async () => {
          throw new Error('token');
        },
      },
    );
    assert.equal(response?.status, 502);
  });
});

describe('ログ', () => {
  const secrets = {
    state: 'SECRET-STATE-TEXT',
    turnstile: 'SECRET-TURNSTILE-TOKEN',
    key: 'SECRET-PRIVATE-KEY',
    idToken: 'SECRET-ID-TOKEN',
    ip: '203.0.113.77',
  };
  let output: string[] = [];
  beforeEach(() => {
    output = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      mock.method(
        console,
        method,
        (...args: unknown[]) => void output.push(args.map(String).join(' ')),
      );
    }
  });
  afterEach(() => mock.restoreAll());

  test('失敗の経路でも、入力の本文、トークン、鍵、IP をログに出さない。', async () => {
    const h = makeHarness({
      env: {
        SOKUTO_SERVICE_ACCOUNT_KEY: secrets.key,
        TURNSTILE_SECRET_KEY: secrets.key,
      },
      upstream: () => new Response(secrets.state, { status: 500 }),
      siteverify: () => new Response(secrets.turnstile, { status: 500 }),
    });
    const headers = {
      'CF-Connecting-IP': secrets.ip,
      'X-Forwarded-For': secrets.ip,
    };
    await h.call('/api/sokuto/warmup', {
      body: { turnstileToken: secrets.turnstile },
      headers,
    });
    const good = makeHarness({
      env: { SOKUTO_SERVICE_ACCOUNT_KEY: secrets.key },
      upstream: () => new Response(secrets.state, { status: 500 }),
    });
    const cookie = await good.warm();
    good.store.instance = {
      ...good.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    await good.call('/api/sokuto/judge', {
      cookie,
      headers,
      body: { ...VALID_JUDGE, state: secrets.state },
    });
    await good.call('/api/sokuto/judge', {
      cookie,
      headers,
      rawBody: `{"state":"${secrets.state}`,
    });
    await good.call('/api/sokuto/judge', {
      cookie,
      headers,
      body: { ...VALID_JUDGE, state: secrets.state.repeat(200) },
    });
    const text = output.join('\n');
    for (const secret of Object.values(secrets)) {
      assert.ok(!text.includes(secret), `ログに ${secret} が含まれている。`);
    }
  });

  test('Cloud Run が応答しないときは、事象の識別子と状態だけを 1 行で記録する。', async () => {
    const h = makeHarness({
      upstream: () => new Response('x', { status: 503 }),
    });
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    output.length = 0;
    await h.call('/api/sokuto/judge', { cookie, body: VALID_JUDGE });
    assert.equal(output.length, 1);
    assert.deepEqual(JSON.parse(output[0]), {
      event: 'sokuto_upstream_unavailable',
      upstreamStatus: 503,
    });
  });
});

describe('ログ (例外の文の取り扱い)', () => {
  let output: string[] = [];
  beforeEach(() => {
    output = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      mock.method(
        console,
        method,
        (...args: unknown[]) => void output.push(args.map(String).join(' ')),
      );
    }
  });
  afterEach(() => mock.restoreAll());

  /** 準備完了のセッションで、判定を送る。 */
  async function judgeWith(
    deps: Parameters<typeof handleSokutoApi>[3],
    h: ReturnType<typeof makeHarness>,
  ): Promise<Response | undefined> {
    const cookie = await h.warm();
    h.store.instance = {
      ...h.store.instance,
      phase: 'ready',
      lastActivityAt: T0,
    };
    return handleSokutoApi(
      new Request(`${ORIGIN}/api/sokuto/judge`, {
        method: 'POST',
        headers: { Origin: ORIGIN, Cookie: cookie },
        body: JSON.stringify(VALID_JUDGE),
      }),
      h.env,
      { waitUntil() {} },
      deps,
    );
  }

  test('ID トークンの取得の失敗の例外の文は、ログにも応答にも出さず、クラス名だけを記録する。', async () => {
    const h = makeHarness();
    const response = await judgeWith(
      {
        guard: createDirectGuardClient(h.core, () => h.clock.now),
        fetch: async () => new Response('x'),
        getIdToken: async () => {
          throw new Error('SECRET-ID-TOKEN');
        },
      },
      h,
    );
    assert.equal(response?.status, 502);
    assert.ok(!(await response?.text())?.includes('SECRET-ID-TOKEN'));
    const text = output.join('\n');
    assert.ok(!text.includes('SECRET-ID-TOKEN'));
    assert.deepEqual(JSON.parse(output.at(-1) ?? 'null'), {
      event: 'sokuto_token_error',
      errorName: 'Error',
    });
  });

  test('内部のエラーは 500 の internal_error で、例外の文を出さず、クラス名だけを記録する。', async () => {
    const h = makeHarness();
    const direct = createDirectGuardClient(h.core, () => h.clock.now);
    const response = await judgeWith(
      {
        guard: {
          ...direct,
          admitJudge: async () => {
            throw new Error('SECRET-STATE-TEXT');
          },
        },
        fetch: async () => new Response('x'),
        getIdToken: async () => 'ID-TOKEN',
      },
      h,
    );
    assert.equal(response?.status, 500);
    assert.equal(await codeOf(response as Response), 'internal_error');
    assert.equal(response?.headers.get('Retry-After'), '5');
    assert.ok(!output.join('\n').includes('SECRET-STATE-TEXT'));
    assert.deepEqual(JSON.parse(output.at(-1) ?? 'null'), {
      event: 'sokuto_internal_error',
      errorName: 'Error',
    });
  });
});

describe('判定の回数と状態の整合', () => {
  test('Cloud Run の失敗 (401 と 503) の後でも、消費した回数は戻らない。', async () => {
    for (const [status, code] of [
      [401, 'upstream_auth'],
      [503, 'upstream_unavailable'],
    ] as const) {
      const h = makeHarness({
        upstream: ({ url }) =>
          url.endsWith('/ready')
            ? new Response('ok')
            : new Response('x', { status }),
      });
      const cookie = await h.warm();
      h.store.instance = {
        ...h.store.instance,
        phase: 'ready',
        lastActivityAt: T0,
      };
      const response = await h.call('/api/sokuto/judge', {
        cookie,
        body: VALID_JUDGE,
      });
      assert.equal(await codeOf(response), code);
      assert.equal(
        h.calls.judge.length,
        1,
        'Cloud Run を 1 回だけ呼んでいない。',
      );
      const after = await json(
        await h.call('/api/sokuto/status', { method: 'GET', cookie }),
      );
      assert.equal(
        after.session.remainingJudges,
        DEFAULT_LIMITS.sessionMaxJudges - 1,
        String(status),
      );
    }
  });

  test('確認の最中に起動の待ちが時間切れになったら、200 が返っても cold と答える。', async () => {
    const holder: { h?: ReturnType<typeof makeHarness> } = {};
    const h = makeHarness({
      upstream: ({ url }) => {
        if (url.endsWith('/ready') && holder.h !== undefined) {
          holder.h.clock.now = T0 + 121_000;
        }
        return new Response('ok');
      },
    });
    holder.h = h;
    const cookie = await h.warm();
    h.store.instance = { ...h.store.instance, lastProbeAt: 0 };
    h.clock.now = T0 + 115_000;
    const body = await json(
      await h.call('/api/sokuto/status', { method: 'GET', cookie }),
    );
    assert.equal(body.instance.phase, 'cold');
  });

  test('SOKUTO_GUARD が無ければ、not_configured の 503 を返す。', async () => {
    const h = makeHarness();
    const response = await handleSokutoApi(
      new Request(`${ORIGIN}/api/sokuto/status`, {
        headers: { Origin: ORIGIN },
      }),
      h.env,
      { waitUntil() {} },
    );
    assert.equal(response?.status, 503);
    assert.equal(await codeOf(response as Response), 'not_configured');
  });
});
