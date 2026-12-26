/**
 * ボタンを押した後に、フォーカスがページの先頭へ外れないことの E2E テスト。
 *
 * 押したボタンが無効になる、または要素ごと消えると、フォーカスは `body` へ外れ、
 * キーボードと読み上げの利用者は、操作していた場所を失う。
 * 操作は、フォーカスを置いて Enter を押すキーボードの経路で行う。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  attackCard,
  createVault,
  PASSWORD,
  unlockVault,
  userPanel,
  userStatus,
  VAULT_PATH,
  waitForSdk,
} from './vaultSteps';

/** 鍵の導出 (Argon2id) を挟む表示を待つ時間。並列の実行では、既定の時間を超えることがある。 */
const DERIVATION = { timeout: 20_000 } as const;

/** 要素にフォーカスを置いて、Enter で押す。 */
async function activate(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Enter');
}

test.describe('Vault の利用者のパネル', () => {
  test('画面の外へ移っている間に画面が切り替わっても、パネルまで引き戻さない。', async ({
    page,
  }) => {
    // 滑らかなスクロールの途中で判定しないよう、移動をすぐに終える設定にする。
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);
    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    // 作成 (非同期) が終わる前に、ページの末尾へ移る。
    await panel
      .getByRole('button', { name: '作成' })
      .evaluate((button: HTMLButtonElement) => {
        button.focus();
        button.click();
        window.scrollTo({
          top: document.body.scrollHeight,
          behavior: 'instant',
        });
      });

    const heading = panel.getByRole('heading', { name: '利用者のパネル' });
    await expect(heading).toBeFocused(DERIVATION);
    await expect(heading).not.toBeInViewport();
  });

  test('画面が切り替わる操作の後はパネルの見出しに、同じ画面に残る操作の後は押したボタンに、フォーカスがある。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);
    const heading = panel.getByRole('heading', { name: '利用者のパネル' });

    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await activate(page, panel.getByRole('button', { name: '作成' }));
    await expect(panel.getByRole('button', { name: '控えた' })).toBeVisible(
      DERIVATION,
    );
    await expect(heading).toBeFocused();

    await activate(page, panel.getByRole('button', { name: '控えた' }));
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
    await expect(heading).toBeFocused();

    const unlock = panel.getByRole('button', { name: '解錠' });
    await panel.getByLabel('マスターパスワード').fill('wrong-password');
    await activate(page, unlock);
    await expect(userStatus(page)).toContainText(
      'authenticationFailed',
      DERIVATION,
    );
    await expect(unlock).toBeFocused();

    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await activate(page, unlock);
    await expect(panel.getByText('解錠中', { exact: true })).toBeVisible(
      DERIVATION,
    );
    await expect(heading).toBeFocused();

    const add = panel.getByRole('button', { name: '追加' });
    await panel.getByLabel('タイトル').fill('例');
    await activate(page, add);
    await expect(panel.getByText('例', { exact: true })).toBeVisible();
    await expect(add).toBeFocused();

    const save = panel.getByRole('button', { name: '保存' });
    await activate(page, save);
    await expect(panel.getByText('変更なし')).toBeVisible();
    await expect(save).toBeFocused();

    await activate(page, panel.getByRole('button', { name: '施錠' }));
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
    await expect(heading).toBeFocused();

    await activate(
      page,
      panel.getByRole('button', { name: 'Vault を捨てて作り直す' }),
    );
    // 確認を出した直後の「やめる」への移動を待つ。待たないと、後から移動して、押す先が入れ替わる。
    await expect(panel.getByRole('button', { name: 'やめる' })).toBeFocused();
    await activate(page, panel.getByRole('button', { name: '捨てる' }));
    await expect(panel.getByRole('button', { name: '作成' })).toBeVisible();
    await expect(heading).toBeFocused();
  });
});

test.describe('Vault の攻撃のカード', () => {
  test('幅の狭い画面で書く攻撃をしても、フォーカスのある見出しが貼り付いた部品に隠れない。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);
    const tamper = attackCard(page, '1 バイトの改ざん');
    const button = tamper.getByRole('button', { name: '改ざんする' });
    const heading = tamper.getByRole('heading', { name: '1 バイトの改ざん' });
    // ボタンを画面の上端の近くに置き、カードの見出しが固定した部品の裏になる位置にする。
    await button.evaluate((element) => {
      window.scrollBy({
        top: element.getBoundingClientRect().top - 150,
        behavior: 'instant',
      });
    });

    await activate(page, button);

    await expect(heading).toBeFocused();
    await expect
      .poll(async () => {
        const band = await page
          .locator('[data-vault-state-band]')
          .boundingBox();
        const box = await heading.boundingBox();
        return box!.y - (band!.y + band!.height);
      })
      .toBeGreaterThanOrEqual(0);
  });

  test('改ざんと巻き戻しの操作の後も、フォーカスはカードの中にある。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);

    const tamper = attackCard(page, '1 バイトの改ざん');
    const tamperButton = tamper.getByRole('button', { name: '改ざんする' });
    await activate(page, tamperButton);
    await expect(
      tamper.getByRole('button', { name: '元に戻す' }),
    ).toBeVisible();
    const tamperHeading = tamper.getByRole('heading', {
      name: '1 バイトの改ざん',
    });
    await expect(tamperHeading).toBeFocused();
    await expect(tamperButton).toHaveAccessibleDescription(/元に戻してから/u);

    await activate(page, tamper.getByRole('button', { name: '元に戻す' }));
    await expect(tamper.getByRole('button', { name: '元に戻す' })).toHaveCount(
      0,
    );
    await expect(tamperHeading).toBeFocused();

    await unlockVault(page);
    await userPanel(page).getByRole('button', { name: '保存' }).click();
    await userPanel(page).getByRole('button', { name: '施錠' }).click();
    await expect(
      userPanel(page).getByText('施錠中', { exact: true }),
    ).toBeVisible();

    const rollback = attackCard(page, '巻き戻し');
    await activate(page, rollback.getByRole('button', { name: '置き換える' }));
    await expect(
      rollback.getByRole('button', { name: '元に戻す' }),
    ).toBeVisible();
    await expect(
      rollback.getByRole('heading', { name: '巻き戻し' }),
    ).toBeFocused();
  });

  test('攻撃の実行、記録の再生、辞書攻撃の後も、押したボタンにフォーカスが残る。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);

    const locked = attackCard(page, '施錠中と破棄したセッションの呼び出し');
    const call = locked.getByRole('button', { name: '呼び出す' });
    await activate(page, call);
    await expect(locked.getByText(/施錠中の拒否は/u)).toBeVisible();
    await expect(call).toBeFocused();

    const replay = attackCard(page, '線形メモリの走査 (記録の再生)');
    const all = replay.getByRole('button', { name: '全行を表示' });
    await activate(page, all);
    await expect(all).toBeDisabled();
    await expect(all).toBeFocused();
    const clear = replay.getByRole('button', { name: 'Clear' });
    await activate(page, clear);
    await expect(clear).toBeDisabled();
    await expect(clear).toBeFocused();

    const dictionary = attackCard(page, '辞書攻撃');
    const start = dictionary.getByRole('button', { name: /件を試す$/u });
    await activate(page, start);
    await expect(start).toBeDisabled();
    await expect(start).toBeFocused();
    const cancel = dictionary.getByRole('button', { name: '中止' });
    await activate(page, cancel);
    await expect(dictionary.getByText(/中止しました/u)).toBeVisible();
    await expect(cancel).toBeDisabled();
    await expect(cancel).toBeFocused();
  });
});
