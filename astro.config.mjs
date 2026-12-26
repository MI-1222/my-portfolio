// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import preact from '@astrojs/preact';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeMathScroll } from './src/lib/markdown/rehypeMathScroll';
import { rehypeTableScroll } from './src/lib/markdown/rehypeTableScroll';
import { SITE_ORIGIN } from './src/data/site';
import { createSitemapFilter } from './src/lib/seo/sitemapFilter';

export default defineConfig({
  // canonical、OGP、sitemap の絶対 URL の基準。値は src/data/site.ts を正とする。
  site: SITE_ORIGIN,
  markdown: {
    // remark と rehype のプラグインは、unified の処理系に渡す。Astro の既定の処理系では動かない。
    processor: unified({
      remarkPlugins: [remarkMath],
      // 数式のブロックと表を、キーボードでもスクロールできる領域にする。表は枠で包み、幅の狭い画面でページ全体を横に広げないようにする。
      rehypePlugins: [rehypeKatex, rehypeMathScroll, rehypeTableScroll],
    }),
    // 両テーマの色を CSS 変数 (--shiki-light / --shiki-dark) で出力し、prose.css で data-theme に応じて切り替える。
    // どちらも、コードブロックの背景 (--color-surface) の上で全トークンが 4.5:1 以上になるテーマである。
    shikiConfig: {
      themes: {
        light: 'github-light-high-contrast',
        dark: 'github-dark-default',
      },
      defaultColor: false,
      // 記事の `wat` (WebAssembly のテキスト形式) の文法は、Shiki では `wasm` という名前である。
      langAlias: { wat: 'wasm' },
    },
  },
  integrations: [
    preact(),
    mdx(),
    // noindex のページ (準備中の記事など) は、ビルドした HTML の robots の meta を見て外す。404 は既定で外れる。
    sitemap({
      filter: createSitemapFilter(new URL('./dist/', import.meta.url)),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // 小さいスクリプトも外部ファイルにする。inline の module スクリプトがあると、`ClientRouter` が `data:` のスクリプトを差し込み、CSP に拒まれる。
      // スクリプト以外のアセットは `undefined` を返し、既定の大きさで判定させる。
      assetsInlineLimit: (filePath) =>
        filePath.endsWith('.js') ? false : undefined,
    },
  },
});
