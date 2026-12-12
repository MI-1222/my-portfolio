/**
 * ライブ推論の API の呼び出しと、状態の表示の対応のテスト。
 *
 * 期待値は、Worker の API の仕様 (応答の形、エラーの code、`Retry-After`) と、
 * 画面に出す 6 つの状態 (停止中、起動中、準備完了、再起動中、上限に達した、一時停止中) から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLiveClient,
  createLiveEngine,
  gatingModeOf,
  LiveApiError,
  liveStateOf,
  parseLiveStatus,
  type FetchLike,
} from './liveApi';
import { buildRequest } from './request';
import { samples } from '../../data/sokuto/samples';

/** 呼び出しを記録する偽の fetch。 */
function fakeFetch(respond: (url: string, init?: RequestInit) => Response): {
  fetch: FetchLike;
  calls: { url: string; init?: RequestInit }[];
} {
  const calls: { url: string; init?: RequestInit }[] = [];
  return {
    calls,
    fetch: (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      return Promise.resolve(respond(url, init));
    },
  };
}

const statusBody = {
  turnstileSiteKey: 'site-key',
  session: { remainingJudges: 20, expiresAt: 1_800_000_000_000 },
  instance: { phase: 'ready' },
  dailyJudgesExhausted: false,
};

function errorResponse(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error: { code, message: 'メッセージ。' } },
    { status, headers },
  );
}

describe('parseLiveStatus', () => {
  test('完全な応答を読み取る。', () => {
    assert.deepEqual(parseLiveStatus(statusBody), {
      turnstileSiteKey: 'site-key',
      session: { remainingJudges: 20, expiresAt: 1_800_000_000_000 },
      phase: 'ready',
      dailyJudgesExhausted: false,
    });
  });

  test('セッションが無い応答 (匿名) では、状態と日次の上限を省略できる。', () => {
    assert.deepEqual(
      parseLiveStatus({ turnstileSiteKey: 'k', session: null }),
      {
        turnstileSiteKey: 'k',
        session: null,
        phase: undefined,
        dailyJudgesExhausted: false,
      },
    );
  });

  const invalid: unknown[] = [
    null,
    [],
    'x',
    {},
    { turnstileSiteKey: 1, session: null },
    { turnstileSiteKey: 'k' },
    { turnstileSiteKey: 'k', session: { remainingJudges: -1, expiresAt: 1 } },
    { turnstileSiteKey: 'k', session: { remainingJudges: 1.5, expiresAt: 1 } },
    { turnstileSiteKey: 'k', session: { remainingJudges: 1 } },
    { turnstileSiteKey: 'k', session: null, instance: { phase: 'busy' } },
    { turnstileSiteKey: 'k', session: null, dailyJudgesExhausted: 'yes' },
  ];
  for (const value of invalid) {
    test(`${JSON.stringify(value)} は、読み取れない形として拒否する。`, () => {
      assert.throws(() => parseLiveStatus(value), TypeError);
    });
  }
});

