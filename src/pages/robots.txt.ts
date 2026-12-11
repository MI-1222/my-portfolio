/**
 * `/robots.txt` の静的な生成。sitemap の位置は公開オリジンの絶対 URL で示す。
 */
import type { APIRoute } from 'astro';
import { SITE_ORIGIN } from '../data/site';
import { toAbsoluteUrl } from '../lib/seo/pageUrl';
import { buildRobotsTxt } from '../lib/seo/robotsTxt';

/**
 * robots.txt の本文を返す。sitemap の索引は `@astrojs/sitemap` が出力する。
 * `Content-Type` は `astro dev` での応答向けである。本番では Static Assets が拡張子から決める。
 */
export const GET: APIRoute = () =>
  new Response(
    buildRobotsTxt(toAbsoluteUrl('/sitemap-index.xml', SITE_ORIGIN)),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
