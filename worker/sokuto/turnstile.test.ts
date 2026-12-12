/**
 * Turnstile のトークンの検証のテスト。
 *
 * 期待値は、siteverify の仕様 (`success`、`hostname`、`action`) と、
 * 「利用者の IP を送らない」「テスト用の秘密鍵では hostname と action を照合しない」という方針から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { isTurnstileTestSecret, verifyTurnstile } from './turnstile';

const REAL_SECRET = '0x4AAAAAAAexample-real-secret-key-value';
const TEST_SECRET_PASS = '1x0000000000000000000000000000000AA';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** 偽の siteverify を作る。 */
function fakeFetch(respond: () => Response): {
  calls: Call[];
  fetch: (url: string | URL, init?: RequestInit) => Promise<Response>;
} {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return respond();
    },
  };
}

const okBody = {
  success: true,
  hostname: 'mi-1222.com',
  action: 'sokuto-warmup',
  'error-codes': [],
};

describe('verifyTurnstile', () => {
  const base = {
    secret: REAL_SECRET,
    token: 'token-value',
    expectedHostname: 'mi-1222.com',
    expectedAction: 'sokuto-warmup',
  };

  test('siteverify へ、秘密鍵とトークンだけを POST する (IP は送らない)。', async () => {
    const fake = fakeFetch(() => Response.json(okBody));
    const result = await verifyTurnstile({ ...base, fetch: fake.fetch });
    assert.deepEqual(result, { ok: true });
    assert.equal(fake.calls.length, 1);
    assert.equal(
      fake.calls[0].url,
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    );
    assert.equal(fake.calls[0].init?.method, 'POST');
    const form = new URLSearchParams(String(fake.calls[0].init?.body));
    assert.deepEqual([...form.keys()].sort(), ['response', 'secret']);
    assert.equal(
      new Headers(fake.calls[0].init?.headers).get('Content-Type'),
      'application/x-www-form-urlencoded',
    );
    assert.ok(fake.calls[0].init?.signal instanceof AbortSignal);
    assert.equal(form.get('secret'), REAL_SECRET);
    assert.equal(form.get('response'), 'token-value');
  });

  const rejected: { name: string; body: unknown }[] = [
    {
      name: 'success が false',
      body: {
        ...okBody,
        success: false,
        'error-codes': ['invalid-input-response'],
      },
    },
    { name: 'hostname が違う', body: { ...okBody, hostname: 'evil.example' } },
    {
      name: 'hostname が無い',
      body: { success: true, action: 'sokuto-warmup' },
    },
    { name: 'action が違う', body: { ...okBody, action: 'other' } },
    { name: 'action が無い', body: { success: true, hostname: 'mi-1222.com' } },
    { name: 'success が真偽値でない', body: { ...okBody, success: 'true' } },
  ];
  for (const { name, body } of rejected) {
    test(`${name}なら、rejected。`, async () => {
      const fake = fakeFetch(() => Response.json(body));
      assert.deepEqual(await verifyTurnstile({ ...base, fetch: fake.fetch }), {
        ok: false,
        reason: 'rejected',
      });
    });
  }

  test('トークンが空、または 2,048 文字を超えるときは、通信せずに rejected。', async () => {
    const fake = fakeFetch(() => Response.json(okBody));
    for (const token of ['', 'a'.repeat(2049)]) {
      assert.deepEqual(
        await verifyTurnstile({ ...base, token, fetch: fake.fetch }),
        { ok: false, reason: 'rejected' },
      );
    }
    assert.equal(fake.calls.length, 0);
    assert.equal(
      (
        await verifyTurnstile({
          ...base,
          token: 'a'.repeat(2048),
          fetch: fake.fetch,
        })
      ).ok,
      true,
    );
  });

  const unavailable: { name: string; respond: () => Response }[] = [
    {
      name: '500 の応答 (本文が success: true でも)',
      respond: () => Response.json(okBody, { status: 500 }),
    },
    { name: '本文が null の JSON', respond: () => Response.json(null) },
    { name: 'JSON でない応答', respond: () => new Response('text') },
    { name: 'オブジェクトでない JSON', respond: () => Response.json([]) },
  ];
  for (const { name, respond } of unavailable) {
    test(`${name}なら、unavailable。`, async () => {
      assert.deepEqual(
        await verifyTurnstile({ ...base, fetch: fakeFetch(respond).fetch }),
        { ok: false, reason: 'unavailable' },
      );
    });
  }

  test('通信の失敗は、unavailable。', async () => {
    const result = await verifyTurnstile({
      ...base,
      fetch: async () => {
        throw new TypeError('network');
      },
    });
    assert.deepEqual(result, { ok: false, reason: 'unavailable' });
  });

  test('テスト用の秘密鍵では、hostname と action を照合しない (応答が example.com で action が無いため)。', async () => {
    const fake = fakeFetch(() =>
      Response.json({ success: true, hostname: 'example.com' }),
    );
    const result = await verifyTurnstile({
      ...base,
      secret: TEST_SECRET_PASS,
      fetch: fake.fetch,
    });
    assert.deepEqual(result, { ok: true });
  });

  test('テスト用の秘密鍵でも、success が false なら rejected。', async () => {
    const fake = fakeFetch(() => Response.json({ success: false }));
    const result = await verifyTurnstile({
      ...base,
      secret: TEST_SECRET_PASS,
      fetch: fake.fetch,
    });
    assert.deepEqual(result, { ok: false, reason: 'rejected' });
  });
});

describe('isTurnstileTestSecret', () => {
  const cases: [string, boolean][] = [
    ['1x0000000000000000000000000000000AA', true],
    ['2x0000000000000000000000000000000AA', true],
    ['3x0000000000000000000000000000000AA', true],
    ['4x0000000000000000000000000000000AA', false],
    ['1x0000000000000000000000000000000AB', false],
    ['1x000000000000000000000000000000AA', false],
    ['0x4AAAAAAAexample', false],
    ['', false],
  ];
  for (const [secret, expected] of cases) {
    test(`${secret === '' ? '空文字列' : secret}は ${expected}。`, () => {
      assert.equal(isTurnstileTestSecret(secret), expected);
    });
  }
});
