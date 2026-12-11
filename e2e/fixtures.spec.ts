/**
 * 共通の fixture (`browserIssues`) が、ページの問題を実際に集めることの検査。
 *
 * 集める経路が壊れると、ほかのすべてのテストが問題を見逃したまま成功するため、経路ごとに問題を起こして確かめる。
 * 起こした問題は、確かめた後に確認から外す。
 */
import { expect, test } from './fixtures';

test('CSP が禁じる文字列の評価を、CSP の違反として集める。', async ({
  page,
  browserIssues,
}) => {
  await page.goto('/history');

  // `page.evaluate` の中で同期的に実行すると CSP の制限を受けないため、別のタスクから実行する。
  await page.evaluate(() => {
    setTimeout(() => {
      try {
        new Function('return 1')();
      } catch {
        // 拒否されることを確かめるため、例外は捨てる。
      }
    }, 0);
  });

  await expect
    .poll(() =>
      browserIssues.messages.filter((message) => message.startsWith('csp: ')),
    )
    .toEqual([expect.stringContaining('script-src が eval を拒否')]);
  browserIssues.ignore(/^csp: script-src が eval を拒否/);
});

test('CSP が禁じる外部のスクリプトの読み込みを集める。', async ({
  page,
  browserIssues,
}) => {
  await page.goto('/');

  await page.evaluate(() => {
    const script = document.createElement('script');
    script.src = 'https://example.com/e2e-blocked.js';
    document.body.append(script);
  });

  await expect
    .poll(() => browserIssues.messages.join('\n'))
    .toContain('https://example.com/e2e-blocked.js');
  browserIssues.ignore(/example\.com\/e2e-blocked\.js/);
});

test('コンソールのエラーと警告、捕捉されなかった例外を集める。', async ({
  page,
  browserIssues,
}) => {
  await page.goto('/');

  await page.evaluate(() => {
    console.error('e2e-console-error');
    console.warn('e2e-console-warning');
    setTimeout(() => {
      throw new Error('e2e-uncaught');
    }, 0);
  });

  await expect
    .poll(() => browserIssues.messages.join('\n'))
    .toMatch(
      /console\.error: e2e-console-error[\s\S]*console\.warning: e2e-console-warning[\s\S]*pageerror: e2e-uncaught/,
    );
  browserIssues.ignore(/e2e-console-error|e2e-console-warning|e2e-uncaught/);
});
