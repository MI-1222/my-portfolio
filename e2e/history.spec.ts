/**
 * 経歴 (`/history`) のタイムラインの表示を確かめる E2E テスト。
 * 幅の狭い画面での読みやすさは `history-mobile.spec.ts` が扱う。
 */
import type { Locator, Page } from '@playwright/test';
import { timelineCommits } from '../src/data/history';
import type { TimelineCommitItem } from '../src/data/history';
import { expect, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** コメントを持つコミット。 */
const COMMENTED_COMMITS = timelineCommits.filter(
  (commit) => (commit.comments?.length ?? 0) > 0,
);

/**
 * コミットの行 (`<details>`) を返す。行はコミットメッセージと日時で特定する。
 *
 * @param page 経歴を開いたページ。
 * @param commit 対象のコミット。
 * @returns 行の要素。
 */
function rowOf(page: Page, commit: TimelineCommitItem): Locator {
  return page
    .locator('main details')
    .filter({ hasText: commit.commitMessage })
    .filter({ hasText: commit.timestamp })
    .first();
}

test('コメントのある行は、件数と同じ数のカードを、書き手と日時つきで持つ。', async ({
  page,
}) => {
  await page.goto('/history');
  expect(COMMENTED_COMMITS.length).toBeGreaterThan(0);

  for (const commit of COMMENTED_COMMITS) {
    const comments = commit.comments ?? [];
    const row = rowOf(page, commit);
    const heading = row.getByText('Comments', { exact: true });
    await expect(heading.locator('xpath=following-sibling::span')).toHaveText(
      String(comments.length),
    );

    // 見出しの次の要素が一覧で、その子が 1 件ずつのカードである。
    const cards = heading.locator('xpath=../following-sibling::div[1]/div');
    await expect(cards).toHaveCount(comments.length);
    for (const [index, comment] of comments.entries()) {
      const header = cards.nth(index).locator('> div').first();
      await expect(header).toContainText(comment.author ?? 'MI-1222');
      // 日時を持たないコメントは、コミットの日時を出す。
      await expect(header).toContainText(comment.timestamp ?? commit.timestamp);
    }
  }
});

test('すべての行が、グラフの列に、コミットの点と通過するレーンの線を持つ。', async ({
  page,
}) => {
  await page.goto('/history');

  const rows = page.locator('[data-animate="timeline-row"]');
  await expect(rows).toHaveCount(timelineCommits.length);
  for (const [index, commit] of timelineCommits.entries()) {
    const graph = rows.nth(index).locator('[data-animate="timeline-graph"]');
    await expect(graph).toBeVisible();
    // PR のマージは、二重の円で描く。
    await expect(graph.locator('circle')).toHaveCount(commit.isPrMerge ? 2 : 1);
    expect(await graph.locator('line, path').count()).toBeGreaterThanOrEqual(
      commit.activeLanes.length,
    );
    await expect(
      rows.nth(index).locator('[data-animate="timeline-mobile-dot"]'),
    ).toBeHidden();
  }
});

test('幅の狭い画面では、グラフの代わりに、行ごとの点を出す。', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.goto('/history');

  await expect(
    page.locator('[data-animate="timeline-mobile-dot"]:visible'),
  ).toHaveCount(timelineCommits.length);
  await expect(
    page.locator('[data-animate="timeline-graph"]:visible'),
  ).toHaveCount(0);
});
