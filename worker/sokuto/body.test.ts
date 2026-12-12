/**
 * 本文の読み取りの上限のテスト。
 *
 * 期待値は、「上限を超える本文は、読み切る前に打ち切る」という役割から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readBodyLimited } from './body';

/** チャンクに分けた本文を持つリクエストを作る。`Content-Length` は付けない。 */
function chunkedRequest(chunks: Uint8Array[]): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Request('https://example.com/', {
    method: 'POST',
    body: stream,
    // @ts-expect-error Node の fetch が要求するオプション。
    duplex: 'half',
  });
}

describe('readBodyLimited', () => {
  test('上限以下の本文は、文字列として返す。', async () => {
    const request = new Request('https://example.com/', {
      method: 'POST',
      body: 'こんにちは',
    });
    assert.deepEqual(await readBodyLimited(request, 100), {
      ok: true,
      text: 'こんにちは',
    });
  });

  test('本文が無ければ、空の文字列を返す。', async () => {
    const request = new Request('https://example.com/', { method: 'POST' });
    assert.deepEqual(await readBodyLimited(request, 100), {
      ok: true,
      text: '',
    });
  });

  test('ちょうど上限のバイト数なら通り、1 バイト超えれば打ち切る。', async () => {
    const make = (size: number) =>
      new Request('https://example.com/', {
        method: 'POST',
        body: 'a'.repeat(size),
      });
    assert.equal((await readBodyLimited(make(16), 16)).ok, true);
    assert.deepEqual(await readBodyLimited(make(17), 16), { ok: false });
  });

  test('Content-Length がちょうど上限なら通り、1 超えれば本文を読まずに断る。', async () => {
    const make = (length: number) =>
      new Request('https://example.com/', {
        method: 'POST',
        headers: { 'Content-Length': String(length) },
        body: 'a'.repeat(16),
      });
    assert.equal((await readBodyLimited(make(16), 16)).ok, true);
    const over = make(17);
    assert.deepEqual(await readBodyLimited(over, 16), { ok: false });
    assert.equal(over.bodyUsed, false);
  });

  test('上限は文字数ではなくバイト数で数える (日本語は 1 文字 3 バイト)。', async () => {
    const make = (text: string) =>
      new Request('https://example.com/', { method: 'POST', body: text });
    assert.equal((await readBodyLimited(make('あ'.repeat(5)), 15)).ok, true);
    assert.equal((await readBodyLimited(make('あ'.repeat(6)), 15)).ok, false);
  });

  test('Content-Length が上限を超えていれば、本文を読まずに打ち切る。', async () => {
    const request = new Request('https://example.com/', {
      method: 'POST',
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      }),
      headers: { 'Content-Length': '1000' },
      // @ts-expect-error Node の fetch が要求するオプション。
      duplex: 'half',
    });
    assert.deepEqual(await readBodyLimited(request, 16), { ok: false });
    assert.equal(request.bodyUsed, false);
  });

  test('Content-Length が無くても、チャンクの合計が上限を超えた時点で打ち切る。', async () => {
    const chunk = new Uint8Array(10).fill(97);
    assert.deepEqual(
      await readBodyLimited(chunkedRequest([chunk, chunk]), 16),
      { ok: false },
    );
    assert.equal(
      (
        await readBodyLimited(
          chunkedRequest([chunk, new Uint8Array(6).fill(97)]),
          16,
        )
      ).ok,
      true,
    );
  });

  test('チャンクの境目で多バイト文字が分かれても、正しく復号する。', async () => {
    const bytes = new TextEncoder().encode('あいう');
    const result = await readBodyLimited(
      chunkedRequest([bytes.slice(0, 4), bytes.slice(4)]),
      100,
    );
    assert.deepEqual(result, { ok: true, text: 'あいう' });
  });

  test('異常系: Content-Length が数値でなければ、ヘッダーを無視して実際の長さで判定する。', async () => {
    const make = (size: number) =>
      new Request('https://example.com/', {
        method: 'POST',
        body: 'a'.repeat(size),
        headers: { 'Content-Length': 'abc' },
      });
    assert.equal((await readBodyLimited(make(3), 100)).ok, true);
    assert.deepEqual(await readBodyLimited(make(101), 100), { ok: false });
  });

  test('終わらないストリームでも、上限を超えた時点で打ち切り、読み取りを取り消す。', async () => {
    let cancelled = false;
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(10).fill(97));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request('https://example.com/', {
      method: 'POST',
      body: stream,
      // @ts-expect-error Node の fetch が要求するオプション。
      duplex: 'half',
    });
    assert.deepEqual(await readBodyLimited(request, 16), { ok: false });
    assert.equal(cancelled, true);
    assert.ok(pulls < 10, `${pulls} 回読んだ。`);
  });
});
