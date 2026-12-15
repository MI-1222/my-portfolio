/**
 * エッジの Fetch Handler (`worker/index.ts`) のテスト。
 *
 * `env.ASSETS` を偽物に差し替え、既定の export の `fetch` を外から呼んで、応答のヘッダーを検査する。
 * 期待値は、ヘッダーの役割 (サイト全体の CSP、Wasm を実行するパスだけの CSP と COOP / COEP / CORP、
 * `/_astro/` の不変なキャッシュ、`X-Robots-Tag`、テキストの文字コード) から手で書き、実装の定数を参照しない。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { SokutoGuard, type Env } from './index';

/** テストで使うオリジン。Worker はパスだけを見るため、値は任意である。 */
const ORIGIN = 'https://example.com';

/** 偽物の `ASSETS` が返す応答の内容。 */
interface AssetResponseInit {
  body?: string;
  status?: number;
  statusText?: string;
  headers?: Record<string, string>;
}

/**
 * 偽物の `ASSETS` を持つ `Env` を作る。受け取ったリクエストは `requests` に記録する。
 *
 * @param init `ASSETS.fetch` が返す応答の内容。省略時は本文 `ok`、状態 200 である。
 * @returns `env` と、`ASSETS.fetch` が受け取ったリクエストの一覧。
 */
function createEnv(init: AssetResponseInit = {}): {
  env: Env;
  requests: (Request | string)[];
} {
  const requests: (Request | string)[] = [];
  const env: Env = {
    ASSETS: {
      fetch: async (request) => {
        requests.push(request);
        return new Response(init.body ?? 'ok', {
          status: init.status ?? 200,
          statusText: init.statusText ?? 'OK',
          headers: init.headers ?? { 'Content-Type': 'text/html' },
        });
      },
    },
  };
  return { env, requests };
}

/**
 * パスを Worker に通し、応答を返す。
 *
 * @param path オリジンからのパス。クエリを含んでよい。
 * @param init `ASSETS.fetch` が返す応答の内容。
 * @returns Worker の応答。
 */
async function fetchPath(
  path: string,
  init?: AssetResponseInit,
): Promise<Response> {
  const { env } = createEnv(init);
  return worker.fetch(new Request(`${ORIGIN}${path}`), env);
}

/**
 * CSP のヘッダー値を、ディレクティブ名から値への Map に分解する。
 *
 * @param header `Content-Security-Policy` の値。
 * @returns ディレクティブ名と値の Map。
 */
function parseCsp(header: string | null): Map<string, string> {
  assert.ok(header, 'Content-Security-Policy が付いていない。');
  const directives = new Map<string, string>();
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (trimmed === '') {
      continue;
    }
    const [name, ...values] = trimmed.split(/\s+/);
    assert.ok(!directives.has(name), `ディレクティブ ${name} が重複している。`);
    directives.set(name, values.join(' '));
  }
  return directives;
}

/** すべてのパスに付く、CSP 以外のセキュリティヘッダー。 */
const EXPECTED_COMMON_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
};

