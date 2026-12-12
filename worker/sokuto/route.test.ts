/**
 * API のパスの判定と、Origin の検査のテスト。
 *
 * 期待値は、「`/api/sokuto/` の配下だけを扱い、メソッドは API ごとに 1 つに限り、
 * 状態を変える要求は同一オリジンからだけ受け付ける」という役割から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { isOriginAllowed, matchSokutoRoute } from './route';

describe('matchSokutoRoute', () => {
  const cases: {
    name: string;
    method: string;
    path: string;
    expected: unknown;
  }[] = [
    {
      name: 'status の GET',
      method: 'GET',
      path: '/api/sokuto/status',
      expected: { kind: 'match', endpoint: 'status' },
    },
    {
      name: 'warmup の POST',
      method: 'POST',
      path: '/api/sokuto/warmup',
      expected: { kind: 'match', endpoint: 'warmup' },
    },
    {
      name: 'judge の POST',
      method: 'POST',
      path: '/api/sokuto/judge',
      expected: { kind: 'match', endpoint: 'judge' },
    },
    {
      name: 'status の POST は許可しない',
      method: 'POST',
      path: '/api/sokuto/status',
      expected: { kind: 'method_not_allowed', allow: 'GET' },
    },
    {
      name: 'warmup の GET は許可しない',
      method: 'GET',
      path: '/api/sokuto/warmup',
      expected: { kind: 'method_not_allowed', allow: 'POST' },
    },
    {
      name: 'judge の PUT は許可しない',
      method: 'PUT',
      path: '/api/sokuto/judge',
      expected: { kind: 'method_not_allowed', allow: 'POST' },
    },
    {
      name: 'OPTIONS は許可しない (CORS を受け付けない)',
      method: 'OPTIONS',
      path: '/api/sokuto/judge',
      expected: { kind: 'method_not_allowed', allow: 'POST' },
    },
    {
      name: 'status の HEAD は許可しない',
      method: 'HEAD',
      path: '/api/sokuto/status',
      expected: { kind: 'method_not_allowed', allow: 'GET' },
    },
    {
      name: '中継しない API (metrics)',
      method: 'GET',
      path: '/api/sokuto/metrics',
      expected: { kind: 'not_found' },
    },
    {
      name: '中継しない API (dag)',
      method: 'POST',
      path: '/api/sokuto/v1/systemone/dag',
      expected: { kind: 'not_found' },
    },
    {
      name: 'ルート自身',
      method: 'GET',
      path: '/api/sokuto',
      expected: { kind: 'not_found' },
    },
    {
      name: 'ルートの末尾のスラッシュ',
      method: 'GET',
      path: '/api/sokuto/',
      expected: { kind: 'not_found' },
    },
    {
      name: '末尾のスラッシュ付きの status',
      method: 'GET',
      path: '/api/sokuto/status/',
      expected: { kind: 'not_found' },
    },
    {
      name: '大文字のパスは別のパス',
      method: 'GET',
      path: '/api/sokuto/Status',
      expected: { kind: 'not_found' },
    },
    {
      name: '接頭辞だけ一致する別のパスは扱わない',
      method: 'GET',
      path: '/api/sokutox/status',
      expected: null,
    },
    {
      name: '別の API は扱わない',
      method: 'GET',
      path: '/api/other',
      expected: null,
    },
    {
      name: 'ページのパスは扱わない',
      method: 'GET',
      path: '/playground/sokuto/',
      expected: null,
    },
    { name: 'ルートは扱わない', method: 'GET', path: '/', expected: null },
  ];
  for (const { name, method, path, expected } of cases) {
    test(`${name}。`, () => {
      assert.deepEqual(matchSokutoRoute(method, path), expected);
    });
  }
});

describe('isOriginAllowed', () => {
  const url = 'https://mi-1222.com/api/sokuto/judge';
  const make = (method: string, origin?: string) =>
    new Request(url, {
      method,
      headers: origin === undefined ? {} : { Origin: origin },
    });

  const cases: {
    name: string;
    method: string;
    origin?: string;
    expected: boolean;
  }[] = [
    {
      name: 'POST: 同じオリジン',
      method: 'POST',
      origin: 'https://mi-1222.com',
      expected: true,
    },
    { name: 'POST: Origin が無い', method: 'POST', expected: false },
    {
      name: 'POST: 別のホスト',
      method: 'POST',
      origin: 'https://evil.example',
      expected: false,
    },
    {
      name: 'POST: ホストが前方一致するだけ',
      method: 'POST',
      origin: 'https://mi-1222.com.evil.example',
      expected: false,
    },
    {
      name: 'POST: サブドメイン',
      method: 'POST',
      origin: 'https://www.mi-1222.com',
      expected: false,
    },
    {
      name: 'POST: スキームが違う',
      method: 'POST',
      origin: 'http://mi-1222.com',
      expected: false,
    },
    {
      name: 'POST: ポートが違う',
      method: 'POST',
      origin: 'https://mi-1222.com:8443',
      expected: false,
    },
    {
      name: 'POST: Origin が null (サンドボックス化した文書など)',
      method: 'POST',
      origin: 'null',
      expected: false,
    },
    {
      name: 'POST: 末尾にパスがある (Origin の形でない)',
      method: 'POST',
      origin: 'https://mi-1222.com/',
      expected: false,
    },
    {
      name: 'GET: Origin が無い (同一オリジンの GET は付けない)',
      method: 'GET',
      expected: true,
    },
    {
      name: 'GET: 同じオリジン',
      method: 'GET',
      origin: 'https://mi-1222.com',
      expected: true,
    },
    {
      name: 'GET: 別のホスト',
      method: 'GET',
      origin: 'https://evil.example',
      expected: false,
    },
    {
      name: 'GET: Origin が null',
      method: 'GET',
      origin: 'null',
      expected: false,
    },
  ];
  for (const { name, method, origin, expected } of cases) {
    test(`${name}。`, () => {
      assert.equal(isOriginAllowed(make(method, origin)), expected);
    });
  }

  test('localhost の開発サーバーでは、そのオリジンだけを許す。', () => {
    const request = new Request('http://localhost:8787/api/sokuto/judge', {
      method: 'POST',
      headers: { Origin: 'http://localhost:8787' },
    });
    assert.equal(isOriginAllowed(request), true);
    const other = new Request('http://localhost:8787/api/sokuto/judge', {
      method: 'POST',
      headers: { Origin: 'http://localhost:9999' },
    });
    assert.equal(isOriginAllowed(other), false);
  });
});
