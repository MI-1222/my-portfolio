/**
 * 幅の狭い画面で、本文や注記の文字が 12px を下回らないことの E2E テスト。
 *
 * 図 (SVG と iframe) の中の文字と、読み上げから外した装飾 (`aria-hidden`) は対象外にする。
 */
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT, openPage, PAGES } from './pageCases';

test.describe('幅の狭い画面の文字の大きさ', () => {
  test.use({ viewport: MOBILE_VIEWPORT, reducedMotion: 'reduce' });

  for (const pageCase of PAGES) {
    test(`${pageCase.path} に、12px 未満の文字が無い。`, async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCase, browserIssues);
      // 記事の Mermaid の図は、読み込みの後に非同期で描かれる。図の操作部も検査するため、描画を待つ。
      await page.waitForFunction(
        () =>
          document.querySelector(
            'article.prose pre[data-language="mermaid"]',
          ) === null &&
          [...document.querySelectorAll('article.prose .mermaid-block')].every(
            (block) => block.querySelector('svg') !== null,
          ),
      );

      const result = await page.evaluate(() => {
        const small: string[] = [];
        let checked = 0;
        const walker = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent?.trim();
          const element = node.parentElement;
          if (
            !text ||
            !element ||
            element.closest('svg, script, style, [aria-hidden="true"]') ||
            !element.checkVisibility()
          ) {
            continue;
          }
          // 読み上げ専用の 1px の要素は、画面に出ない。
          const { width, height } = element.getBoundingClientRect();
          if (width <= 1 || height <= 1) {
            continue;
          }
          // ヘッダーやフッターの文字だけでは、本文を走査したことにならない。
          if (element.closest('main')) {
            checked += 1;
          }
          const size = Number.parseFloat(getComputedStyle(element).fontSize);
          if (size < 12) {
            small.push(`${size}px ${text.slice(0, 30)}`);
          }
        }
        return { small, checked };
      });
      // 何も走査できていないと、違反が無いことにはならない。
      expect(result.checked).toBeGreaterThan(0);
      expect(result.small).toEqual([]);
    });
  }
});
