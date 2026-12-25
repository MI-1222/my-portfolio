/**
 * fidelogic-vault の Playground の、状態の表示の E2E テスト。
 *
 * 状態機械と hex のパネルの畳み込みと、画面の上に貼り付く状態の帯を検査する。
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { STICKY_HEADER_HEIGHT } from '../src/components/islands/vault/hexReveal';
import { expect, test } from './fixtures';
import { expectTargetSizes } from './targetSizes';
import {
  attackCard,
  openAndCreateVault,
  submitUnlock,
  unlockVault,
  userPanel,
  showHexPanel,
  userStatus,
  VAULT_PATH,
  waitForSdk,
} from './vaultSteps';

test.describe('状態機械と hex のパネルの畳み込み', () => {
  /** 状態機械の、段階の一覧。 */
  const stages = (page: Page): Locator => page.locator('[data-lifecycle]');
  /** 状態機械の開閉のボタン。 */
  const lifecycleToggle = (page: Page): Locator =>
    page.getByRole('button', { name: '状態の一覧' });
  /** hex 表示の開閉のボタン。 */
  const hexToggle = (page: Page): Locator =>
    page.getByRole('button', { name: 'hex 表示' });
  /** hex 表示の枠。 */
  const hexFrame = (page: Page): Locator =>
    page.getByRole('region', { name: 'Vault ファイルの hex 表示' });

  test.describe('幅 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('初期は畳まれ、要約が見え、ボタンで開閉できる。', async ({ page }) => {
      await openAndCreateVault(page);

      for (const toggle of [lifecycleToggle(page), hexToggle(page)]) {
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      }
      await expectTargetSizes(
        page.locator('button[aria-controls]'),
        '開閉のボタン',
        { atLeast: 2 },
      );
      await expect(
        page.locator('[data-stage-summary="panel"]'),
        '状態機械の要約',
      ).toBeVisible();
      await expect(
        page.getByText(/^\d+ バイトを、区間ごとに色分けして表示できます。$/),
        'hex の要約',
      ).toBeVisible();
      await expect(stages(page).first(), '畳んだ状態機械').toBeHidden();
      await expect(hexFrame(page), '畳んだ hex').toBeHidden();

      await lifecycleToggle(page).click();
      await expect(lifecycleToggle(page)).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      await expect(stages(page).first()).toBeVisible();
      await lifecycleToggle(page).click();
      await expect(stages(page).first()).toBeHidden();

      await hexToggle(page).click();
      await expect(hexToggle(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(hexFrame(page)).toBeVisible();
      await hexToggle(page).click();
      await expect(hexFrame(page)).toBeHidden();
    });

    test('畳んだままでも、要約が現在の状態を示し、解錠で変わる。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const summary = page.locator('[data-stage-summary="panel"]');
      await expect(summary).toHaveText('セッションの段階: なし');

      await unlockVault(page);

      await expect(summary).toBeVisible();
      await expect(summary).toHaveText('セッションの段階: 解錠');
      await expect(stages(page).first()).toBeHidden();

      await userPanel(page).getByRole('button', { name: '施錠' }).click();
      await expect(summary).toHaveText('セッションの段階: 破棄');
    });

    test('hex の要約のバイト数が、保存で変わる実際の長さに追従する。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const length = async (): Promise<number> => {
        const summaryText = await page
          .getByText(/^\d+ バイトを、区間ごとに色分けして表示できます。$/)
          .textContent();
        const headerText = await page
          .locator('#hex-panel-heading')
          .locator('xpath=following-sibling::span')
          .textContent();
        const fromSummary = Number(summaryText?.match(/^(\d+) /)?.[1]);
        expect(fromSummary, '要約と見出しの数').toBe(
          Number(headerText?.match(/^(\d+) /)?.[1]),
        );
        return fromSummary;
      };
      const before = await length();

      await unlockVault(page);
      const panel = userPanel(page);
      await panel.getByLabel('タイトル').fill('e2e-summary-entry');
      await panel.getByRole('button', { name: '追加' }).click();
      await panel.getByRole('button', { name: '保存' }).click();
      await expect(userStatus(page)).toContainText('保存に成功。');

      await expect.poll(length).toBeGreaterThan(before);
    });

    test('Vault が無いとき、hex の要約が作成を促す。', async ({ page }) => {
      await page.goto(VAULT_PATH);
      await waitForSdk(page);

      await expect(
        page.getByText('Vault を作成すると、バイト列を表示できます。'),
      ).toBeVisible();
    });

    test('開くと、区間の一覧の見出しが 44px 以上で、横にあふれない。', async ({
      page,
      browserIssues,
    }) => {
      // axe の検査が、Google Fonts の読み込みを CSP で拒否される。a11y の E2E と同じく、検査の対象外にする。
      browserIssues.ignore(/Couldn't load preload assets/);
      browserIssues.ignore(
        /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
      );
      browserIssues.ignore(
        /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
      );
      await openAndCreateVault(page);
      await showHexPanel(page);
      await lifecycleToggle(page).click();

      await expectTargetSizes(
        page.locator('summary', { hasText: '区間の一覧' }),
        '区間の一覧の見出し',
        { atLeast: 1 },
      );
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        'ページの横のあふれ',
      ).toBeLessThanOrEqual(0);

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .include('main')
        // hex の区間の色のコントラスト不足は、畳み込みとは別の問題である。hex の枠だけを除く。
        .exclude('[aria-label="Vault ファイルの hex 表示"]')
        .analyze();
      expect(
        results.violations.map((violation) => violation.id),
        '開いた状態の axe の違反',
      ).toEqual([]);
    });
  });

  test('幅 639px のマウス操作でも、開いた後の区間の一覧の見出しが 44px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 844 });
    await openAndCreateVault(page);
    await showHexPanel(page);

    await expectTargetSizes(
      page.locator('summary', { hasText: '区間の一覧' }),
      '区間の一覧の見出し',
      { atLeast: 1 },
    );
  });

  test.describe('幅 768px のタッチ端末', () => {
    test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

    test('開いた後の区間の一覧の見出しが 44px 以上である。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await showHexPanel(page);

      await expectTargetSizes(
        page.locator('summary', { hasText: '区間の一覧' }),
        '区間の一覧の見出し',
        { atLeast: 1 },
      );
    });
  });

  test.describe('幅 320px', () => {
    test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

    test('両方を開いても、ページが横にあふれない。', async ({ page }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      await showHexPanel(page);
      await lifecycleToggle(page).click();
      await expect(stages(page).first()).toBeVisible();

      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        'ページの横のあふれ',
      ).toBeLessThanOrEqual(0);
    });
  });

  test.describe('幅の境界', () => {
    test('幅 1023px では畳み、1024px では畳まずにボタンも要約も出さない。', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1023, height: 800 });
      await openAndCreateVault(page);
      await expect(lifecycleToggle(page)).toBeVisible();
      await expect(hexToggle(page)).toBeVisible();
      await expect(page.locator('[data-stage-summary="panel"]')).toBeVisible();
      await expect(stages(page).first()).toBeHidden();
      await expect(hexFrame(page)).toBeHidden();

      await page.setViewportSize({ width: 1024, height: 800 });
      await expect(lifecycleToggle(page)).toBeHidden();
      await expect(hexToggle(page)).toBeHidden();
      await expect(page.locator('[data-stage-summary="panel"]')).toBeHidden();
      await expect(stages(page).first()).toBeVisible();
      await expect(hexFrame(page)).toBeVisible();
    });
  });
});

