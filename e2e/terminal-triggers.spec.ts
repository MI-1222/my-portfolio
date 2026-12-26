/**
 * 記事のボタンとコマンドパレットから、ターミナルを開く配線の E2E テスト。
 * ヘッダーのボタンから開く場合は、ほかのテストが確かめる。
 */
import type { Page } from '@playwright/test';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import {
  expectOutputAfterLastCommand,
  terminal,
  waitForTerminalIdle,
} from './terminalSteps';

/** 記事のボタンと、押すと実行するコマンド。 */
const TRIGGERS = [
  {
    name: '記事の冒頭のボタン',
    selector: '#run-cli-command-btn',
    command: 'projects sokuto',
  },
  {
    name: '本文の実行ボタン',
    selector: '.terminal-runner-btn[data-command="sokuto benchmark"]',
    command: 'sokuto benchmark',
  },
];

/**
 * ボタンを 1 回押し、ターミナルを開くイベントが 1 回だけ出て、コマンドが実行されることを確かめる。
 *
 * ターミナルは実行の予約をやり直すため、二重に登録しても出力は増えない。イベントの回数で確かめる。
 *
 * @param page 記事を開いているページ。
 * @param selector 押すボタンのセレクタ。
 * @param command 実行されるはずのコマンド。
 */
async function expectRunOnce(
  page: Page,
  selector: string,
  command: string,
): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener('open-terminal', (event) => {
      const { detail } = event as CustomEvent<{ command?: string }>;
      const sent = document.documentElement.dataset.sentCommands ?? '';
      document.documentElement.dataset.sentCommands = `${sent}[${detail?.command}]`;
    });
  });

  await page.locator(selector).first().click();

  await expect(terminal(page)).toBeVisible();
  await expectOutputAfterLastCommand(page);
  await waitForTerminalIdle(page);
  await expect(page.locator('html')).toHaveAttribute(
    'data-sent-commands',
    `[${command}]`,
  );
}

for (const { name, selector, command } of TRIGGERS) {
  test(`${name}は、指定のコマンドを 1 回実行する。`, async ({ page }) => {
    await gotoHydrated(page, '/projects/sokuto');

    await expectRunOnce(page, selector, command);
  });

  test(`${name}は、ソフト遷移で記事を開き直しても、指定のコマンドを 1 回実行する。`, async ({
    page,
    browserIssues,
  }) => {
    // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
    browserIssues.ignore(
      /data:application\/javascript|script-src(-elem)? が data を拒否/u,
    );
    await gotoHydrated(page, '/');
    await markDocument(page);
    for (let visit = 0; visit < 2; visit += 1) {
      await page.locator('a[href^="/projects/sokuto"]').first().click();
      await expect(page).toHaveURL(/\/projects\/sokuto/u);
      await page.locator('header a[href="/"]').first().click();
      await expect(page).toHaveURL('/');
    }
    await page.locator('a[href^="/projects/sokuto"]').first().click();
    await expect(page).toHaveURL(/\/projects\/sokuto/u);
    // 全体の再読み込みではなく、ソフト遷移で開き直したことを確かめる。
    expect(await hasDocumentMark(page)).toBe(true);

    await expectRunOnce(page, selector, command);
  });
}

test('コマンドパレットの「ターミナルを起動」は、ターミナルを開く。', async ({
  page,
}) => {
  await gotoHydrated(page, '/');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
  await expect(palette.getByRole('combobox')).toBeFocused();

  await palette.getByRole('option', { name: /ターミナルを起動/u }).click();

  await expect(palette).toBeHidden();
  await expect(terminal(page)).toBeVisible();
});