describe('liveStateOf', () => {
  const session = { remainingJudges: 5, expiresAt: 1 };
  const cases: {
    name: string;
    input: Parameters<typeof liveStateOf>[0];
    expected: ReturnType<typeof liveStateOf>;
  }[] = [
    { name: '状態が未取得なら停止中。', input: {}, expected: 'stopped' },
    {
      name: 'cold は停止中。',
      input: {
        status: parseLiveStatus({
          turnstileSiteKey: 'k',
          session,
          instance: { phase: 'cold' },
        }),
      },
      expected: 'stopped',
    },
    {
      name: '初めての warming は起動中。',
      input: {
        status: parseLiveStatus({
          turnstileSiteKey: 'k',
          session,
          instance: { phase: 'warming' },
        }),
      },
      expected: 'starting',
    },
    {
      name: '準備完了を見た後の warming は再起動中。',
      input: {
        status: parseLiveStatus({
          turnstileSiteKey: 'k',
          session,
          instance: { phase: 'warming' },
        }),
        wasReady: true,
      },
      expected: 'restarting',
    },
    {
      name: 'ready は準備完了。',
      input: { status: parseLiveStatus(statusBody) },
      expected: 'ready',
    },
    {
      name: '日次の上限に達していれば上限。',
      input: {
        status: parseLiveStatus({ ...statusBody, dailyJudgesExhausted: true }),
      },
      expected: 'limit',
    },
    {
      name: 'セッションの残りが 0 なら上限。',
      input: {
        status: parseLiveStatus({
          ...statusBody,
          session: { remainingJudges: 0, expiresAt: 1 },
        }),
      },
      expected: 'limit',
    },
    {
      name: 'daily_limit のエラーは上限。',
      input: { status: parseLiveStatus(statusBody), errorCode: 'daily_limit' },
      expected: 'limit',
    },
    {
      name: 'session_limit のエラーは上限。',
      input: { errorCode: 'session_limit' },
      expected: 'limit',
    },
    {
      name: 'disabled のエラーは一時停止中。',
      input: { status: parseLiveStatus(statusBody), errorCode: 'disabled' },
      expected: 'paused',
    },
    {
      name: 'not_configured のエラーは一時停止中。',
      input: { errorCode: 'not_configured' },
      expected: 'paused',
    },
    {
      name: '一時停止中は、上限より優先する。',
      input: {
        status: parseLiveStatus({ ...statusBody, dailyJudgesExhausted: true }),
        errorCode: 'disabled',
      },
      expected: 'paused',
    },
  ];
  for (const { name, input, expected } of cases) {
    test(name, () => {
      assert.equal(liveStateOf(input), expected);
    });
  }
});

describe('gatingModeOf', () => {
  test('gating が無ければ default、あれば tuned。', () => {
    const sample = samples[0];
    assert.equal(
      gatingModeOf(buildRequest(sample, 'tier1', 'default')),
      'default',
    );
    assert.equal(gatingModeOf(buildRequest(sample, 'tier1', 'tuned')), 'tuned');
  });
});

describe('createLiveClient', () => {
  test('getStatus は、Cookie を付けて GET し、状態を読み取る。', async () => {
    const fake = fakeFetch(() => Response.json(statusBody));
    const client = createLiveClient({ fetch: fake.fetch });
    const status = await client.getStatus();
    assert.equal(status.phase, 'ready');
    assert.equal(fake.calls[0].url, '/api/sokuto/status');
    assert.equal(fake.calls[0].init?.method ?? 'GET', 'GET');
    assert.equal(fake.calls[0].init?.credentials, 'same-origin');
  });

  test('warmup は、トークンだけを JSON で POST する。', async () => {
    const fake = fakeFetch(() =>
      Response.json({ instance: { phase: 'warming' } }),
    );
    const client = createLiveClient({ fetch: fake.fetch });
    assert.equal(await client.warmup('tok'), 'warming');
    assert.equal(fake.calls[0].url, '/api/sokuto/warmup');
    assert.equal(fake.calls[0].init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(fake.calls[0].init?.body)), {
      turnstileToken: 'tok',
    });
  });

  test('エラーの応答は、状態、code、Retry-After を持つ LiveApiError にする。', async () => {
    const fake = fakeFetch(() =>
      errorResponse(503, 'instance_warming', { 'Retry-After': '5' }),
    );
    const client = createLiveClient({ fetch: fake.fetch });
    await assert.rejects(client.getStatus(), (error: unknown) => {
      assert.ok(error instanceof LiveApiError);
      assert.equal(error.status, 503);
      assert.equal(error.code, 'instance_warming');
      assert.equal(error.retryAfterSeconds, 5);
      return true;
    });
  });

  test('本文が JSON でないエラーは、code が unknown の LiveApiError にする。', async () => {
    const fake = fakeFetch(() => new Response('oops', { status: 502 }));
    const client = createLiveClient({ fetch: fake.fetch });
    await assert.rejects(client.getStatus(), (error: unknown) => {
      assert.ok(error instanceof LiveApiError);
      assert.equal(error.status, 502);
      assert.equal(error.code, 'unknown');
      assert.equal(error.retryAfterSeconds, undefined);
      return true;
    });
  });

  test('通信の失敗は、status が 0 の network の LiveApiError にする。', async () => {
    const client = createLiveClient({
      fetch: () => Promise.reject(new TypeError('failed')),
    });
    await assert.rejects(client.getStatus(), (error: unknown) => {
      assert.ok(error instanceof LiveApiError);
      assert.equal(error.status, 0);
      assert.equal(error.code, 'network');
      return true;
    });
  });

  test('Retry-After が数でなければ無視する。', async () => {
    const fake = fakeFetch(() =>
      errorResponse(503, 'upstream_unavailable', { 'Retry-After': 'soon' }),
    );
    const client = createLiveClient({ fetch: fake.fetch });
    await assert.rejects(client.getStatus(), (error: unknown) => {
      assert.ok(error instanceof LiveApiError);
      assert.equal(error.retryAfterSeconds, undefined);
      return true;
    });
  });
});

