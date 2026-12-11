/**
 * sitemap から noindex のページを外す判定 (`sitemapFilter.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  builtHtmlPath,
  createSitemapFilter,
  hasNoindexMeta,
} from './sitemapFilter';

describe('hasNoindexMeta', () => {
  test('noindex の robots の meta を検出する。', () => {
    assert.equal(
      hasNoindexMeta('<head><meta name="robots" content="noindex"></head>'),
      true,
    );
  });

  test('属性の順序、引用符、大文字小文字、複数の指示によらず検出する。', () => {
    assert.equal(
      hasNoindexMeta("<meta content='NOINDEX, nofollow' NAME='Robots' />"),
      true,
    );
    assert.equal(hasNoindexMeta('<meta name="robots" content="none">'), true);
  });

  test('ほかの meta や、noindex を含まない robots の meta では検出しない。', () => {
    assert.equal(
      hasNoindexMeta(
        '<meta name="description" content="noindex という語を含む説明"><meta name="robots" content="index, follow">',
      ),
      false,
    );
    assert.equal(hasNoindexMeta('<p>noindex</p>'), false);
  });
});

describe('builtHtmlPath', () => {
  test('ディレクトリ形式の出力のパスにする。', () => {
    assert.equal(builtHtmlPath('https://example.com/'), 'index.html');
    assert.equal(
      builtHtmlPath('https://example.com/projects/a/'),
      'projects/a/index.html',
    );
    assert.equal(
      builtHtmlPath('https://example.com/history'),
      'history/index.html',
    );
  });
});

describe('createSitemapFilter', () => {
  const outDirectory = mkdtempSync(join(tmpdir(), 'sitemap-filter-'));
  after(() => rmSync(outDirectory, { recursive: true, force: true }));

  writeFileSync(join(outDirectory, 'index.html'), '<meta name="description">');
  mkdirSync(join(outDirectory, 'wip'));
  writeFileSync(
    join(outDirectory, 'wip', 'index.html'),
    '<meta name="robots" content="noindex">',
  );
  const filter = createSitemapFilter(pathToFileURL(`${outDirectory}/`));

  test('noindex のページだけを外す。', () => {
    assert.equal(filter('https://example.com/'), true);
    assert.equal(filter('https://example.com/wip/'), false);
  });

  test('HTML が見つからなければ、例外を投げる。', () => {
    assert.throws(
      () => filter('https://example.com/missing/'),
      /読めませんでした/,
    );
  });
});
