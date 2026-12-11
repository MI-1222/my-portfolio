/**
 * 正規の URL の組み立て (`pageUrl.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { toAbsoluteUrl, toCanonicalPath, toCanonicalUrl } from './pageUrl';

const ORIGIN = 'https://example.com';

describe('toCanonicalPath', () => {
  test('ルートはそのまま返す。', () => {
    assert.equal(toCanonicalPath('/'), '/');
  });

  test('末尾にスラッシュの無いページのパスに、スラッシュを足す。', () => {
    assert.equal(toCanonicalPath('/history'), '/history/');
    assert.equal(
      toCanonicalPath('/playground/fidelogic-vault'),
      '/playground/fidelogic-vault/',
    );
  });

  test('末尾にスラッシュの付いたパスは変えない。', () => {
    assert.equal(toCanonicalPath('/projects/sokuto/'), '/projects/sokuto/');
  });

  test('スラッグに `.` を含むページも、スラッシュを足す。', () => {
    assert.equal(toCanonicalPath('/projects/v1.2'), '/projects/v1.2/');
  });

  test('先頭にスラッシュの無いパスは、スラッシュを補う。', () => {
    assert.equal(toCanonicalPath('history'), '/history/');
    assert.equal(toCanonicalPath(''), '/');
  });
});

describe('toAbsoluteUrl', () => {
  test('オリジンの末尾のスラッシュの有無によらず、同じ URL になる。', () => {
    assert.equal(
      toAbsoluteUrl('/og-image.jpg', ORIGIN),
      'https://example.com/og-image.jpg',
    );
    assert.equal(
      toAbsoluteUrl('/og-image.jpg', `${ORIGIN}/`),
      'https://example.com/og-image.jpg',
    );
  });
});

describe('toCanonicalUrl', () => {
  test('ページのパスを、末尾にスラッシュの付いた絶対 URL にする。', () => {
    assert.equal(toCanonicalUrl('/', ORIGIN), 'https://example.com/');
    assert.equal(
      toCanonicalUrl('/history', ORIGIN),
      'https://example.com/history/',
    );
  });
});
