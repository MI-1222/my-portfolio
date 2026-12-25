/**
 * ブラウザの UI の色 (`theme-color` の meta) の E2E テスト。
 */
import type { Locator, Page } from '@playwright/test';
import { THEME_COLORS } from '../src/scripts/theme';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
  useStoredTheme,
} from './fixtures';

/** `theme-color` の meta。 */
function themeColor(page: Page): Locator {
  return page.locator('meta[name="theme-color"]');
}

test('保存値が無ければ、ダークの色になり、切り替えると追従する。', async ({
  page,
}) => {
  await gotoHydrated(page, '/');
  await expect(themeColor(page)).toHaveAttribute('content', THEME_COLORS.dark);

  await page.getByRole('button', { name: 'ライトテーマに切り替える' }).click();
  await expect(themeColor(page)).toHaveAttribute('content', THEME_COLORS.light);

  await page.getByRole('button', { name: 'ダークテーマに切り替える' }).click();
  await expect(themeColor(page)).toHaveAttribute('content', THEME_COLORS.dark);
});

test('保存値がライトなら、読み込んだ直後と、ページの遷移の後も、ライトの色になる。', async ({
  page,
  context,
  browserIssues,
}) => {
  // クライアントのページ遷移で Astro が差し込む data: のスクリプトは、CSP に拒まれる。画面の色とは別の問題のため外す。
  browserIssues.ignore(
    /Loading the script 'data:application\/javascript,' violates/,
  );
  browserIssues.ignore(/^csp: script-src-elem が data を拒否/);
  await useStoredTheme(context, 'light');
  await gotoHydrated(page, '/');
  await expect(themeColor(page)).toHaveAttribute('content', THEME_COLORS.light);

  await markDocument(page);
  await page.getByRole('banner').getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/\/history\/?$/);
  await expect(themeColor(page)).toHaveCount(1);
  await expect(themeColor(page)).toHaveAttribute('content', THEME_COLORS.light);
  expect(await hasDocumentMark(page)).toBe(true);
});
