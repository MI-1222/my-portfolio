/**
 * ターミナルを操作する E2E テストの共通の手順。
 */
import type { Locator, Page } from '@playwright/test';
import { TERMINAL_INPUT_ID } from '../src/components/islands/terminal/terminalKeys';
import { expect } from './fixtures';

/** ターミナルのダイアログ。 */
export function terminal(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Interactive Terminal' });
}

/** ターミナルの入力欄。 */
export function terminalInput(page: Page): Locator {
  return page.locator(`#${TERMINAL_INPUT_ID}`);
}

/** ターミナルの出力の領域。 */
export function terminalLog(page: Page): Locator {
  return terminal(page).getByRole('log');
}

/** ヘッダーのターミナルを開くボタン。 */
export function terminalTrigger(page: Page): Locator {
  return page.getByRole('banner').getByRole('button', {
    name: 'ターミナルを開く',
  });
}

/**
 * ターミナルの出力の領域に、文と完全に一致する出力の行があることを確かめる。
 * 入力の行 (プロンプトと打ったコマンド) は文全体が一致しないため、出力だけに一致する。
 */
export async function expectOutputLine(
  page: Page,
  text: string,
): Promise<void> {
  await expect(
    terminalLog(page).getByText(text, { exact: true }),
  ).toBeVisible();
}

/**
 * 最後の入力の行 (読み上げから外した、プロンプトと打ったコマンドの行) の後に、出力の行が続くことを確かめる。
 * 入力の行もコマンドの文字列を含むため、文の一致では、コマンドが何も出力しない場合と区別できない。
 */
export async function expectOutputAfterLastCommand(page: Page): Promise<void> {
  await expect
    .poll(() =>
      terminalLog(page).evaluate((log) => {
        const children = Array.from(log.children);
        const index = children.findLastIndex(
          (child) => child.getAttribute('aria-hidden') === 'true',
        );
        return index === -1 ? 0 : children.length - index - 1;
      }),
    )
    .toBeGreaterThan(0);
}

/** ターミナルの処理が終わり、入力を受け付ける状態になるまで待つ。 */
export async function waitForTerminalIdle(page: Page): Promise<void> {
  await expect(terminalInput(page)).not.toHaveAttribute('readonly');
  await expect(terminalInput(page)).toBeFocused();
}

/**
 * コマンドを実行し、処理が終わるまで待つ。
 *
 * @param page 対象のページ。
 * @param command 実行するコマンド。
 */
export async function run(page: Page, command: string): Promise<void> {
  // 開いた直後のフォーカスの移動 (タイマー) が終わる前に打つと、移動が入力を奪う。ダイアログの中にフォーカスが移るまで待つ。
  await expect
    .poll(() =>
      terminal(page).evaluate((el) => el.contains(document.activeElement)),
    )
    .toBe(true);
  await terminalInput(page).fill(command);
  await terminalInput(page).press('Enter');
  await expectOutputAfterLastCommand(page);
  await waitForTerminalIdle(page);
}

/**
 * 要素の大きさを、表示の拡大 (開く動きの `scale`) の影響を除いて返す。
 *
 * @param target 測る要素。
 * @returns 幅と高さ (px)。
 */
export async function layoutSize(
  target: Locator,
): Promise<{ width: number; height: number }> {
  return target.evaluate((element: HTMLElement) => ({
    width: element.offsetWidth,
    height: element.offsetHeight,
  }));
}
