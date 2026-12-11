/**
 * 構造化データ (`structuredData.ts`) の組み立てと埋め込み用の直列化のテスト。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  buildBreadcrumbJsonLd,
  buildPersonJsonLd,
  buildTechArticleJsonLd,
  buildWebSiteJsonLd,
  personId,
  serializeJsonLd,
  websiteId,
} from './structuredData';

const ORIGIN = 'https://example.com';

describe('personId と websiteId', () => {
  test('オリジンから、フラグメント付きの識別子を作る。', () => {
    assert.equal(personId(ORIGIN), 'https://example.com/#person');
    assert.equal(personId(`${ORIGIN}/`), 'https://example.com/#person');
    assert.equal(websiteId(ORIGIN), 'https://example.com/#website');
    assert.equal(websiteId(`${ORIGIN}/`), 'https://example.com/#website');
  });
});

describe('buildPersonJsonLd', () => {
  test('名前、トップの URL、外部のプロフィールを持つ。', () => {
    assert.deepEqual(
      buildPersonJsonLd({
        origin: ORIGIN,
        name: 'handle',
        sameAs: ['https://github.com/handle'],
      }),
      {
        '@context': 'https://schema.org',
        '@type': 'Person',
        '@id': 'https://example.com/#person',
        name: 'handle',
        url: 'https://example.com/',
        sameAs: ['https://github.com/handle'],
      },
    );
  });
});

describe('buildWebSiteJsonLd', () => {
  test('発行者として、サイトの持ち主の識別子を参照する。', () => {
    assert.deepEqual(
      buildWebSiteJsonLd({
        origin: ORIGIN,
        name: 'site',
        description: '説明',
        inLanguage: 'ja',
      }),
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': 'https://example.com/#website',
        name: 'site',
        description: '説明',
        url: 'https://example.com/',
        inLanguage: 'ja',
        publisher: { '@id': 'https://example.com/#person' },
      },
    );
  });
});

describe('buildTechArticleJsonLd', () => {
  const baseInput = {
    origin: ORIGIN,
    url: 'https://example.com/projects/a/',
    headline: '見出し',
    description: '要約',
    datePublished: new Date('2026-10-31'),
    image: 'https://example.com/og-image.jpg',
    keywords: ['Rust', 'Wasm'],
    inLanguage: 'ja',
    authorName: 'handle',
  };

  test('日付を ISO 8601 で出力し、著者とサイトを参照する。', () => {
    assert.deepEqual(
      buildTechArticleJsonLd({
        ...baseInput,
        dateModified: new Date('2026-12-05'),
      }),
      {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: '見出し',
        description: '要約',
        url: 'https://example.com/projects/a/',
        mainEntityOfPage: 'https://example.com/projects/a/',
        image: 'https://example.com/og-image.jpg',
        datePublished: '2026-10-31T00:00:00.000Z',
        dateModified: '2026-12-05T00:00:00.000Z',
        keywords: ['Rust', 'Wasm'],
        inLanguage: 'ja',
        author: {
          '@type': 'Person',
          '@id': 'https://example.com/#person',
          name: 'handle',
          url: 'https://example.com/',
        },
        isPartOf: {
          '@type': 'WebSite',
          '@id': 'https://example.com/#website',
          url: 'https://example.com/',
        },
      },
    );
  });

  test('最終更新日とキーワードが無ければ、その項目を出力しない。', () => {
    const node = buildTechArticleJsonLd({ ...baseInput, keywords: [] });
    assert.equal('dateModified' in node, false);
    assert.equal('keywords' in node, false);
  });
});

describe('buildBreadcrumbJsonLd', () => {
  test('項目に 1 から順に位置を振る。', () => {
    assert.deepEqual(
      buildBreadcrumbJsonLd([
        { name: 'Home', url: 'https://example.com/' },
        { name: '記事', url: 'https://example.com/projects/a/' },
      ]).itemListElement,
      [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://example.com/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: '記事',
          item: 'https://example.com/projects/a/',
        },
      ],
    );
  });
});

describe('serializeJsonLd', () => {
  test('ノードが 1 つなら単体、複数なら配列として出力する。', () => {
    assert.equal(serializeJsonLd([{ a: 1 }]), '{"a":1}');
    assert.equal(serializeJsonLd([{ a: 1 }, { b: 2 }]), '[{"a":1},{"b":2}]');
  });

  test('script 要素を閉じうる文字を、エスケープして出力する。', () => {
    const serialized = serializeJsonLd([{ text: '</script><b>&\u2028\u2029' }]);
    assert.equal(
      serialized,
      '{"text":"\\u003c/script\\u003e\\u003cb\\u003e\\u0026\\u2028\\u2029"}',
    );
    assert.equal(serialized.includes('<'), false);
    assert.deepEqual(JSON.parse(serialized), {
      text: '</script><b>&\u2028\u2029',
    });
  });
});
