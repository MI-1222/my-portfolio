/**
 * Cloud Run の応答と、API のエラーの対応のテスト。
 *
 * 期待値の方針: API の 429 は「こちらの回数の上限」だけを表す。Cloud Run の 429 (インスタンスの不足など) は、
 * 画面が上限と取り違えないよう、503 にする。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiErrorForUpstream,
  errorResponse,
  UPSTREAM_RETRY_AFTER_SECONDS,
} from './upstream';

describe('apiErrorForUpstream', () => {
  const cases: {
    upstream: number;
    status: number;
    code: string;
    unavailable: boolean;
  }[] = [
    { upstream: 400, status: 422, code: 'rejected_input', unavailable: false },
    { upstream: 422, status: 422, code: 'rejected_input', unavailable: false },
    { upstream: 413, status: 413, code: 'input_too_large', unavailable: false },
    { upstream: 401, status: 502, code: 'upstream_auth', unavailable: false },
    { upstream: 403, status: 502, code: 'upstream_auth', unavailable: false },
    { upstream: 404, status: 502, code: 'upstream_error', unavailable: false },
    { upstream: 405, status: 502, code: 'upstream_error', unavailable: false },
    {
      upstream: 408,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
    {
      upstream: 429,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
    {
      upstream: 500,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
    {
      upstream: 502,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
    {
      upstream: 503,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
    {
      upstream: 504,
      status: 503,
      code: 'upstream_unavailable',
      unavailable: true,
    },
  ];
  for (const { upstream, status, code, unavailable } of cases) {
    test(`Cloud Run の ${upstream} は、API の ${status} (${code}) になる。`, () => {
      const error = apiErrorForUpstream(upstream);
      assert.equal(error.status, status);
      assert.equal(error.code, code);
      assert.equal(error.unavailable, unavailable);
      assert.equal(
        error.retryAfterSeconds,
        unavailable ? UPSTREAM_RETRY_AFTER_SECONDS : undefined,
      );
    });
  }

  test('Retry-After の秒数は 5 秒に固定する。', () => {
    assert.equal(UPSTREAM_RETRY_AFTER_SECONDS, 5);
    assert.equal(apiErrorForUpstream(503).retryAfterSeconds, 5);
    assert.equal(apiErrorForUpstream(undefined).retryAfterSeconds, 5);
  });

  test('Cloud Run の 429 を、API の 429 にしない。', () => {
    assert.notEqual(apiErrorForUpstream(429).status, 429);
  });

  test('通信の失敗 (状態なし) は、503 の upstream_unavailable。', () => {
    const error = apiErrorForUpstream(undefined);
    assert.equal(error.status, 503);
    assert.equal(error.code, 'upstream_unavailable');
    assert.equal(error.unavailable, true);
  });
});

describe('errorResponse', () => {
  test('エラーの JSON を、キャッシュさせずに返す。', async () => {
    const response = errorResponse(403, 'forbidden_origin', '拒否しました。');
    assert.equal(response.status, 403);
    assert.equal(
      response.headers.get('Content-Type'),
      'application/json; charset=utf-8',
    );
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Retry-After'), null);
    assert.deepEqual(await response.json(), {
      error: { code: 'forbidden_origin', message: '拒否しました。' },
    });
  });

  test('待ち時間を渡すと、Retry-After を整数の秒で付ける。', () => {
    assert.equal(
      errorResponse(503, 'x', 'm', { retryAfterSeconds: 5 }).headers.get(
        'Retry-After',
      ),
      '5',
    );
    assert.equal(
      errorResponse(429, 'x', 'm', { retryAfterSeconds: 4.2 }).headers.get(
        'Retry-After',
      ),
      '5',
    );
    assert.equal(
      errorResponse(429, 'x', 'm', { retryAfterSeconds: 0 }).headers.get(
        'Retry-After',
      ),
      '1',
    );
  });

  test('追加のヘッダーを付けられる。', () => {
    const response = errorResponse(405, 'method_not_allowed', 'm', {
      headers: { Allow: 'GET' },
    });
    assert.equal(response.headers.get('Allow'), 'GET');
  });
});
