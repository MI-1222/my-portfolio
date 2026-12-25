/**
 * 検索エンジン向けの構造化データ (JSON-LD、schema.org の語彙) を組み立てる関数群。
 *
 * サイトの持ち主 (`Person`) とサイト (`WebSite`) には、オリジンから決まる `@id` を振り、
 * 記事の著者などからはその `@id` で参照する。
 */

/** JSON-LD の 1 つのノード。 */
export type JsonLdNode = Readonly<Record<string, unknown>>;

/** schema.org の文脈の URL。 */
const SCHEMA_CONTEXT = 'https://schema.org';

/**
 * サイトの持ち主の `@id` を返す。
 *
 * @param origin 公開オリジン。
 * @returns `<origin>/#person` の形の識別子。
 */
export function personId(origin: string): string {
  return new URL('/#person', origin).href;
}

/**
 * サイトの `@id` を返す。
 *
 * @param origin 公開オリジン。
 * @returns `<origin>/#website` の形の識別子。
 */
export function websiteId(origin: string): string {
  return new URL('/#website', origin).href;
}

/** `buildPersonJsonLd` の入力。 */
export interface PersonInput {
  /** 公開オリジン。 */
  origin: string;
  /** 表示名 (ハンドル名)。 */
  name: string;
  /** 同一人物を示す外部のプロフィールの URL (GitHub など)。 */
  sameAs: readonly string[];
}

/**
 * サイトの持ち主を表す `Person` を作る。
 *
 * @param input 持ち主の情報。
 * @returns `Person` のノード。
 */
export function buildPersonJsonLd(input: PersonInput): JsonLdNode {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'Person',
    '@id': personId(input.origin),
    name: input.name,
    url: new URL('/', input.origin).href,
    sameAs: [...input.sameAs],
  };
}

/** `buildWebSiteJsonLd` の入力。 */
export interface WebSiteInput {
  /** 公開オリジン。 */
  origin: string;
  /** サイト名。 */
  name: string;
  /** サイトの説明。 */
  description: string;
  /** 本文の言語 (BCP 47)。 */
  inLanguage: string;
}

/**
 * サイトを表す `WebSite` を作る。発行者はサイトの持ち主 (`Person`) を参照する。
 *
 * @param input サイトの情報。
 * @returns `WebSite` のノード。
 */
export function buildWebSiteJsonLd(input: WebSiteInput): JsonLdNode {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'WebSite',
    '@id': websiteId(input.origin),
    name: input.name,
    description: input.description,
    url: new URL('/', input.origin).href,
    inLanguage: input.inLanguage,
    publisher: { '@id': personId(input.origin) },
  };
}

/** `buildTechArticleJsonLd` の入力。 */
export interface TechArticleInput {
  /** 公開オリジン。 */
  origin: string;
  /** 記事の正規の URL。 */
  url: string;
  /** 記事の見出し。 */
  headline: string;
  /** 記事の短い説明。meta description と同じ値を渡す。 */
  description: string;
  /** 初回公開日。 */
  datePublished: Date;
  /** 最終更新日。無ければ出力しない。 */
  dateModified?: Date;
  /** 代表画像の絶対 URL。 */
  image: string;
  /** 記事のキーワード (使用技術など)。 */
  keywords: readonly string[];
  /** 本文の言語 (BCP 47)。 */
  inLanguage: string;
  /** 著者の表示名。 */
  authorName: string;
}

/**
 * 技術記事を表す `TechArticle` を作る。著者はサイトの持ち主 (`Person`)、所属はサイト (`WebSite`) を参照する。
 * 参照先のノードは記事ページに無いため、参照にも名前や URL を持たせて、ページの中で意味が通るようにする。
 *
 * @param input 記事の情報。
 * @returns `TechArticle` のノード。
 */
export function buildTechArticleJsonLd(input: TechArticleInput): JsonLdNode {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'TechArticle',
    headline: input.headline,
    description: input.description,
    url: input.url,
    mainEntityOfPage: input.url,
    image: input.image,
    datePublished: input.datePublished.toISOString(),
    ...(input.dateModified
      ? { dateModified: input.dateModified.toISOString() }
      : {}),
    ...(input.keywords.length > 0 ? { keywords: [...input.keywords] } : {}),
    inLanguage: input.inLanguage,
    author: {
      '@type': 'Person',
      '@id': personId(input.origin),
      name: input.authorName,
      url: new URL('/', input.origin).href,
    },
    isPartOf: {
      '@type': 'WebSite',
      '@id': websiteId(input.origin),
      url: new URL('/', input.origin).href,
    },
  };
}

/** パンくずリストの 1 項目。 */
export interface BreadcrumbItem {
  /** 表示名。 */
  name: string;
  /** 項目の絶対 URL。 */
  url: string;
}

/**
 * パンくずリスト (`BreadcrumbList`) を作る。`position` は 1 から順に振る。
 *
 * @param items 上位から順に並べた項目。
 * @returns `BreadcrumbList` のノード。
 */
export function buildBreadcrumbJsonLd(
  items: readonly BreadcrumbItem[],
): JsonLdNode {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * JSON-LD を `<script type="application/ld+json">` に埋め込める文字列にする。
 * 値に `</script>` などが含まれても要素が閉じないよう、`<`、`>`、`&` と、
 * JavaScript の文字列で改行とみなされる U+2028、U+2029 を `\uXXXX` に置き換える。
 *
 * @param nodes 出力するノード。1 つなら単体、複数なら配列として出力する。
 * @returns 埋め込み用の JSON 文字列。
 */
export function serializeJsonLd(nodes: readonly JsonLdNode[]): string {
  const value = nodes.length === 1 ? nodes[0] : nodes;
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}
