/**
 * `X-Robots-Tag` の値の判定 (`robotsTag.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { resolveRobotsTag } from './robotsTag';

const HOST = 'example.com';

/**
 * 判定の結果を、URL の文字列から求める。
 *
 * @param href 判定する URL。
 * @returns `resolveRobotsTag` の結果。
 */
function resolve(href: string): string | null {
  return resolveRobotsTag(new URL(href), HOST);
}

describe('resolveRobotsTag', () => {
  test('正とするホストのページには付けない。', () => {
    assert.equal(resolve('https://example.com/'), null);
    assert.equal(resolve('https://example.com/history/'), null);
    assert.equal(
      resolve('https://example.com/playground/fidelogic-vault/'),
      null,
    );
    assert.equal(resolve('https://example.com/og-image.jpg'), null);
  });

  test('正とするホスト以外には、パスによらず noindex を付ける。', () => {
    assert.equal(resolve('https://portfolio.example.workers.dev/'), 'noindex');
    assert.equal(resolve('https://www.example.com/history/'), 'noindex');
    assert.equal(resolve('http://localhost:8787/diagrams/a/b.html'), 'noindex');
  });

  test('図には、埋め込み先でだけ評価させる値を付ける。', () => {
    assert.equal(
      resolve('https://example.com/diagrams/sokuto/coarse-to-fine.html'),
      'noindex, indexifembedded',
    );
    // `auto-trailing-slash` により、.html の URL は拡張子の無い URL へ転送され、そこで 200 を返す。
    assert.equal(
      resolve('https://example.com/diagrams/sokuto/coarse-to-fine'),
      'noindex, indexifembedded',
    );
  });

  test('配布物には noindex を付ける。', () => {
    assert.equal(
      resolve(
        'https://example.com/demos/fidelogic-vault/0.2.0-beta.1/vault.wasm',
      ),
      'noindex',
    );
  });

  test('ライブ推論の API の応答には noindex を付ける。', () => {
    assert.equal(resolve('https://example.com/api/sokuto/status'), 'noindex');
  });

  test('接頭辞が一致するだけの別のパスには付けない。', () => {
    assert.equal(resolve('https://example.com/api'), null);
    assert.equal(resolve('https://example.com/api-docs/'), null);
    assert.equal(resolve('https://example.com/diagrams-index/'), null);
    assert.equal(resolve('https://example.com/demos'), null);
  });
});
