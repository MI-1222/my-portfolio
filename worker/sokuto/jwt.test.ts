/**
 * サービスアカウントの JWT の組み立てと、ID トークンの取得のテスト。
 *
 * 期待値は、Google の仕様 (JWT の RS256 の署名、`target_audience` による ID トークンの交換) から手で書く。
 * 署名は、テストで作った鍵の公開鍵で検証する。
 */
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  base64urlDecodeToString,
  base64urlEncode,
  buildIdTokenClaims,
  createIdTokenProvider,
  getSharedIdTokenProvider,
  IdTokenError,
  parseServiceAccountKey,
  pemToDer,
  ServiceAccountKeyError,
  signJwt,
  type ServiceAccountKey,
} from './jwt';

const subtle = webcrypto.subtle;

/** テスト用の RSA の鍵対を作り、PKCS#8 の PEM と公開鍵を返す。 */
async function generateKeyPair(): Promise<{
  pem: string;
  publicKey: CryptoKey;
}> {
  const pair = await subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
  const body = Buffer.from(der)
    .toString('base64')
    .replace(/(.{64})/g, '$1\n');
  return {
    pem: `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n`,
    publicKey: pair.publicKey,
  };
}

/** 署名を検証しない、有効期限だけを持つ ID トークンを作る。 */
function fakeIdToken(expSeconds: number): string {
  const header = base64urlEncode('{"alg":"RS256"}');
  const payload = base64urlEncode(JSON.stringify({ exp: expSeconds }));
  return `${header}.${payload}.signature`;
}

describe('base64urlEncode / base64urlDecodeToString', () => {
  const cases: { name: string; bytes: number[]; expected: string }[] = [
    { name: '空', bytes: [], expected: '' },
    {
      name: '+ と / を使う値は - と _ になる',
      bytes: [251, 255],
      expected: '-_8',
    },
    { name: 'パディングを付けない (1 バイト)', bytes: [102], expected: 'Zg' },
    {
      name: 'パディングを付けない (2 バイト)',
      bytes: [102, 111],
      expected: 'Zm8',
    },
    {
      name: '3 バイトはちょうど 4 文字',
      bytes: [102, 111, 111],
      expected: 'Zm9v',
    },
  ];
  for (const { name, bytes, expected } of cases) {
    test(`バイト列: ${name}。`, () => {
      assert.equal(base64urlEncode(new Uint8Array(bytes)), expected);
    });
  }

  test('文字列は UTF-8 で符号化する。', () => {
    assert.equal(base64urlEncode('こんにちは'), '44GT44KT44Gr44Gh44Gv');
  });

  test('復号すると、日本語と絵文字の文字列に戻る。', () => {
    for (const text of ['', 'abc', 'こんにちは', '😀 emoji', '{"a":"b"}']) {
      assert.equal(base64urlDecodeToString(base64urlEncode(text)), text);
    }
  });

  test('パディング付きの入力も復号できる。', () => {
    assert.equal(base64urlDecodeToString('Zg=='), 'f');
  });
});

describe('pemToDer', () => {
  test('PKCS#8 の PEM を DER に直す。', async () => {
    const { pem } = await generateKeyPair();
    const der = pemToDer(pem);
    // PKCS#8 は SEQUENCE (0x30) で始まる。
    assert.equal(der[0], 0x30);
    await subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  });

  test('改行が CRLF でも、余分な空白があっても読める。', async () => {
    const { pem } = await generateKeyPair();
    const expected = pemToDer(pem);
    assert.deepEqual(pemToDer(pem.replaceAll('\n', '\r\n')), expected);
    assert.deepEqual(pemToDer(`  \n${pem}\n  `), expected);
  });

  const invalid: { name: string; pem: string }[] = [
    { name: '空文字列', pem: '' },
    { name: '見出しが無い', pem: 'AAAA' },
    {
      name: 'PKCS#1 の見出し (RSA PRIVATE KEY) は受け付けない',
      pem: '-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----',
    },
    {
      name: '本体が空',
      pem: '-----BEGIN PRIVATE KEY-----\n-----END PRIVATE KEY-----',
    },
    {
      name: '本体が Base64 でない',
      pem: '-----BEGIN PRIVATE KEY-----\n!!!!\n-----END PRIVATE KEY-----',
    },
    {
      name: '終わりの見出しが無い',
      pem: '-----BEGIN PRIVATE KEY-----\nAAAA',
    },
  ];
  for (const { name, pem } of invalid) {
    test(`異常系: ${name}。`, () => {
      assert.throws(() => pemToDer(pem), ServiceAccountKeyError);
    });
  }
});

