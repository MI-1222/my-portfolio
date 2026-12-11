/**
 * robots.txt の本文 (`robotsTxt.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildRobotsTxt } from './robotsTxt';

describe('buildRobotsTxt', () => {
  test('すべてのクロールを許可し、sitemap の絶対 URL を示す。', () => {
    assert.equal(
      buildRobotsTxt('https://example.com/sitemap-index.xml'),
      'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap-index.xml\n',
    );
  });

  test('Disallow を含めない。', () => {
    assert.equal(
      buildRobotsTxt('https://example.com/sitemap-index.xml').includes(
        'Disallow',
      ),
      false,
    );
  });
});