/** サイト全体の CSP のディレクティブ。 */
const EXPECTED_BASE_CSP: Readonly<Record<string, string>> = {
  'default-src': "'self'",
  'script-src': "'self' 'unsafe-inline'",
  'style-src': "'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src': "'self' https://fonts.gstatic.com data:",
  'img-src': "'self' data: https:",
  'connect-src': "'self'",
  'frame-src': "'self'",
  'frame-ancestors': "'self'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

/** Wasm を実行するパスの CSP。サイト全体の CSP に、Wasm と Worker の許可を足したもの。 */
const EXPECTED_WASM_CSP: Readonly<Record<string, string>> = {
  ...EXPECTED_BASE_CSP,
  'script-src': "'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  'worker-src': "'self'",
};

/** Wasm を実行するパスにだけ付く、別オリジンからの隔離のヘッダー。 */
const EXPECTED_ISOLATION_HEADERS: Readonly<Record<string, string>> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Wasm を実行するパスに当たるべきパス。ルート自身と、その配下。 */
const WASM_PATHS: readonly string[] = [
  '/playground',
  '/playground/',
  '/playground/fidelogic-vault/',
  '/demos',
  '/demos/',
  '/demos/fidelogic-vault/0.2.0-beta.1/worker.js',
  '/demos/fidelogic-vault/0.2.0-beta.1/vault.wasm',
  '/playground/?from=top',
];

/** Wasm を実行するパスに当たってはならないパス。接頭辞だけの一致、途中の一致、クエリの中の一致など。 */
const NON_WASM_PATHS: readonly string[] = [
  '/',
  '/history',
  '/projects/fidelogic-vault/',
  '/playground-foo',
  '/playgrounds/',
  '/demos-old/worker.js',
  '/projects/playground/',
  '/_astro/demos/index.js',
  '/?next=/playground/',
  '/Playground/',
];

/**
 * サイト全体と共通のセキュリティヘッダーが、期待どおりに付いていることを確かめる。
 *
 * @param response Worker の応答。
 */
function assertCommonHeaders(response: Response): void {
  for (const [name, value] of Object.entries(EXPECTED_COMMON_HEADERS)) {
    assert.equal(response.headers.get(name), value, `${name} の値が異なる。`);
  }
}

describe('通常のパスの応答', () => {
  for (const path of NON_WASM_PATHS) {
    test(`${path} に共通のセキュリティヘッダーが付く。`, async () => {
      assertCommonHeaders(await fetchPath(path));
    });

    test(`${path} の CSP はサイト全体の CSP で、Wasm を許可しない。`, async () => {
      const response = await fetchPath(path);
      const csp = parseCsp(response.headers.get('Content-Security-Policy'));
      assert.deepEqual(Object.fromEntries(csp), EXPECTED_BASE_CSP);
    });

    test(`${path} に COOP / COEP / CORP が付かない。`, async () => {
      const response = await fetchPath(path);
      for (const name of Object.keys(EXPECTED_ISOLATION_HEADERS)) {
        assert.equal(
          response.headers.get(name),
          null,
          `${name} が付いている。`,
        );
      }
    });
  }
});

/** Archify の図に当たるべきパス。 */
const DIAGRAM_PATHS: readonly string[] = [
  '/diagrams/sokuto/architecture-wasm-boundary',
  '/diagrams/sokuto/architecture-wasm-boundary.html',
  '/diagrams/fidelogic-vault/trust-layers.html',
];

/** Archify の図の CSP。サイト全体の CSP に、`blob:` の画像の許可を足したもの。 */
const EXPECTED_DIAGRAM_CSP: Readonly<Record<string, string>> = {
  ...EXPECTED_BASE_CSP,
  'img-src': "'self' data: blob: https:",
};

describe('Archify の図の応答', () => {
  for (const path of DIAGRAM_PATHS) {
    test(`${path} の CSP は img-src に blob: を足し、ほかはサイト全体と同じ。`, async () => {
      const response = await fetchPath(path);
      assertCommonHeaders(response);
      const csp = parseCsp(response.headers.get('Content-Security-Policy'));
      assert.deepEqual(Object.fromEntries(csp), EXPECTED_DIAGRAM_CSP);
    });
  }

  test('/diagrams-old/ など接頭辞だけが一致するパスには、blob: を許可しない。', async () => {
    const response = await fetchPath('/diagrams-old/a.html');
    const csp = parseCsp(response.headers.get('Content-Security-Policy'));
    assert.deepEqual(Object.fromEntries(csp), EXPECTED_BASE_CSP);
  });
});

describe('Wasm を実行するパスの応答', () => {
  for (const path of WASM_PATHS) {
    test(`${path} に共通のセキュリティヘッダーが付く。`, async () => {
      assertCommonHeaders(await fetchPath(path));
    });

    test(`${path} の CSP は 'wasm-unsafe-eval' と worker-src を足し、ほかはサイト全体と同じ。`, async () => {
      const response = await fetchPath(path);
      const csp = parseCsp(response.headers.get('Content-Security-Policy'));
      assert.deepEqual(Object.fromEntries(csp), EXPECTED_WASM_CSP);
    });

    test(`${path} に COOP / COEP / CORP が付く。`, async () => {
      const response = await fetchPath(path);
      for (const [name, value] of Object.entries(EXPECTED_ISOLATION_HEADERS)) {
        assert.equal(
          response.headers.get(name),
          value,
          `${name} の値が異なる。`,
        );
      }
    });
  }

  test('Content-Security-Policy のヘッダーは 1 つだけで、共通の CSP と連結されない。', async () => {
    const response = await fetchPath('/playground/');
    const header = response.headers.get('Content-Security-Policy') ?? '';
    assert.equal(header.split('default-src').length - 1, 1);
  });
});

/**
 * Turnstile を読み込むパス (sokuto の Playground) の CSP。
 * Wasm 用の CSP に、Turnstile の配信元と、WASM モードのモデルの配信元 (Hugging Face Hub) を足したもの。
 */
const EXPECTED_TURNSTILE_CSP: Readonly<Record<string, string>> = {
  ...EXPECTED_WASM_CSP,
  'script-src':
    "'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com",
  'frame-src': "'self' https://challenges.cloudflare.com",
  'connect-src':
    "'self' https://challenges.cloudflare.com https://huggingface.co https://*.hf.co",
};

describe('Turnstile を読み込むパスの応答', () => {
  for (const path of [
    '/playground/sokuto',
    '/playground/sokuto/',
    '/playground/sokuto/?mode=live',
  ]) {
    test(`${path} の CSP は、Wasm 用の CSP に Turnstile の配信元を足したもの。`, async () => {
      const response = await fetchPath(path);
      const csp = parseCsp(response.headers.get('Content-Security-Policy'));
      assert.deepEqual(Object.fromEntries(csp), EXPECTED_TURNSTILE_CSP);
    });

    test(`${path} に共通のヘッダーと COOP / COEP / CORP が付く。`, async () => {
      const response = await fetchPath(path);
      assertCommonHeaders(response);
      for (const [name, value] of Object.entries(EXPECTED_ISOLATION_HEADERS)) {
        assert.equal(
          response.headers.get(name),
          value,
          `${name} の値が異なる。`,
        );
      }
    });
  }

  for (const path of [
    '/playground/',
    '/playground/fidelogic-vault/',
    '/playground/sokuto-foo/',
    '/playground/Sokuto/',
    '/',
  ]) {
    test(`${path} の CSP に、Turnstile の配信元を足さない。`, async () => {
      const response = await fetchPath(path);
      const header = response.headers.get('Content-Security-Policy') ?? '';
      assert.ok(!header.includes('challenges.cloudflare.com'), header);
    });

    test(`${path} の CSP に、モデルの配信元 (Hugging Face Hub) を足さない。`, async () => {
      const response = await fetchPath(path);
      const header = response.headers.get('Content-Security-Policy') ?? '';
      assert.ok(!header.includes('huggingface.co'), header);
      assert.ok(!header.includes('https://*.hf.co'), header);
    });
  }
});

describe('ライブ推論の API の応答', () => {
  /** ライブ推論を無効にした環境 (停止スイッチが無い) で API を呼ぶ。 */
  async function callApi(init: RequestInit = {}) {
    const { env, requests } = createEnv();
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/sokuto/status`, {
        headers: { Origin: ORIGIN },
        ...init,
      }),
      env,
    );
    return { response, requests };
  }

  test('API のパスは Worker が処理し、静的アセットを取りにいかない。', async () => {
    const { response, requests } = await callApi();
    assert.equal(response.status, 503);
    assert.equal(requests.length, 0);
  });

  test('API の応答にも、共通のセキュリティヘッダーと noindex が付き、キャッシュされない。', async () => {
    const { response } = await callApi();
    assertCommonHeaders(response);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(
      response.headers.get('Content-Type'),
      'application/json; charset=utf-8',
    );
  });

  test('正とするホストでも、API の応答には noindex が付く (/api/ の規則による)。', async () => {
    const { env } = createEnv();
    const response = await worker.fetch(
      new Request('https://mi-1222.com/api/sokuto/status', {
        headers: { Origin: 'https://mi-1222.com' },
      }),
      env,
    );
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  });

  test('環境変数は API の処理へ渡る (有効にして Durable Object が無ければ not_configured)。', async () => {
    const { env } = createEnv();
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/sokuto/status`, {
        headers: { Origin: ORIGIN },
      }),
      {
        ...env,
        SOKUTO_LIVE_ENABLED: 'true',
        SOKUTO_CLOUD_RUN_URL: 'https://sokuto.example.run.app',
        TURNSTILE_SITE_KEY: 'site-key',
        TURNSTILE_SECRET_KEY: 'secret',
        SOKUTO_SERVICE_ACCOUNT_KEY: '{}',
      },
    );
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'not_configured');
  });

  test('API の CSP はサイト全体の CSP (Wasm や Turnstile を許可しない)。', async () => {
    const { response } = await callApi();
    const csp = parseCsp(response.headers.get('Content-Security-Policy'));
    assert.deepEqual(Object.fromEntries(csp), EXPECTED_BASE_CSP);
  });

  test('API の外のパスは、これまでどおり静的アセットを返す。', async () => {
    const { env, requests } = createEnv();
    await worker.fetch(new Request(`${ORIGIN}/api-docs/`), env);
    assert.equal(requests.length, 1);
  });
});