describe('buildIdTokenClaims', () => {
  test('ID トークンの交換に要るクレームを、決まった値で組み立てる。', () => {
    const claims = buildIdTokenClaims({
      clientEmail: 'invoker@example.iam.gserviceaccount.com',
      tokenUri: 'https://oauth2.googleapis.com/token',
      audience: 'https://sokuto-xyz.a.run.app',
      nowSeconds: 1_700_000_000,
    });
    assert.deepEqual(claims, {
      iss: 'invoker@example.iam.gserviceaccount.com',
      sub: 'invoker@example.iam.gserviceaccount.com',
      aud: 'https://oauth2.googleapis.com/token',
      target_audience: 'https://sokuto-xyz.a.run.app',
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
  });

  test('発行時刻は秒に切り捨てた値を渡す前提で、小数を受け取っても整数にする。', () => {
    const claims = buildIdTokenClaims({
      clientEmail: 'a@b',
      tokenUri: 'https://t',
      audience: 'https://c',
      nowSeconds: 10.9,
    });
    assert.equal(claims.iat, 10);
    assert.equal(claims.exp, 3610);
  });
});

describe('signJwt', () => {
  test('RS256 で署名し、公開鍵で検証できる。ヘッダーに kid を含められる。', async () => {
    const { pem, publicKey } = await generateKeyPair();
    const claims = { iss: 'x', n: 1 };
    const jwt = await signJwt({
      claims,
      privateKeyPem: pem,
      keyId: 'key-1',
    });
    const parts = jwt.split('.');
    assert.equal(parts.length, 3);
    assert.deepEqual(JSON.parse(base64urlDecodeToString(parts[0])), {
      alg: 'RS256',
      typ: 'JWT',
      kid: 'key-1',
    });
    assert.deepEqual(JSON.parse(base64urlDecodeToString(parts[1])), claims);
    const signature = Buffer.from(
      parts[2].replaceAll('-', '+').replaceAll('_', '/'),
      'base64',
    );
    const valid = await subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      signature,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    assert.equal(valid, true);
  });

  test('keyId が無ければ、ヘッダーに kid を入れない。', async () => {
    const { pem } = await generateKeyPair();
    const jwt = await signJwt({ claims: {}, privateKeyPem: pem });
    assert.deepEqual(JSON.parse(base64urlDecodeToString(jwt.split('.')[0])), {
      alg: 'RS256',
      typ: 'JWT',
    });
  });

  test('異常系: 鍵が読めなければ ServiceAccountKeyError。', async () => {
    await assert.rejects(
      signJwt({ claims: {}, privateKeyPem: 'bad' }),
      ServiceAccountKeyError,
    );
  });
});

describe('parseServiceAccountKey', () => {
  const valid = {
    client_email: 'invoker@example.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----',
    private_key_id: 'abc',
    token_uri: 'https://oauth2.googleapis.com/token',
  };

  test('必要な項目を取り出す。', () => {
    assert.deepEqual(parseServiceAccountKey(JSON.stringify(valid)), {
      clientEmail: valid.client_email,
      privateKeyPem: valid.private_key,
      keyId: 'abc',
      tokenUri: valid.token_uri,
    });
  });

  test('token_uri と private_key_id が無ければ、既定の値と省略になる。', () => {
    const { token_uri: _uri, private_key_id: _id, ...rest } = valid;
    const key = parseServiceAccountKey(JSON.stringify(rest));
    assert.equal(key.tokenUri, 'https://oauth2.googleapis.com/token');
    assert.equal(key.keyId, undefined);
  });

  const invalid: { name: string; text: string | undefined }[] = [
    { name: '未設定', text: undefined },
    { name: '空文字列', text: '' },
    { name: 'JSON でない', text: '{' },
    { name: 'オブジェクトでない', text: '[]' },
    {
      name: 'client_email が無い',
      text: JSON.stringify({ ...valid, client_email: undefined }),
    },
    {
      name: 'private_key が文字列でない',
      text: JSON.stringify({ ...valid, private_key: 1 }),
    },
    {
      name: 'token_uri が文字列でない',
      text: JSON.stringify({ ...valid, token_uri: 1 }),
    },
  ];
  for (const { name, text } of invalid) {
    test(`異常系: ${name}。`, () => {
      assert.throws(() => parseServiceAccountKey(text), ServiceAccountKeyError);
    });
  }

  test('エラーの文に、鍵の内容を含めない。', () => {
    try {
      parseServiceAccountKey(
        '{"client_email":"secret-mail@x","private_key":5}',
      );
      assert.fail('例外が起きなかった。');
    } catch (error) {
      assert.ok(error instanceof ServiceAccountKeyError);
      assert.ok(!error.message.includes('secret-mail'));
    }
  });
});

describe('createIdTokenProvider', () => {
  interface Call {
    url: string;
    init: RequestInit | undefined;
  }

  async function setup(
    responses: (() => Response)[],
    startMs = 1_700_000_000_000,
  ): Promise<{
    calls: Call[];
    clock: { now: number };
    getIdToken: () => Promise<string>;
    publicKey: CryptoKey;
  }> {
    const { pem, publicKey } = await generateKeyPair();
    const key: ServiceAccountKey = {
      clientEmail: 'invoker@example.iam.gserviceaccount.com',
      privateKeyPem: pem,
      keyId: 'kid',
      tokenUri: 'https://token.example/token',
    };
    const calls: Call[] = [];
    const clock = { now: startMs };
    let index = 0;
    const provider = createIdTokenProvider({
      key,
      audience: 'https://sokuto.example',
      now: () => clock.now,
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        const make = responses[Math.min(index, responses.length - 1)];
        index += 1;
        return make();
      },
    });
    return { calls, clock, getIdToken: provider.getIdToken, publicKey };
  }

  const ok = (exp: number) => () =>
    Response.json({ id_token: fakeIdToken(exp) });

  test('トークンのエンドポイントへ、jwt-bearer の形式で交換を要求する。', async () => {
    const start = 1_700_000_000_000;
    const { calls, getIdToken, publicKey } = await setup(
      [ok(1_700_003_600)],
      start,
    );
    const token = await getIdToken();
    assert.equal(token, fakeIdToken(1_700_003_600));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://token.example/token');
    assert.equal(calls[0].init?.method, 'POST');
    const headers = new Headers(calls[0].init?.headers);
    assert.equal(
      headers.get('Content-Type'),
      'application/x-www-form-urlencoded',
    );
    const form = new URLSearchParams(String(calls[0].init?.body));
    assert.equal(
      form.get('grant_type'),
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    );
    const assertion = form.get('assertion');
    assert.ok(assertion);
    const [header, payload, signature] = assertion.split('.');
    const claims = JSON.parse(base64urlDecodeToString(payload));
    assert.equal(claims.iss, 'invoker@example.iam.gserviceaccount.com');
    assert.equal(claims.aud, 'https://token.example/token');
    assert.equal(claims.target_audience, 'https://sokuto.example');
    assert.equal(claims.iat, 1_700_000_000);
    assert.equal(claims.exp, 1_700_003_600);
    const valid = await subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      Buffer.from(
        signature.replaceAll('-', '+').replaceAll('_', '/'),
        'base64',
      ),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    assert.equal(valid, true);
  });

  test('期限の 5 分前までは、取得済みのトークンを使い回す。', async () => {
    const { calls, clock, getIdToken } = await setup([ok(1_700_003_600)]);
    await getIdToken();
    // 期限の 5 分 1 秒前。
    clock.now = (1_700_003_600 - 301) * 1000;
    await getIdToken();
    assert.equal(calls.length, 1);
  });

  test('期限の 5 分前になったら、交換し直す (境界ちょうど)。', async () => {
    const { calls, clock, getIdToken } = await setup([
      ok(1_700_003_600),
      ok(1_700_007_200),
    ]);
    await getIdToken();
    clock.now = (1_700_003_600 - 300) * 1000;
    const token = await getIdToken();
    assert.equal(calls.length, 2);
    assert.equal(token, fakeIdToken(1_700_007_200));
  });

  test('同時に呼んでも、交換は 1 回にまとめる。', async () => {
    const { calls, getIdToken } = await setup([ok(1_700_003_600)]);
    const tokens = await Promise.all([
      getIdToken(),
      getIdToken(),
      getIdToken(),
    ]);
    assert.equal(calls.length, 1);
    assert.equal(new Set(tokens).size, 1);
  });

  const failures: { name: string; response: () => Response }[] = [
    {
      name: '400 の応答',
      response: () => new Response('bad', { status: 400 }),
    },
    {
      name: '500 の応答',
      response: () => new Response('err', { status: 500 }),
    },
    { name: 'id_token が無い応答', response: () => Response.json({}) },
    {
      name: 'id_token が JWT の形でない応答',
      response: () => Response.json({ id_token: 'x' }),
    },
    {
      name: '有効期限を読めない id_token',
      response: () =>
        Response.json({ id_token: `a.${base64urlEncode('{}')}.c` }),
    },
    {
      name: 'JSON でない応答',
      response: () => new Response('text', { status: 200 }),
    },
  ];
  for (const { name, response } of failures) {
    test(`異常系: ${name}は IdTokenError で、失敗を使い回さずに次の呼び出しで再試行する。`, async () => {
      const { calls, getIdToken } = await setup([response, ok(1_700_003_600)]);
      await assert.rejects(getIdToken(), IdTokenError);
      const token = await getIdToken();
      assert.equal(token, fakeIdToken(1_700_003_600));
      assert.equal(calls.length, 2);
    });
  }

  test('異常系: 通信の失敗も IdTokenError にする。', async () => {
    const { pem } = await generateKeyPair();
    const provider = createIdTokenProvider({
      key: { clientEmail: 'a@b', privateKeyPem: pem, tokenUri: 'https://t' },
      audience: 'https://c',
      now: () => 0,
      fetch: async () => {
        throw new TypeError('network');
      },
    });
    await assert.rejects(provider.getIdToken(), IdTokenError);
  });

  test('エラーの文に、応答の本文とトークンを含めない。', async () => {
    const { getIdToken } = await setup([
      () => new Response('secret-body', { status: 400 }),
    ]);
    try {
      await getIdToken();
      assert.fail('例外が起きなかった。');
    } catch (error) {
      assert.ok(error instanceof IdTokenError);
      assert.ok(!error.message.includes('secret-body'));
    }
  });
});

describe('署名用の鍵の扱い', () => {
  test('同じ PEM の鍵は、署名を繰り返しても 1 度しか取り込まない。', async () => {
    const { pem } = await generateKeyPair();
    const spy = mock.method(crypto.subtle, 'importKey');
    try {
      await signJwt({ claims: {}, privateKeyPem: pem });
      await signJwt({ claims: {}, privateKeyPem: pem });
      await signJwt({ claims: {}, privateKeyPem: pem });
      assert.equal(spy.mock.callCount(), 1);
    } finally {
      spy.mock.restore();
    }
  });

  test('異常系: Base64 としては正しいが、DER として読めない鍵は ServiceAccountKeyError。失敗は覚えない。', async () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----';
    await assert.rejects(
      signJwt({ claims: {}, privateKeyPem: pem }),
      ServiceAccountKeyError,
    );
    const spy = mock.method(crypto.subtle, 'importKey');
    try {
      await assert.rejects(
        signJwt({ claims: {}, privateKeyPem: pem }),
        ServiceAccountKeyError,
      );
      assert.equal(spy.mock.callCount(), 1);
    } finally {
      spy.mock.restore();
    }
  });
});

