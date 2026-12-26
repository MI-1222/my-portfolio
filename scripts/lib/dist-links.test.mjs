/**
 * `dist/` のリンク検査の純粋な関数 (`scripts/lib/dist-links.mjs`) のテスト。
 *
 * 期待値は、HTML の属性の仕様と、Workers Static Assets の `auto-trailing-slash` の解決から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  candidateFiles,
  decodeHtmlEntities,
  extractAnchorNames,
  extractReferences,
  findBrokenLinks,
  pageUrlPath,
  resolveInternalReference,
} from './dist-links.mjs';

describe('decodeHtmlEntities', () => {
  test('名前付きの文字参照を復元する。', () => {
    assert.equal(
      decodeHtmlEntities('a&amp;b&lt;c&gt;d&quot;e&apos;f'),
      'a&b<c>d"e\'f',
    );
  });

  test('10 進と 16 進の数値文字参照を復元する。', () => {
    assert.equal(decodeHtmlEntities('&#39;&#x27;&#X41;'), "''A");
  });

  test('範囲外、0、サロゲートの数値文字参照は U+FFFD に置き換える。', () => {
    assert.equal(
      decodeHtmlEntities('&#x110000;&#0;&#xD800;'),
      '\uFFFD\uFFFD\uFFFD',
    );
  });

  test('`&amp;` の復元を二重に行わない。', () => {
    assert.equal(decodeHtmlEntities('&amp;lt;'), '&lt;');
  });

  test('文字参照の無い文字列はそのまま返す。', () => {
    assert.equal(decodeHtmlEntities('/projects/sokuto'), '/projects/sokuto');
  });
});

describe('extractReferences', () => {
  test('`href`、`src`、`poster` の値を出現順に返す。', () => {
    const html =
      '<a href="/a">x</a><img src="/b.png"><video poster="/c.jpg"></video>';
    assert.deepEqual(extractReferences(html), ['/a', '/b.png', '/c.jpg']);
  });

  test('単一引用符の属性値も返す。', () => {
    assert.deepEqual(extractReferences("<a href='/a'>x</a>"), ['/a']);
  });

  test('属性名の大文字・小文字と `=` の前後の空白を問わない。', () => {
    assert.deepEqual(extractReferences('<a HREF = "/a">x</a>'), ['/a']);
  });

  test('`srcset` は候補ごとに URL の部分だけを返す。', () => {
    const html = '<img srcset="/s.png 1x, /l.png 2x">';
    assert.deepEqual(extractReferences(html), ['/s.png', '/l.png']);
  });

  test('`srcset` の URL の中のカンマでは候補を分けない。', () => {
    const html = '<img srcset="data:image/png;base64,AAA 1x, /l.png 2x">';
    assert.deepEqual(extractReferences(html), [
      'data:image/png;base64,AAA',
      '/l.png',
    ]);
  });

  test('`srcset` の候補の末尾のカンマは URL に含めない。', () => {
    assert.deepEqual(extractReferences('<img srcset="/s.png, /l.png 2x">'), [
      '/s.png',
      '/l.png',
    ]);
  });

  test('Astro の Island が読むスクリプトの属性の値を返す。', () => {
    const html =
      '<astro-island component-url="/_astro/A.js" renderer-url="/_astro/client.js"' +
      ' before-hydration-url="/_astro/before.js"></astro-island>';
    assert.deepEqual(extractReferences(html), [
      '/_astro/A.js',
      '/_astro/client.js',
      '/_astro/before.js',
    ]);
  });

  test('引用符の無い属性値も返す。', () => {
    assert.deepEqual(extractReferences('<a href=/a>x</a>'), ['/a']);
  });

  test('引用符で囲まれた属性値の中の属性風の文字列は返さない。', () => {
    assert.deepEqual(
      extractReferences('<a title="x href=/y" href="/z">x</a>'),
      ['/z'],
    );
  });

  test('値の無い属性の後の属性も返す。', () => {
    assert.deepEqual(extractReferences('<script async src="/a.js"></script>'), [
      '/a.js',
    ]);
  });

  test('値の文字参照を復元する。', () => {
    assert.deepEqual(extractReferences('<a href="/a?x=1&amp;y=2">x</a>'), [
      '/a?x=1&y=2',
    ]);
  });

  test('空の値は返さない。', () => {
    assert.deepEqual(extractReferences('<a href="">x</a>'), []);
  });

  test('`data-href` などの別の属性は返さない。', () => {
    assert.deepEqual(extractReferences('<a data-href="/a">x</a>'), []);
  });

  test('`<script>` と `<style>` の本文と HTML のコメントの中の文字列は返さない。', () => {
    const html =
      '<script>const t = \'<a href="/in-script">x</a>\';</script>' +
      '<style>.a::after { content: \'<img src="/in-style.png">\'; }</style>' +
      '<!-- <a href="/in-comment">x</a> -->';
    assert.deepEqual(extractReferences(html), []);
  });

  test('`<script>` の開始タグの `src` は返す。', () => {
    assert.deepEqual(extractReferences('<script src="/a.js"></script>'), [
      '/a.js',
    ]);
  });

  test('`<script>` の開始タグの属性値に `>` があっても本文を読み飛ばす。', () => {
    const html =
      '<script data-x="a > b">const t = \'<a href="/in-script">\';</script>' +
      '<a href="/after">x</a>';
    assert.deepEqual(extractReferences(html), ['/after']);
  });

  test('属性値の中の `<!--` でコメントを始めない。', () => {
    const html = '<a title="<!--" href="/a">x</a><a href="/b">y</a><!-- -->';
    assert.deepEqual(extractReferences(html), ['/a', '/b']);
  });

  test('属性値の中の `>` でタグを打ち切らない。', () => {
    assert.deepEqual(extractReferences('<a title="a > b" href="/a">x</a>'), [
      '/a',
    ]);
  });

  test('文字参照で書かれた本文中の属性風の文字列は返さない。', () => {
    assert.deepEqual(
      extractReferences('<code>&lt;a href=&quot;/a&quot;&gt;</code>'),
      [],
    );
  });
});

describe('extractAnchorNames', () => {
  test('`id` と `<a>` の `name` の値を集める。', () => {
    const html = '<h2 id="works">x</h2><a name="top"></a>';
    assert.deepEqual(extractAnchorNames(html), new Set(['works', 'top']));
  });

  test('`<a>` 以外の `name` は集めない。', () => {
    const html =
      '<meta name="description" content="x"><iframe name="frame"></iframe>';
    assert.deepEqual(extractAnchorNames(html), new Set());
  });

  test('`<script>` の本文の中の `id` は集めない。', () => {
    const html = '<script>const t = \'<div id="in-script">\';</script>';
    assert.deepEqual(extractAnchorNames(html), new Set());
  });

  test('値の文字参照を復元する。', () => {
    assert.deepEqual(
      extractAnchorNames('<h2 id="a&amp;b">x</h2>'),
      new Set(['a&b']),
    );
  });

  test('`data-id` などの別の属性は集めない。', () => {
    assert.deepEqual(extractAnchorNames('<div data-id="x"></div>'), new Set());
  });
});

describe('pageUrlPath', () => {
  test('ルートの `index.html` は `/` になる。', () => {
    assert.equal(pageUrlPath('index.html'), '/');
  });

  test('サブディレクトリの `index.html` は末尾が `/` のパスになる。', () => {
    assert.equal(
      pageUrlPath('projects/sokuto/index.html'),
      '/projects/sokuto/',
    );
  });

  test('`index.html` 以外の HTML はファイル名のパスになる。', () => {
    assert.equal(
      pageUrlPath('diagrams/sokuto/coarse-to-fine.html'),
      '/diagrams/sokuto/coarse-to-fine.html',
    );
  });
});

describe('resolveInternalReference', () => {
  test('絶対パスを解決し、クエリを除く。', () => {
    assert.deepEqual(
      resolveInternalReference('/diagrams/a.html?embed=1', '/projects/x/'),
      { pathname: '/diagrams/a.html', fragment: '' },
    );
  });

  test('相対パスを参照元のページを基準に解決する。', () => {
    assert.deepEqual(resolveInternalReference('../y', '/projects/x/'), {
      pathname: '/projects/y',
      fragment: '',
    });
  });

  test('フラグメントだけの参照は参照元のページを指す。', () => {
    assert.deepEqual(resolveInternalReference('#works', '/'), {
      pathname: '/',
      fragment: 'works',
    });
  });

  test('日本語のフラグメントを復元して返す。', () => {
    assert.deepEqual(resolveInternalReference('#01--なぜ作ったか', '/a/'), {
      pathname: '/a/',
      fragment: '01--なぜ作ったか',
    });
  });

  test('パーセントエンコードされたパスを復元して返す。', () => {
    assert.deepEqual(resolveInternalReference('/a%20b/', '/'), {
      pathname: '/a b/',
      fragment: '',
    });
  });

  test('`#` だけの参照はフラグメントを空にする。', () => {
    assert.deepEqual(resolveInternalReference('#', '/a/'), {
      pathname: '/a/',
      fragment: '',
    });
  });

  test('別のスキームとプロトコル相対の参照は `null` を返す。', () => {
    for (const reference of [
      'https://github.com/MI-1222',
      'http://example.com/',
      'mailto:a@example.com',
      'data:image/png;base64,AA',
      'javascript:void(0)',
      '//cdn.example.com/a.js',
      ' //cdn.example.com/a.js',
      '\\\\cdn.example.com/a.js',
      '/\\cdn.example.com/a.js',
    ]) {
      assert.equal(resolveInternalReference(reference, '/'), null, reference);
    }
  });
});

describe('resolveInternalReference の異常系', () => {
  test('URL として解釈できない参照は `TypeError` を投げる。', () => {
    assert.throws(() => resolveInternalReference('http://', '/'), TypeError);
  });
});

describe('candidateFiles', () => {
  test('ルートは `index.html` だけになる。', () => {
    assert.deepEqual(candidateFiles('/'), ['index.html']);
  });

  test('末尾が `/` のパスは、ディレクトリの `index.html`、`.html` の順になる。', () => {
    assert.deepEqual(candidateFiles('/history/'), [
      'history/index.html',
      'history.html',
    ]);
  });

  test('末尾が `/` でないパスは、ファイル、`.html`、`index.html` の順になる。', () => {
    assert.deepEqual(candidateFiles('/history'), [
      'history',
      'history.html',
      'history/index.html',
    ]);
  });

  test('拡張子のあるパスも同じ順で候補を返す。', () => {
    assert.deepEqual(candidateFiles('/favicon.svg'), [
      'favicon.svg',
      'favicon.svg.html',
      'favicon.svg/index.html',
    ]);
  });
});

describe('findBrokenLinks', () => {
  /**
   * テスト用の `dist/` を作る。
   *
   * @param {Record<string, string>} htmlFiles HTML の相対パスから本文への対応。
   * @param {string[]} otherFiles HTML 以外のファイルの相対パス。
   */
  function createDist(htmlFiles, otherFiles = []) {
    const pages = new Map(Object.entries(htmlFiles));
    const files = new Set([...pages.keys(), ...otherFiles]);
    return { pages, files };
  }

  test('すべての参照が解決できれば空を返す。', () => {
    const { pages, files } = createDist(
      {
        'index.html':
          '<a href="/history/">h</a><a href="#works">w</a><section id="works"></section>' +
          '<img src="/favicon.svg"><a href="https://example.com/x">e</a>',
        'history/index.html': '<a href="/#works">w</a><a href="../">top</a>',
      },
      ['favicon.svg'],
    );
    assert.deepEqual(findBrokenLinks(pages, files), []);
  });

  test('移動先のファイルが無い参照を `missing-file` として返す。', () => {
    const { pages, files } = createDist({
      'index.html': '<a href="/projects/missing">x</a>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      {
        page: 'index.html',
        reference: '/projects/missing',
        reason: 'missing-file',
      },
    ]);
  });

  test('移動先にアンカーが無い参照を `missing-anchor` として返す。', () => {
    const { pages, files } = createDist({
      'index.html': '<a href="/history/#nope">x</a><a href="#also-nope">y</a>',
      'history/index.html': '<h2 id="yes">h</h2>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      {
        page: 'index.html',
        reference: '/history/#nope',
        reason: 'missing-anchor',
      },
      { page: 'index.html', reference: '#also-nope', reason: 'missing-anchor' },
    ]);
  });

  test('`<meta>` の `name` をアンカーの移動先とみなさない。', () => {
    const { pages, files } = createDist({
      'index.html':
        '<meta name="description" content="x"><a href="#description">x</a>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      {
        page: 'index.html',
        reference: '#description',
        reason: 'missing-anchor',
      },
    ]);
  });

  test('Island のスクリプトが無い参照を `missing-file` として返す。', () => {
    const { pages, files } = createDist({
      'index.html':
        '<astro-island component-url="/_astro/Missing.js"></astro-island>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      {
        page: 'index.html',
        reference: '/_astro/Missing.js',
        reason: 'missing-file',
      },
    ]);
  });

  test('URL として解釈できない参照を `invalid-url` として返し、検査を続ける。', () => {
    const { pages, files } = createDist({
      'index.html': '<a href="http://">x</a><a href="/missing">y</a>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      { page: 'index.html', reference: 'http://', reason: 'invalid-url' },
      { page: 'index.html', reference: '/missing', reason: 'missing-file' },
    ]);
  });

  test('末尾が `/` の参照は、`index.html` が無ければ `.html` のアンカーを検査する。', () => {
    const { pages, files } = createDist({
      'index.html': '<a href="/foo/#a">ok</a><a href="/foo/#b">ng</a>',
      'foo.html': '<h2 id="a">a</h2>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      // `.html` のページは末尾の `/` が無い URL で配信されるため、移動先があっても転送になる。
      { page: 'index.html', reference: '/foo/#a', reason: 'redirect' },
      { page: 'index.html', reference: '/foo/#b', reason: 'missing-anchor' },
    ]);
  });

  test('末尾が `/` の参照は、`index.html` と `.html` の両方があれば `index.html` を検査する。', () => {
    const { pages, files } = createDist({
      'index.html':
        '<a href="/foo/#in-index">ok</a><a href="/foo/#in-html">ng</a>',
      'foo/index.html': '<h2 id="in-index">a</h2>',
      'foo.html': '<h2 id="in-html">b</h2>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), [
      {
        page: 'index.html',
        reference: '/foo/#in-html',
        reason: 'missing-anchor',
      },
    ]);
  });

  test('配信の転送を経る参照を `redirect` として返す。', () => {
    const { pages, files } = createDist({
      'index.html':
        '<a href="/history">a</a><a href="/diagrams/x.html?embed=1">b</a>' +
        '<iframe data-src="/diagrams/x.html"></iframe><a href="/index.html">c</a>' +
        '<a href="/history/index.html">d</a>',
      'history/index.html': '',
      'diagrams/x.html': '',
    });
    assert.deepEqual(
      findBrokenLinks(pages, files).map(({ reference, reason }) => [
        reference,
        reason,
      ]),
      [
        ['/history', 'redirect'],
        ['/diagrams/x.html?embed=1', 'redirect'],
        ['/diagrams/x.html', 'redirect'],
        ['/index.html', 'redirect'],
        ['/history/index.html', 'redirect'],
      ],
    );
  });

  test('転送を経ないパスと、同じページの中を指す参照は返さない。', () => {
    const { pages, files } = createDist({
      'index.html':
        '<a href="/history/">a</a><a href="/diagrams/x">b</a><a href="/both">c</a>',
      'both.html': '',
      'both/index.html': '',
      'history/index.html': '',
      'diagrams/x.html':
        '<h2 id="a">a</h2><a href="#a">a</a><a href=" #a">s</a><a href="?q=1">q</a>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), []);
  });

  test('`#` だけの参照はアンカーを検査しない。', () => {
    const { pages, files } = createDist({ 'index.html': '<a href="#">x</a>' });
    assert.deepEqual(findBrokenLinks(pages, files), []);
  });

  test('移動先が HTML でなければアンカーを検査しない。', () => {
    const { pages, files } = createDist(
      { 'index.html': '<a href="/doc.pdf#page=2">x</a>' },
      ['doc.pdf'],
    );
    assert.deepEqual(findBrokenLinks(pages, files), []);
  });

  test('外部の参照は検査しない。', () => {
    const { pages, files } = createDist({
      'index.html': '<a href="https://example.com/missing">x</a>',
    });
    assert.deepEqual(findBrokenLinks(pages, files), []);
  });

  test('複数のページのリンク切れをページ、出現の順に返す。', () => {
    const { pages, files } = createDist({
      'a/index.html': '<a href="/x">x</a><img src="/y.png">',
      'b/index.html': '<a href="/z">z</a>',
    });
    assert.deepEqual(
      findBrokenLinks(pages, files).map((broken) => broken.reference),
      ['/x', '/y.png', '/z'],
    );
  });
});