describe('キャッシュの制御', () => {
  test('/_astro/ の配下は 1 年の immutable でキャッシュする。', async () => {
    const response = await fetchPath('/_astro/index.BxYz123.js', {
      headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' },
    });
    assert.equal(
      response.headers.get('Cache-Control'),
      'public, max-age=31536000, immutable',
    );
  });

  const keptPaths: readonly string[] = [
    '/',
    '/_astro',
    '/projects/_astro/index.js',
    '/demos/fidelogic-vault/0.2.0-beta.1/vault.wasm',
  ];
  for (const path of keptPaths) {
    test(`${path} は ASSETS の Cache-Control をそのまま返す。`, async () => {
      const response = await fetchPath(path, {
        headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' },
      });
      assert.equal(
        response.headers.get('Cache-Control'),
        'public, max-age=0, must-revalidate',
      );
    });
  }

  test('ASSETS が Cache-Control を返さない場合、/_astro/ の外では付け足さない。', async () => {
    const response = await fetchPath('/history');
    assert.equal(response.headers.get('Cache-Control'), null);
  });
});

describe('ASSETS の応答の引き継ぎ', () => {
  test('受け取ったリクエストを、そのまま ASSETS に渡す。', async () => {
    const { env, requests } = createEnv();
    const request = new Request(`${ORIGIN}/playground/`);
    await worker.fetch(request, env);
    assert.equal(requests.length, 1);
    assert.equal(requests[0], request);
  });

  test('本文、状態、状態の文言を保つ。', async () => {
    const response = await fetchPath('/missing', {
      body: '<h1>404</h1>',
      status: 404,
      statusText: 'Not Found',
    });
    assert.equal(response.status, 404);
    assert.equal(response.statusText, 'Not Found');
    assert.equal(await response.text(), '<h1>404</h1>');
  });

  test('エラーの応答にもセキュリティヘッダーを付ける。', async () => {
    const response = await fetchPath('/playground/missing', {
      status: 404,
      statusText: 'Not Found',
    });
    assertCommonHeaders(response);
    assert.equal(
      response.headers.get('Cross-Origin-Embedder-Policy'),
      'require-corp',
    );
  });

  test('ASSETS のほかのヘッダーを保つ。', async () => {
    const response = await fetchPath('/', {
      headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: '"abc"' },
    });
    assert.equal(
      response.headers.get('Content-Type'),
      'text/html; charset=utf-8',
    );
    assert.equal(response.headers.get('ETag'), '"abc"');
  });

  test('ASSETS が同じ名前のヘッダーを返しても、Worker の値で上書きする。', async () => {
    const response = await fetchPath('/playground/', {
      headers: {
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'none'",
        'Cross-Origin-Embedder-Policy': 'unsafe-none',
      },
    });
    assert.equal(response.headers.get('X-Frame-Options'), 'SAMEORIGIN');
    assert.deepEqual(
      Object.fromEntries(
        parseCsp(response.headers.get('Content-Security-Policy')),
      ),
      EXPECTED_WASM_CSP,
    );
    assert.equal(
      response.headers.get('Cross-Origin-Embedder-Policy'),
      'require-corp',
    );
  });
});