describe('エラーの文の秘密', () => {
  test('鍵の JSON が壊れていても、エラーの文に入力の内容を含めない。', () => {
    const secret = 'SECRET-PRIVATE-KEY-MATERIAL';
    for (const text of [
      `{"private_key":"${secret}`,
      `{"private_key":"${secret}",}`,
    ]) {
      try {
        parseServiceAccountKey(text);
        assert.fail('例外が起きなかった。');
      } catch (error) {
        assert.ok(error instanceof ServiceAccountKeyError);
        assert.ok(!error.message.includes(secret));
      }
    }
  });

  test('応答が壊れていても、エラーの文にトークンらしい値を含めない。', async () => {
    const { pem } = await generateKeyPair();
    const secret = 'eyJSECRET-TOKEN';
    const provider = createIdTokenProvider({
      key: { clientEmail: 'a@b', privateKeyPem: pem, tokenUri: 'https://t' },
      audience: 'https://c',
      now: () => 0,
      fetch: async () => new Response(`{"id_token":"${secret}`),
    });
    try {
      await provider.getIdToken();
      assert.fail('例外が起きなかった。');
    } catch (error) {
      assert.ok(error instanceof IdTokenError);
      assert.ok(!error.message.includes(secret));
    }
  });
});

describe('createIdTokenProvider: 期限と失敗', () => {
  async function build(responses: (() => Response)[], clock: { now: number }) {
    const { pem } = await generateKeyPair();
    let index = 0;
    const signals: (AbortSignal | null | undefined)[] = [];
    const provider = createIdTokenProvider({
      key: { clientEmail: 'a@b', privateKeyPem: pem, tokenUri: 'https://t' },
      audience: 'https://c',
      now: () => clock.now,
      fetch: async (_url, init) => {
        signals.push(init?.signal);
        return responses[Math.min(index++, responses.length - 1)]();
      },
    });
    return { provider, signals };
  }

  test('交換の要求に、待つ上限 (AbortSignal) を付ける。', async () => {
    const clock = { now: 1_700_000_000_000 };
    const { provider, signals } = await build(
      [() => Response.json({ id_token: fakeIdToken(1_700_003_600) })],
      clock,
    );
    await provider.getIdToken();
    assert.ok(signals[0] instanceof AbortSignal);
  });

  test('更新に失敗しても、取得済みのトークンがまだ有効なら、そのトークンを返す。', async () => {
    const clock = { now: 1_700_000_000_000 };
    const { provider } = await build(
      [
        () => Response.json({ id_token: fakeIdToken(1_700_003_600) }),
        () => new Response('x', { status: 500 }),
      ],
      clock,
    );
    const first = await provider.getIdToken();
    // 期限の 4 分前: 更新の時期だが、トークンはまだ有効。
    clock.now = (1_700_003_600 - 240) * 1000;
    assert.equal(await provider.getIdToken(), first);
  });

  test('更新に失敗し、取得済みのトークンも期限切れなら、IdTokenError。', async () => {
    const clock = { now: 1_700_000_000_000 };
    const { provider } = await build(
      [
        () => Response.json({ id_token: fakeIdToken(1_700_003_600) }),
        () => new Response('x', { status: 500 }),
      ],
      clock,
    );
    await provider.getIdToken();
    clock.now = 1_700_003_600 * 1000;
    await assert.rejects(provider.getIdToken(), IdTokenError);
  });

  test('異常系: 応答のトークンが、すでに期限切れなら IdTokenError。', async () => {
    const clock = { now: 1_700_000_000_000 };
    const { provider } = await build(
      [() => Response.json({ id_token: fakeIdToken(1_699_999_999) })],
      clock,
    );
    await assert.rejects(provider.getIdToken(), IdTokenError);
  });
});

