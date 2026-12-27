/**
 * ビルド成果物 (`dist/`) の HTML から、サイト内のリンク切れ、アンカー切れ、転送になる参照を見つける純粋な関数群。
 *
 * ファイルの読み込みは呼び出し側 (`scripts/check-dist-links.mjs`) が行い、ここでは文字列と集合だけを扱う。
 * パスの解決は、Workers Static Assets の `html_handling: "auto-trailing-slash"` に合わせる。
 * 外部のリンク (`https:`、`mailto:` など)、CSS の `url()`、JS の `import`、
 * クライアントの JS が実行時に作るリンクは検査しない。
 */

/** 復元する名前付きの文字参照。属性値に現れうるものに限る。 */
const NAMED_ENTITIES = /** @type {Record<string, string>} */ ({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
});

/** 文字参照 (`&name;`、`&#10;`、`&#x0a;`)。 */
const ENTITY_PATTERN = /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g;

/**
 * HTML のコメント、または開始タグ。左から順に一致させるため、属性値の中の `<!--` はコメントにならない。
 * 開始タグは、引用符で囲まれた属性値の中の `>` では終わらない。1 番目のグループはタグ名、2 番目は属性の部分である。
 */
const MARKUP_PATTERN =
  /<!--[\s\S]*?-->|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

/** 本文を HTML として読まない要素。本文の中の文字列はタグとみなさない。 */
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);

/** 開始タグの中の属性 1 つ。名前の前に空白を求め、`data-href` などを除く。 */
const ATTRIBUTE_PATTERN =
  /\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

/**
 * リソースを指しうる属性の名前。`component-url` などは、Astro の Island (`<astro-island>`) が読むスクリプトである。
 */
const REFERENCE_ATTRIBUTES = new Set([
  'href',
  'src',
  'poster',
  'srcset',
  'data-src',
  'component-url',
  'renderer-url',
  'before-hydration-url',
]);

/** 相対パスの解決だけに使う、架空のオリジン。解決の後にこのオリジンでなければ外部とみなす。 */
const RESOLUTION_ORIGIN = 'https://dist.invalid';

/**
 * 開始タグ 1 つ。
 *
 * @typedef {object} StartTag
 * @property {string} tagName タグ名 (小文字)。
 * @property {{ name: string, value: string }[]} attributes 値を持つ属性の一覧 (出現順)。名前は小文字、値は文字参照を復元したもの。
 */

/**
 * HTML の開始タグを出現順に取り出す。
 *
 * HTML のコメントと、`<script>`・`<style>` の本文は読み飛ばす。`<script>`・`<style>` の開始タグ自体は返す。
 *
 * @param {string} html HTML の文字列。
 * @returns {StartTag[]} 開始タグの一覧。
 */
function parseStartTags(html) {
  /** @type {StartTag[]} */
  const tags = [];
  const markupPattern = new RegExp(MARKUP_PATTERN.source, 'g');
  let match;
  while ((match = markupPattern.exec(html)) !== null) {
    if (match[1] === undefined) continue;
    const tagName = match[1].toLowerCase();
    const attributes = [];
    for (const attribute of match[2].matchAll(ATTRIBUTE_PATTERN)) {
      const rawValue = attribute[2] ?? attribute[3] ?? attribute[4] ?? '';
      attributes.push({
        name: attribute[1].toLowerCase(),
        value: decodeHtmlEntities(rawValue),
      });
    }
    tags.push({ tagName, attributes });
    if (RAW_TEXT_ELEMENTS.has(tagName)) {
      const closingPattern = new RegExp(`</${tagName}\\s*>`, 'gi');
      closingPattern.lastIndex = markupPattern.lastIndex;
      const closing = closingPattern.exec(html);
      markupPattern.lastIndex = closing
        ? closingPattern.lastIndex
        : html.length;
    }
  }
  return tags;
}

/**
 * `srcset` の値から、候補ごとの URL を取り出す。
 *
 * HTML の仕様に沿い、URL は空白を含まない連なりとして読む。URL の中のカンマ (`data:` URL など) では分けず、
 * 末尾のカンマは取り除く。記述子 (`1x`、`480w` など) は、括弧の外のカンマまで読み飛ばす。
 *
 * @param {string} value `srcset` の値。
 * @returns {string[]} URL の一覧 (出現順)。
 */
function parseSrcset(value) {
  const urls = [];
  let position = 0;
  while (position < value.length) {
    while (position < value.length && /[\s,]/.test(value[position])) {
      position += 1;
    }
    if (position >= value.length) break;
    let end = position;
    while (end < value.length && !/\s/.test(value[end])) end += 1;
    let url = value.slice(position, end);
    position = end;
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      let depth = 0;
      while (position < value.length) {
        const character = value[position];
        if (character === '(') depth += 1;
        else if (character === ')') depth = Math.max(0, depth - 1);
        else if (character === ',' && depth === 0) break;
        position += 1;
      }
    }
    if (url) urls.push(url);
  }
  return urls;
}