describe('X-Robots-Tag', () => {
  /** 正とする公開オリジン。期待値として手で書く。 */
  const CANONICAL_ORIGIN = 'https://mi-1222.com';

  /**
   * 指定したオリジンとパスを Worker に通し、`X-Robots-Tag` を返す。
   *
   * @param origin リクエストのオリジン。
   * @param path オリジンからのパス。
   * @returns `X-Robots-Tag` の値。無ければ `null`。
   */
  async function robotsTagOf(
    origin: string,
    path: string,
  ): Promise<string | null> {
    const { env } = createEnv();
    const response = await worker.fetch(new Request(`${origin}${path}`), env);
    return response.headers.get('X-Robots-Tag');
  }

  test('正とするホストのページには付けない。', async () => {
    assert.equal(await robotsTagOf(CANONICAL_ORIGIN, '/'), null);
    assert.equal(await robotsTagOf(CANONICAL_ORIGIN, '/history/'), null);
  });

  test('正とするホスト以外には noindex を付ける。', async () => {
    assert.equal(
      await robotsTagOf('https://my-portfolio.example.workers.dev', '/'),
      'noindex',
    );
    assert.equal(await robotsTagOf(ORIGIN, '/history/'), 'noindex');
  });

  test('図と配布物には、正とするホストでも付ける。', async () => {
    assert.equal(
      await robotsTagOf(CANONICAL_ORIGIN, '/diagrams/sokuto/a.html'),
      'noindex, indexifembedded',
    );
    assert.equal(
      await robotsTagOf(
        CANONICAL_ORIGIN,
        '/demos/fidelogic-vault/x/vault.wasm',
      ),
      'noindex',
    );
  });
});