test.describe('状態の帯', () => {
  /** 状態の帯。 */
  const band = (page: Page): Locator => page.locator('[data-vault-state-band]');

  test.describe('幅 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('攻撃者のパネルまでスクロールしても、固定ヘッダーの直下に貼り付き、現在の状態を示す。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      await attackCard(page, '辞書攻撃').scrollIntoViewIfNeeded();
      await attackCard(page, '辞書攻撃').evaluate((element) => {
        window.scrollTo({
          top: element.getBoundingClientRect().top + window.scrollY - 300,
          behavior: 'instant',
        });
      });

      await expect(band(page)).toBeVisible();
      const box = await band(page).boundingBox();
      expect(box?.y, '帯の上端は、固定ヘッダーの直下').toBe(
        STICKY_HEADER_HEIGHT,
      );
      await expect(band(page)).toContainText('解錠中');
      await expect(band(page)).toContainText('変更なし');
      await expect(band(page)).toContainText('セッションの段階: 解錠');
      await expect(band(page)).toContainText('解錠に成功。');
    });

    test('操作の結果に合わせて、帯が更新される。', async ({ page }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      const panel = userPanel(page);
      await panel.getByLabel('タイトル').fill('e2e-band-entry');
      await panel.getByRole('button', { name: '追加' }).click();

      await expect(band(page)).toContainText('保存していない変更あり');
      await panel.getByRole('button', { name: '保存' }).click();
      await expect(band(page)).toContainText('変更なし');
      await panel.getByRole('button', { name: '施錠' }).click();
      await expect(band(page)).toContainText('施錠中');
      await expect(band(page)).toContainText('セッションの段階: 破棄');
    });

    test('失敗の結果が帯に出て、長い文でも 2 行までに収まる。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await submitUnlock(page, 'wrong-password');

      await expect(userStatus(page)).toContainText('解錠に失敗');
      await expect(band(page)).toContainText('解錠に失敗');
      await expect(band(page).locator('p'), '結果の文は 2 行まで').toHaveCSS(
        '-webkit-line-clamp',
        '2',
      );
    });

    test('長い結果の文でも、帯の文は 2 行までで、帯が画面の半分を占めない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      const panel = userPanel(page);
      await panel.getByLabel('タイトル').fill('e2e-band-long-message');
      await panel.getByRole('button', { name: '追加' }).click();
      await expect(userStatus(page)).toContainText('保存するまで');

      const message = band(page).locator('p');
      await expect(message).toContainText('保存するまで');
      const lines = await message.evaluate((element) => {
        const style = getComputedStyle(element);
        return (
          element.getBoundingClientRect().height / parseFloat(style.lineHeight)
        );
      });
      expect(lines, '文の行数').toBeLessThanOrEqual(2.01);
      expect((await band(page).boundingBox())?.height ?? 0).toBeLessThan(422);
    });

    test('支援技術には伝えず、フォーカスも受けない。', async ({ page }) => {
      await openAndCreateVault(page);

      await expect(band(page)).toHaveAttribute('aria-hidden', 'true');
      expect(
        await band(page)
          .locator('a, button, input, select, textarea, summary, [tabindex]')
          .count(),
      ).toBe(0);
    });
  });

  test.describe('画面の高さが低い横向き (750x400)', () => {
    test.use({ viewport: { width: 750, height: 400 }, hasTouch: true });

    test('場所を取らないよう、貼り付かない。', async ({ page }) => {
      await openAndCreateVault(page);

      await expect(band(page)).toBeVisible();
      await expect(band(page)).toHaveCSS('position', 'static');
    });
  });

  test.describe('画面の高さの境界 (幅 750px)', () => {
    test.use({ hasTouch: true });

    test('高さ 499px では貼り付かず、500px では貼り付く。', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 750, height: 499 });
      await openAndCreateVault(page);
      await expect(band(page), '高さ 499px').toHaveCSS('position', 'static');

      await page.setViewportSize({ width: 750, height: 500 });
      await expect(band(page), '高さ 500px').toHaveCSS('position', 'sticky');
    });
  });

  test.describe('幅の境界', () => {
    test('幅 1023px では出し、1024px では出さない。', async ({ page }) => {
      await page.setViewportSize({ width: 1023, height: 800 });
      await openAndCreateVault(page);
      await expect(band(page), '幅 1023px').toBeVisible();
      await expect(band(page)).toHaveCSS('position', 'sticky');

      await page.setViewportSize({ width: 1024, height: 800 });
      await expect(band(page), '幅 1024px').toBeHidden();
    });
  });
});