/**
 * パーセントエンコードを復元する。不正な列を含む場合は元の文字列を返す。
 *
 * @param {string} value パーセントエンコードされうる文字列。
 * @returns {string} 復元した文字列。
 */
function decodePercent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * HTML の属性値に含まれる文字参照を復元する。
 *
 * 数値文字参照のうち、0、サロゲート、U+10FFFF を超えるものは、ブラウザと同じく U+FFFD に置き換える。
 *
 * @param {string} value 属性値の生の文字列。
 * @returns {string} `&amp;` や `&#39;` などを文字に戻した文字列。
 */
export function decodeHtmlEntities(value) {
  return value.replace(ENTITY_PATTERN, (entity, body) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const codePoint = Number.parseInt(
        body.slice(isHex ? 2 : 1),
        isHex ? 16 : 10,
      );
      const isInvalid =
        codePoint === 0 ||
        codePoint > 0x10ffff ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff);
      return isInvalid ? '\uFFFD' : String.fromCodePoint(codePoint);
    }
    return NAMED_ENTITIES[body] ?? entity;
  });
}

/**
 * HTML からサイト内のリソースを指しうる属性値を取り出す。
 *
 * 対象は `href`、`src`、`data-src`、`poster`、`srcset` と、Island の `component-url`、`renderer-url`、`before-hydration-url` である。
 * `srcset` は候補ごとに分け、URL の部分だけを返す。値は文字参照を復元して返す。空の値は返さない。
 * HTML のコメントと、`<script>`・`<style>` の本文の中は読まない。
 *
 * @param {string} html HTML の文字列。
 * @returns {string[]} 属性値の一覧 (出現順)。
 */
export function extractReferences(html) {
  const references = [];
  for (const { attributes } of parseStartTags(html)) {
    for (const { name, value } of attributes) {
      if (!REFERENCE_ATTRIBUTES.has(name)) continue;
      if (name === 'srcset') {
        references.push(...parseSrcset(value));
      } else if (value) {
        references.push(value);
      }
    }
  }
  return references;
}

/**
 * HTML の中でアンカーの移動先になれる名前を集める。
 *
 * HTML の仕様に沿い、すべての要素の `id` と、`<a>` の `name` を集める。`<meta>` などのほかの要素の `name` は集めない。
 *
 * @param {string} html HTML の文字列。
 * @returns {Set<string>} 文字参照を復元した名前の集合。
 */
export function extractAnchorNames(html) {
  const names = new Set();
  for (const { tagName, attributes } of parseStartTags(html)) {
    for (const { name, value } of attributes) {
      if (name === 'id' || (name === 'name' && tagName === 'a')) {
        names.add(value);
      }
    }
  }
  return names;
}

/**
 * `dist/` からの相対パスを、そのページが配信される URL のパスに変える。
 *
 * `index.html` はディレクトリのパス (末尾が `/`)、ほかの `.html` はファイル名のパスになる。
 *
 * @param {string} relativePath `dist/` からの相対パス (区切りは `/`)。例: `projects/sokuto/index.html`.
 * @returns {string} 先頭が `/` のパス。例: `/projects/sokuto/`.
 */
export function pageUrlPath(relativePath) {
  if (relativePath === 'index.html') return '/';
  if (relativePath.endsWith('/index.html')) {
    return `/${relativePath.slice(0, -'index.html'.length)}`;
  }
  return `/${relativePath}`;
}

/**
 * 属性値をページの URL を基準に解決し、サイト内の参照であればパスとフラグメントを返す。
 *
 * 解決の結果がサイトのオリジンでないもの (`https:`、`mailto:`、`data:`、プロトコル相対の `//host`、
 * URL の仕様で `//host` と同じに読まれる先頭の空白や `\\host` など) は、外部として `null` を返す。
 * パスとフラグメントはパーセントエンコードを復元して返す。フラグメントが無い、または空の場合は `''` である。
 *
 * @param {string} reference 属性値。
 * @param {string} pagePath 参照元のページの URL のパス (`pageUrlPath` の戻り値)。
 * @returns {{ pathname: string, fragment: string } | null} サイト内の参照、または `null`。
 * @throws {TypeError} URL として解釈できない場合 (`http://` など)。
 */