describe('getSharedIdTokenProvider', () => {
  test('同じ鍵と宛先なら提供元を使い回し、どちらかが変われば作り直す。', async () => {
    const { pem } = await generateKeyPair();
    const keyJson = JSON.stringify({
      client_email: 'a@b',
      private_key: pem,
      token_uri: 'https://t',
    });
    const noFetch = async () => new Response('x', { status: 500 });
    const first = getSharedIdTokenProvider(keyJson, 'https://c', noFetch);
    assert.equal(
      getSharedIdTokenProvider(keyJson, 'https://c', noFetch),
      first,
    );
    const second = getSharedIdTokenProvider(keyJson, 'https://other', noFetch);
    assert.notEqual(second, first);
    assert.equal(
      getSharedIdTokenProvider(keyJson, 'https://other', noFetch),
      second,
    );
    const other = JSON.stringify({ client_email: 'c@d', private_key: pem });
    const third = getSharedIdTokenProvider(other, 'https://other', noFetch);
    assert.notEqual(third, second);
  });

  test('異常系: 鍵が未設定なら ServiceAccountKeyError。', () => {
    assert.throws(
      () => getSharedIdTokenProvider(undefined, 'https://c', fetch),
      ServiceAccountKeyError,
    );
  });
});

describe('追加の検査', () => {
  test('異常系: 形式は正しいが、Base64 として復号できない PEM は ServiceAccountKeyError。', () => {
    assert.throws(
      () =>
        pemToDer('-----BEGIN PRIVATE KEY-----\nA\n-----END PRIVATE KEY-----'),
      ServiceAccountKeyError,
    );
  });

  test('異常系: token_uri が空文字列なら ServiceAccountKeyError。', () => {
    assert.throws(
      () =>
        parseServiceAccountKey(
          JSON.stringify({
            client_email: 'a@b',
            private_key: 'k',
            token_uri: '',
          }),
        ),
      ServiceAccountKeyError,
    );
  });

  test('fetch は、this を持たずに呼ぶ (グローバルの fetch をそのまま渡しても動く)。', async () => {
    const { pem } = await generateKeyPair();
    const receivedThis: unknown[] = [];
    const provider = createIdTokenProvider({
      key: { clientEmail: 'a@b', privateKeyPem: pem, tokenUri: 'https://t' },
      audience: 'https://c',
      now: () => 1_700_000_000_000,
      fetch: function (this: unknown) {
        receivedThis.push(this);
        return Promise.resolve(
          Response.json({ id_token: fakeIdToken(1_700_003_600) }),
        );
      },
    });
    await provider.getIdToken();
    assert.deepEqual(receivedThis, [undefined]);
  });
});