describe('テキストの文字コード', () => {
  test('charset の無い text/plain の応答に、utf-8 を補う。', async () => {
    const response = await fetchPath('/llms.txt', {
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(
      response.headers.get('Content-Type'),
      'text/plain; charset=utf-8',
    );
  });
});

describe('Durable Object の接続', () => {
  /** `wrangler.jsonc` の本文。コメントを含むため、文字列のまま検査する。 */
  const wranglerConfig = readFileSync(
    new URL('../wrangler.jsonc', import.meta.url),
    'utf8',
  );

  test('SokutoGuard を Worker から export している。', () => {
    assert.equal(typeof SokutoGuard, 'function');
    assert.equal(SokutoGuard.name, 'SokutoGuard');
  });

  test('wrangler.jsonc の binding、マイグレーション、停止スイッチの値の形式が、Worker の期待と一致する。', () => {
    assert.match(
      wranglerConfig,
      /"bindings":\s*\[\{\s*"name":\s*"SOKUTO_GUARD",\s*"class_name":\s*"SokutoGuard"\s*\}\]/u,
    );
    assert.match(
      wranglerConfig,
      /"new_sqlite_classes":\s*\[\s*"SokutoGuard"\s*\]/u,
    );
    assert.match(wranglerConfig, /"SOKUTO_LIVE_ENABLED":\s*"(?:true|false)"/u);
  });
});