export function resolveInternalReference(reference, pagePath) {
  const url = new URL(reference, new URL(pagePath, RESOLUTION_ORIGIN));
  if (url.origin !== RESOLUTION_ORIGIN) return null;
  return {
    pathname: decodePercent(url.pathname),
    fragment: decodePercent(url.hash.slice(1)),
  };
}

/**
 * URL のパスに対して、配信されうる `dist/` のファイルの候補を優先順に返す。
 *
 * `auto-trailing-slash` の解決に合わせる。末尾が `/` のパスは、ディレクトリの `index.html`、
 * 末尾の `/` を除いて `.html` を補ったもの (`/foo` へのリダイレクト) の順である。ルートは `index.html` だけである。
 * それ以外のパスは、そのファイル、`.html` を補ったもの、ディレクトリの `index.html` の順である。
 *
 * @param {string} pathname 先頭が `/` の、復元済みのパス。
 * @returns {string[]} `dist/` からの相対パスの候補。
 */
export function candidateFiles(pathname) {
  const path = pathname.slice(1);
  if (pathname === '/') return ['index.html'];
  if (pathname.endsWith('/')) {
    return [`${path}index.html`, `${path.slice(0, -1)}.html`];
  }
  return [path, `${path}.html`, `${path}/index.html`];
}

/**
 * ファイルが、転送を経ずに配信される URL のパスを返す。`auto-trailing-slash` の解決に合わせる。
 *
 * `index.html` はディレクトリのパス (末尾が `/`)、ほかの `.html` は拡張子を除いたパス、HTML 以外はファイルのパスになる。
 *
 * @param {string} file `dist/` からの相対パス (区切りは `/`)。
 * @returns {string} 先頭が `/` のパス。
 */
export function canonicalPath(file) {
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html')) {
    return `/${file.slice(0, -'index.html'.length)}`;
  }
  if (file.endsWith('.html')) return `/${file.slice(0, -'.html'.length)}`;
  return `/${file}`;
}

/**
 * リンク切れの 1 件。
 *
 * @typedef {object} BrokenLink
 * @property {string} page 参照元の HTML の `dist/` からの相対パス。
 * @property {string} reference 属性値 (文字参照を復元したもの)。
 * @property {'missing-file' | 'redirect' | 'missing-anchor' | 'invalid-url'} reason 移動先のファイルが無いか、
 *   配信の転送 (307) を経るか、アンカーが無いか、URL として解釈できないか。
 */

/**
 * すべてのページの参照を調べ、リンク切れ、アンカー切れ、転送になる参照を返す。
 *
 * 同じページの中を指す参照 (`#` と `?` で始まるもの) は、転送の検査の対象にしない。
 *
 * アンカーは、移動先が `pages` に含まれる HTML の場合だけ検査する。
 * URL として解釈できない参照は `invalid-url` として返し、残りの参照の検査を続ける。
 *
 * @param {Map<string, string>} pages HTML の相対パスから本文への対応。
 * @param {Set<string>} files `dist/` にあるすべてのファイルの相対パス (HTML を含む)。
 * @returns {BrokenLink[]} 見つかったリンク切れ (ページ、出現の順)。
 */
export function findBrokenLinks(pages, files) {
  /** @type {Map<string, Set<string>>} */
  const anchorCache = new Map();
  /** @param {string} page */
  const anchorsOf = (page) => {
    let anchors = anchorCache.get(page);
    if (!anchors) {
      anchors = extractAnchorNames(pages.get(page) ?? '');
      anchorCache.set(page, anchors);
    }
    return anchors;
  };

  /** @type {BrokenLink[]} */
  const brokenLinks = [];
  for (const [page, html] of pages) {
    const pagePath = pageUrlPath(page);
    for (const reference of extractReferences(html)) {
      let resolved;
      try {
        resolved = resolveInternalReference(reference, pagePath);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        brokenLinks.push({ page, reference, reason: 'invalid-url' });
        continue;
      }
      if (!resolved) continue;
      const target = candidateFiles(resolved.pathname).find((file) =>
        files.has(file),
      );
      if (!target) {
        brokenLinks.push({ page, reference, reason: 'missing-file' });
      } else if (
        resolved.fragment &&
        pages.has(target) &&
        !anchorsOf(target).has(resolved.fragment)
      ) {
        brokenLinks.push({ page, reference, reason: 'missing-anchor' });
      } else if (
        target.endsWith('.html') &&
        // URL の解決は先頭の空白を無視するため、空白の後の `#` と `?` も同じページの参照である。
        !/^\s*[#?]/.test(reference) &&
        resolved.pathname !== canonicalPath(target)
      ) {
        brokenLinks.push({ page, reference, reason: 'redirect' });
      }
    }
  }
  return brokenLinks;
}