describe('想定外の形の成功の応答', () => {
  const expectInvalid = (error: unknown) =>
    error instanceof LiveApiError && error.code === 'invalid_response';

  test('getStatus、warmup、judge は、invalid_response で拒否する。', async () => {
    const odd = fakeFetch(() => Response.json({ unexpected: true }));
    const client = createLiveClient({ fetch: odd.fetch });
    await assert.rejects(client.getStatus(), expectInvalid);
    await assert.rejects(client.warmup('tok'), expectInvalid);
    await assert.rejects(
      client.judge(buildRequest(samples[0], 'tier1', 'default')),
      expectInvalid,
    );
  });
});

describe('createLiveEngine', () => {
  const answer = {
    model: 'm',
    answers: {},
    usage: { input_tokens: 1, output_tokens: 1 },
  };

  test('judge は、state、questions、gatingMode だけを POST し、応答をそのまま返す。', async () => {
    const fake = fakeFetch(() => Response.json(answer));
    const engine = createLiveEngine(createLiveClient({ fetch: fake.fetch }));
    const request = buildRequest(samples[0], 'tier1', 'tuned');
    const result = await engine.judge(request);
    assert.equal(engine.id, 'live');
    assert.deepEqual(result, { response: answer, timing: null });
    assert.equal(fake.calls[0].url, '/api/sokuto/judge');
    assert.equal(fake.calls[0].init?.method, 'POST');
    const sent = JSON.parse(String(fake.calls[0].init?.body)) as Record<
      string,
      unknown
    >;
    assert.deepEqual(Object.keys(sent).sort(), [
      'gatingMode',
      'questions',
      'state',
    ]);
    assert.equal(sent.gatingMode, 'tuned');
    assert.equal(sent.state, request.state);
    assert.deepEqual(sent.questions, request.questions);
  });

  test('Tier 2 の要求は、送らずに拒否する。', async () => {
    const fake = fakeFetch(() => Response.json(answer));
    const engine = createLiveEngine(createLiveClient({ fetch: fake.fetch }));
    await assert.rejects(
      engine.judge(buildRequest(samples[0], 'tier2', 'default')),
      RangeError,
    );
    assert.equal(fake.calls.length, 0);
  });

  test('エラーの応答は、LiveApiError で拒否する。', async () => {
    const fake = fakeFetch(() => errorResponse(429, 'session_limit'));
    const engine = createLiveEngine(createLiveClient({ fetch: fake.fetch }));
    await assert.rejects(
      engine.judge(buildRequest(samples[0], 'tier1', 'default')),
      (error: unknown) =>
        error instanceof LiveApiError && error.code === 'session_limit',
    );
  });

  test('成功の応答が JSON でなければ、invalid_response で拒否する。', async () => {
    const fake = fakeFetch(() => new Response('not json'));
    const engine = createLiveEngine(createLiveClient({ fetch: fake.fetch }));
    await assert.rejects(
      engine.judge(buildRequest(samples[0], 'tier1', 'default')),
      (error: unknown) =>
        error instanceof LiveApiError && error.code === 'invalid_response',
    );
  });
});
