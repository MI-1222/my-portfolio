/**
 * タッチ端末での、入力欄の文字の大きさの E2E テスト。
 *
 * iOS の Safari は、16px 未満の入力欄にフォーカスするとページを自動で拡大する。
 * 実機の拡大は Playwright で再現できないため、入力方式が粗い (`pointer: coarse`) 環境で、入力欄の計算後の文字の大きさが 16px になることを確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import { TERMINAL_INPUT_ID } from '../src/components/islands/terminal/terminalKeys';
import { expect, gotoHydrated, test } from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';
import { setRootFontScale } from './reflow';

/** iOS の Safari が、自動で拡大しない文字の大きさの下限 (px)。 */
const MIN_INPUT_FONT_SIZE = 16;

/**
 * 入力欄の、計算後の文字の大きさを返す。
 *
 * @param field 入力欄。
 * @returns 文字の大きさ (px)。
 */
async function fontSizeOf(field: Locator): Promise<number> {
  return field.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
}

/**
 * 入力欄の文字の大きさが、自動で拡大されない大きさであることを確かめる。
 *
 * @param field 入力欄。
 */
async function expectNoZoomFontSize(field: Locator): Promise<void> {
  await expect(field).toBeVisible();
  expect(await fontSizeOf(field)).toBeGreaterThanOrEqual(MIN_INPUT_FONT_SIZE);
}

/**
 * ターミナルを開く。
 *
 * @param page 対象のページ。
 */
async function openTerminal(page: Page): Promise<void> {
  await page
    .getByRole('banner')
    .getByRole('button', { name: 'ターミナルを開く' })
    .click();
}

test.describe('タッチ端末', () => {
  test.use({ viewport: MOBILE_VIEWPORT, hasTouch: true });

  test('ターミナルの入力欄が、16px 以上である。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await openTerminal(page);

    await expectNoZoomFontSize(page.locator(`#${TERMINAL_INPUT_ID}`));
  });

  test('コマンドパレットの検索欄が、16px 以上である。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await page.evaluate(() => window.dispatchEvent(new Event('open-cmdk')));

    await expectNoZoomFontSize(
      page
        .getByRole('dialog', { name: 'コマンドパレット' })
        .getByRole('combobox'),
    );
  });

  test('fidelogic-vault の入力欄が、16px 以上である。', async ({ page }) => {
    await gotoHydrated(page, playgroundPath('fidelogic-vault'));

    await expectNoZoomFontSize(page.getByLabel('マスターパスワード'));
  });

  test('sokuto のライブ推論の入力欄 (select、textarea、入力) が、16px 以上である。', async ({
    page,
  }) => {
    // 準備完了の状態を模した応答で、入力欄を表示する。通信は Worker に届かない。
    await page.route('**/api/sokuto/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          turnstileSiteKey: '1x00000000000000000000AA',
          session: { remainingJudges: 20, expiresAt: Date.now() + 600_000 },
          instance: { phase: 'ready' },
          dailyJudgesExhausted: false,
        }),
      }),
    );
    await gotoHydrated(page, playgroundPath('sokuto'));
    const radio = page.getByRole('radio', { name: /^ライブ推論/u });
    await page.locator('label').filter({ has: radio }).click();
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');

    const form = page.getByRole('region', { name: '入力' });
    // 3 種類 (select、textarea、1 行の入力) のどれもが、検査の対象に含まれる。
    for (const selector of ['select', 'textarea', 'input[type="text"]']) {
      const fields = form.locator(selector);
      expect(await fields.count(), `${selector} の数`).toBeGreaterThan(0);
      for (const field of await fields.all()) {
        await expectNoZoomFontSize(field);
      }
    }
  });

  test('ターミナルのプロンプトと入力欄が、同じ大きさで同じ行に並び、Quick の帯の先頭が画面の中に見える。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await openTerminal(page);

    const input = page.locator(`#${TERMINAL_INPUT_ID}`);
    const prompt = page.getByText('guest@mi1222:~$', { exact: true }).last();
    expect(await fontSizeOf(prompt)).toBe(await fontSizeOf(input));
    const viewport = page.viewportSize()!;
    const inputBox = (await input.boundingBox())!;
    const promptBox = (await prompt.boundingBox())!;
    expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(viewport.width);
    expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(viewport.height);
    // 同じ行に並ぶ (縦の位置の差が、行の高さより小さい)。
    expect(Math.abs(inputBox.y - promptBox.y)).toBeLessThan(promptBox.height);
    expect(inputBox.x).toBeGreaterThan(promptBox.x + promptBox.width);
    // 帯の先頭 (Quick: と最初のチップ) が、左端で切れていない。
    const firstChip = page.getByRole('button', { name: 'help', exact: true });
    const chipBox = (await firstChip.boundingBox())!;
    expect(chipBox.x).toBeGreaterThanOrEqual(0);
    expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(viewport.width);
    expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(viewport.height);
  });

  test('ルートの文字を 200% に拡大しても、ターミナルの入力欄は画面の中に収まり、入力できる幅を持つ。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await setRootFontScale(page, 200);
    await openTerminal(page);

    const input = page.locator(`#${TERMINAL_INPUT_ID}`);
    // 拡大した大きさ (2rem) より小さくならない。
    expect(await fontSizeOf(input)).toBeGreaterThanOrEqual(32);
    const box = (await input.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    // プロンプトと同じ行に押し込まず、入力欄が次の行へ折り返して、128px 以上の幅を保つ。
    expect(box.width).toBeGreaterThanOrEqual(128);
  });

  test('ルートの文字を 75% に縮めても、入力欄とプロンプトは 16px 以上である。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await setRootFontScale(page, 75);
    await openTerminal(page);

    const input = page.locator(`#${TERMINAL_INPUT_ID}`);
    await expectNoZoomFontSize(input);
    const prompt = page.getByText('guest@mi1222:~$', { exact: true }).last();
    expect(await fontSizeOf(prompt)).toBe(await fontSizeOf(input));
  });

  test('幅 768px (iPad の縦向きなど) でも、入力欄が 16px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoHydrated(page, '/');
    await openTerminal(page);

    await expectNoZoomFontSize(page.locator(`#${TERMINAL_INPUT_ID}`));
  });
});

test.describe('マウス操作の端末', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  test('ターミナルの入力欄は、従来の大きさのままである。', async ({ page }) => {
    await gotoHydrated(page, '/');
    await openTerminal(page);

    const input = page.locator(`#${TERMINAL_INPUT_ID}`);
    expect(await fontSizeOf(input)).toBe(12);
    // プロンプトも従来の大きさのままで、入力欄と同じである。
    const prompt = page.getByText('guest@mi1222:~$', { exact: true }).last();
    expect(await fontSizeOf(prompt)).toBe(12);
  });

  test('幅 1280px でも、ターミナルの入力欄は従来の 14px のままである。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoHydrated(page, '/');
    await openTerminal(page);

    expect(await fontSizeOf(page.locator(`#${TERMINAL_INPUT_ID}`))).toBe(14);
  });
});
