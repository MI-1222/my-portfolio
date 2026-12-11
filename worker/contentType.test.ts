/**
 * `Content-Type` の補正 (`contentType.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { withTextCharset } from './contentType';

describe('withTextCharset', () => {
  test('charset の無い text/plain に utf-8 を補う。', () => {
    assert.equal(withTextCharset('text/plain'), 'text/plain; charset=utf-8');
    assert.equal(withTextCharset('Text/Plain'), 'Text/Plain; charset=utf-8');
  });

  test('charset の付いた値は変えない。', () => {
    assert.equal(
      withTextCharset('text/plain; charset=utf-8'),
      'text/plain; charset=utf-8',
    );
    assert.equal(
      withTextCharset('text/plain;Charset=Shift_JIS'),
      'text/plain;Charset=Shift_JIS',
    );
  });

  test('text/plain 以外の MIME タイプは変えない。', () => {
    assert.equal(withTextCharset('text/html'), 'text/html');
    assert.equal(withTextCharset('application/xml'), 'application/xml');
    assert.equal(withTextCharset('application/wasm'), 'application/wasm');
  });

  test('Content-Type が無ければ null を返す。', () => {
    assert.equal(withTextCharset(null), null);
  });
});
