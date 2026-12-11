// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeTableScroll } from './src/lib/markdown/rehypeTableScroll';
import { SITE_ORIGIN } from './src/data/site';

export default defineConfig({
  // canonical、OGP、sitemap の絶対 URL の基準。値は src/data/site.ts を正とする。
  site: SITE_ORIGIN,
  markdown: {
    remarkPlugins: [remarkMath],
    // 表を横スクロールの枠で包み、幅の狭い画面で表がページ全体を横に広げないようにする。
    rehypePlugins: [rehypeKatex, rehypeTableScroll],
    // 両テーマの色を CSS 変数 (--shiki-light / --shiki-dark) で出力し、global.css で data-theme に応じて切り替える。
    // どちらも、コードブロックの背景 (--color-surface) の上で全トークンが 4.5:1 以上になるテーマである。
    shikiConfig: {
      themes: {
        light: 'github-light-high-contrast',
        dark: 'github-dark-default',
      },
      defaultColor: false,
    },
  },
  integrations: [preact(), mdx()],
  vite: {
    plugins: [tailwindcss()],
  },
});
