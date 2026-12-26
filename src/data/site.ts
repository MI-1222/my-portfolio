/**
 * サイトの公開 URL と、共有時のカードに使う値の単一データソース。
 * `astro.config.mjs` の `site`、ページのメタデータ、robots.txt、Worker のインデックス制御から参照する。
 */

/** 正とする公開オリジン。末尾のスラッシュを付けない。 */
export const SITE_ORIGIN = 'https://mi-1222.com';

/** 経歴のページのパス。末尾の `/` は、配信の転送を避けるために付ける。 */
export const HISTORY_PATH = '/history/';

/** OGP の `og:site_name` などに使うサイト名。 */
export const SITE_NAME = 'MI-1222';

/**
 * ページの `<title>` を作る。ページ名の後ろに、サイト名を添える。
 *
 * @param pageName ページ名。
 * @returns `<ページ名> | <サイト名>` の形の文字列。
 */
export function toPageTitle(pageName: string): string {
  return `${pageName} | ${SITE_NAME}`;
}

/** OGP の `og:locale` に使う言語と地域。 */
export const SITE_LOCALE = 'ja_JP';

/** 共有時のカードに使う画像の情報。 */
export const OG_IMAGE = {
  /** `public/` からのパス。 */
  path: '/og-image.jpg',
  /** 画像の幅 (px)。 */
  width: 1200,
  /** 画像の高さ (px)。 */
  height: 630,
  /** MIME タイプ。 */
  type: 'image/jpeg',
  /** 代替テキスト。 */
  alt: 'MI-1222 のロゴと、Developer Portfolio の文字',
} as const;
