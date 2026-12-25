/**
 * 和文の文字組みの E2E テスト。
 *
 * 文章として読む和文は本文の書体で組む。ラベル、値、状態の表示、コードは等幅のままでよい。
 */
import type { Page } from '@playwright/test';
import { expect, gotoHydrated, test } from './fixtures';
import { openPage, PAGES } from './pageCases';
import { attackCard, openAndCreateVault, showHexPanel } from './vaultSteps';

/** 句点が無くても本文の書体で組む要素と、それがあるページ。 */
const PROSE_ELEMENTS = [
  { path: '/', selector: '.work-card-wrapper h3 + p' },
  { path: '/', selector: '#works li p' },
  { path: '/projects/sokuto', selector: '[aria-label="この記事の要点"] dd' },
  {
    path: '/projects/fidelogic-vault',
    selector: '[aria-label="この記事の要点"] dd',
  },
  { path: '/projects/fidelogic-vault', selector: '.callout-title' },
  { path: '/projects/fidelogic-vault', selector: '.archify-caption' },
  { path: '/projects/fidelogic-vault', selector: '.archify-title-block h4' },
  { path: '/projects/fidelogic-vault', selector: '.archify-title-block p' },
  {
    path: '/projects/fidelogic-vault',
    selector: '[aria-label="前後のナビゲーション"] a > span:last-child',
  },
  {
    path: '/projects/fidelogic-vault',
    selector: 'nav[aria-label="記事の目次"] li a',
  },
  {
    path: '/projects/fidelogic-vault',
    selector: 'nav[aria-label="記事の目次 (折りたたみ)"] li a',
  },
];

/** 検査する画面の幅。狭い画面だけに出る要約と目次も確かめる。 */
const WIDTHS = [390, 1280];

/**
 * 句点を含む和文のうち、等幅で組まれているものを返す。
 * 状態の表示 (`role="status"` と `data-status-text`)、コード、`>` で始まる端末風の行は、等幅のままでよい。
 *
 * @param page 対象のページ。
 * @returns 等幅で組まれた文の先頭と、調べた文の数。
 */
function findMonospacedSentences(
  page: Page,
): Promise<{ found: string[]; checked: number }> {
  return page.evaluate(() => {
    const found: string[] = [];
    let checked = 0;
    for (const element of document.querySelectorAll('main *')) {
      const ownText = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('');
      if (
        !ownText.includes('。') ||
        element.closest(
          '[role="status"], [data-status-text], [aria-hidden="true"], pre, code',
        ) ||
        element.textContent?.trim().startsWith('>') ||
        !element.checkVisibility()
      ) {
        continue;
      }
      // 読み上げ専用の 1px の要素は、画面に出ない。
      const { width, height } = element.getBoundingClientRect();
      if (width <= 1 || height <= 1) {
        continue;
      }
      checked += 1;
      const family = getComputedStyle(element).fontFamily.split(',')[0];
      if (family?.includes('JetBrains Mono')) {
        found.push(element.textContent?.trim().slice(0, 30) ?? '');
      }
    }
    return { found, checked };
  });
}

for (const width of WIDTHS) {
  test.describe(`和文の書体 (幅 ${width}px)`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    for (const pageCase of PAGES) {
      test(`${pageCase.path} で、文章の和文が等幅で組まれていない。`, async ({
        page,
        browserIssues,
      }) => {
        await openPage(page, pageCase, browserIssues);

        expect((await findMonospacedSentences(page)).found).toEqual([]);
      });
    }

    test('Vault を作成して攻撃した後の表示でも、等幅で組まれていない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await showHexPanel(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();
      await expect(card.getByText('判定:')).toBeVisible();

      const result = await findMonospacedSentences(page);
      expect(result.checked).toBeGreaterThan(0);
      expect(result.found).toEqual([]);
    });
  });
}

test.describe('和文の書体 (題名と目次)', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });

  for (const { path, selector } of PROSE_ELEMENTS) {
    test(`${path} の ${selector} が、本文の書体である。`, async ({ page }) => {
      await gotoHydrated(page, path);
      const elements = page.locator(selector);
      await expect(elements.first()).toBeAttached();
      const families = await elements.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).fontFamily.split(',')[0]),
      );
      expect(
        families.filter((family) => family?.includes('JetBrains Mono')),
      ).toEqual([]);
    });
  }
});

test.describe('トップの紹介文の折り返し', () => {
  test('まとまりの前に、余分な空白が入らない。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await expect(
      page.getByText('日常や開発で感じた不便をきっかけに').first(),
    ).toHaveText(
      '日常や開発で感じた不便をきっかけに、CLI や Web ツールを作っている学生開発者です。',
      { useInnerText: true },
    );
  });

  for (const width of [320, 360, 390, 414, 768]) {
    test(`幅 ${width}px で、最後の行が数文字だけにならない。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoHydrated(page, '/');
      const lastLineLength = await page
        .getByText('日常や開発で感じた不便をきっかけに')
        .first()
        .evaluate((element) => {
          const tops: number[] = [];
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          const range = document.createRange();
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent ?? '';
            for (let index = 0; index < text.length; index += 1) {
              if (/\s/.test(text[index] ?? '')) {
                continue;
              }
              range.setStart(node, index);
              range.setEnd(node, index + 1);
              tops.push(Math.round(range.getBoundingClientRect().top));
            }
          }
          const last = Math.max(...tops);
          // 書体の違いで上端がずれる分を、同じ行とみなす。
          return tops.filter((top) => last - top < 10).length;
        });
      expect(lastLineLength).toBeGreaterThanOrEqual(8);
    });
  }
});
