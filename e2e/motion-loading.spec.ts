/**
 * GSAP を使う演出のモジュールが、対象の要素のあるページでだけ読み込まれることの E2E テスト。
 */
import type { Page, Request } from '@playwright/test';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { openPage, PAGES } from './pageCases';

/** 演出の対象 (ヒーロー、カードの一覧、タイムライン) を持つページのパス。 */
const TARGET_PATHS: ReadonlySet<string> = new Set([
  '/',
  '/history',
  '/playground/',
]);

/**
 * 読み込んだスクリプトのうち、GSAP の `ScrollTrigger` を含むものを記録する。
 *
 * ファイル名はビルドの分割で変わるため、内容で判定する。
 * 応答の遅れで見落とさないよう、要求を記録して、呼んだ時点で応答を待つ。
 *
 * @param page 記録を始めるページ。
 * @returns 呼んだ時点で、含むスクリプトを要求していれば `true` を返す関数。
 */
function trackMotionScripts(page: Page): () => Promise<boolean> {
  const requests: Request[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') {
      requests.push(request);
    }
  });
  return async () => {
    const bodies = await Promise.all(
      requests.map(async (request) => {
        // CSP が拒んだ要求には、応答が無い。
        const response = await request.response();
        return response === null ? '' : response.text();
      }),
    );
    return bodies.some((body) => body.includes('ScrollTrigger'));
  };
}

/**
 * 空き時間に始まる読み込みが、要求を出し終えるまで待つ。
 *
 * @param page 待つページ。
 */
async function waitForIdleLoads(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.requestIdleCallback(() => resolve(), { timeout: 3000 });
      }),
  );
  await page.waitForLoadState('networkidle');
}

for (const pageCase of PAGES) {
  const expected = TARGET_PATHS.has(pageCase.path);
  test(`${pageCase.path} は、演出のモジュールを読み込${expected ? 'む' : 'まない'}。`, async ({
    page,
    browserIssues,
  }) => {
    const hasLoadedMotion = trackMotionScripts(page);
    await openPage(page, pageCase, browserIssues);
    await waitForIdleLoads(page);

    await expect.poll(hasLoadedMotion).toBe(expected);
  });
}

for (const idleCallback of [true, false]) {
  const environment = idleCallback ? '' : ' (`requestIdleCallback` が無い場合)';
  test(`対象の無いページから、ソフト遷移で対象のあるページを開くと、演出を始める${environment}。`, async ({
    page,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    // 演出は、ヒーローの疑似ターミナルの style を書き換える。終わると消すため、書き換えた事実を残す。
    await page.addInitScript((keepIdleCallback) => {
      if (!keepIdleCallback) {
        // Safari などの、この関数が無いブラウザの経路を通す。
        delete (window as Partial<Window>).requestIdleCallback;
      }
      new MutationObserver((records) => {
        for (const { target } of records) {
          if (
            target instanceof HTMLElement &&
            target.dataset.animate === 'hero-terminal'
          ) {
            document.documentElement.dataset.motionStarted = 'true';
          }
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
      });
    }, idleCallback);
    const hasLoadedMotion = trackMotionScripts(page);
    await gotoHydrated(page, '/projects/patto-md');
    if (idleCallback) {
      await waitForIdleLoads(page);
    } else {
      await page.waitForLoadState('networkidle');
    }
    expect(await hasLoadedMotion()).toBe(false);
    await markDocument(page);

    await page.locator('header a[href="/"]').first().click();

    await expect(page).toHaveURL('/');
    await expect(page.locator('html')).toHaveAttribute(
      'data-motion-started',
      'true',
    );
    await expect.poll(hasLoadedMotion).toBe(true);
    // 全体の再読み込みではなく、ソフト遷移で開いたことを確かめる。
    expect(await hasDocumentMark(page)).toBe(true);
  });
}
