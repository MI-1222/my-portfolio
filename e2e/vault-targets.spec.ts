/**
 * fidelogic-vault の Playground の、タップ対象と操作の確認の E2E テスト。
 *
 * タップ対象の大きさと切り替わり、取り返しのつかない操作の確認、負荷の注記を検査する。
 */
import { expect, test } from './fixtures';
import {
  MIN_TARGET_SIZE,
  expectTargetSizes,
  visibleBoxes,
} from './targetSizes';
import {
  attackCard,
  controls,
  openAndCreateVault,
  unlockVault,
  userPanel,
  showHexPanel,
  userStatus,
  VAULT_PATH,
  waitForSdk,
} from './vaultSteps';

test.describe('幅 390px のタップ対象', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('作成前の操作部 (作成、リカバリーコードの確認) が 44px 以上である。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);
    // 利用者のパネルの、作成の欄の入力欄と作成のボタン。
    await expectTargetSizes(panel.locator('button, input'), '作成前の操作部', {
      atLeast: 2,
    });

    await panel.getByLabel('マスターパスワード').fill('e2e-password');
    await panel.getByRole('button', { name: '作成' }).click();
    await expect(panel.getByRole('button', { name: '控えた' })).toBeVisible();
    await expectTargetSizes(panel.locator('button'), '確認の操作部', {
      atLeast: 1,
    });
  });

  test('施錠中の操作部 (タブ、解錠、攻撃のボタンと選択欄、書き換えの後の元に戻す、折りたたみ) が 44px 以上である。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    // 保存して世代を進め、巻き戻しの選択欄と「置き換える」を出す。
    await unlockVault(page);
    await userPanel(page).getByRole('button', { name: '保存' }).click();
    await expect(userStatus(page)).toContainText('保存に成功。');
    await userPanel(page).getByRole('button', { name: '施錠' }).click();
    await expect(
      userPanel(page).getByText('施錠中', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: '置き換える' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '改ざんする' }).click();
    await expect(page.getByRole('button', { name: '元に戻す' })).toBeVisible();

    // 施錠中の画面と攻撃者のパネルにある、ボタン、入力欄、選択欄、折りたたみの全部。
    await expectTargetSizes(controls(page), '施錠中の操作部', { atLeast: 24 });
  });

  test('解錠中の操作部 (保存、施錠、追加の欄) が 44px 以上である。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    await unlockVault(page);

    await expectTargetSizes(controls(page), '解錠中の操作部', { atLeast: 26 });
  });

  test('Vault を捨てる確認の操作部が 44px 以上である。', async ({ page }) => {
    await openAndCreateVault(page);
    const panel = userPanel(page);
    await panel.getByRole('button', { name: 'Vault を捨てて作り直す' }).click();

    await expectTargetSizes(
      panel
        .getByRole('group', { name: 'Vault を捨てる操作の確認' })
        .locator('button'),
      '確認の操作部',
      { atLeast: 2 },
    );
  });
});

test.describe('タップ対象の大きさの切り替わり', () => {
  test('幅 639px では、タッチ操作でなくても 44px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 844 });
    await openAndCreateVault(page);

    await expectTargetSizes(controls(page), '幅 639px の操作部', {
      atLeast: 24,
    });
  });

  test('幅 640px のマウス操作では、従来の大きさである。', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 844 });
    await openAndCreateVault(page);
    await showHexPanel(page);
    const panel = userPanel(page);

    const [unlock] = await visibleBoxes(
      panel.getByRole('button', { name: '解錠' }),
    );
    const [tab] = await visibleBoxes(
      panel.getByRole('button', { name: 'パスワード', exact: true }),
    );
    const [summary] = await visibleBoxes(
      page.locator('summary', { hasText: '区間の一覧' }),
    );
    const [field] = await visibleBoxes(panel.getByLabel('マスターパスワード'));
    const [discard] = await visibleBoxes(
      panel.getByRole('button', { name: 'Vault を捨てて作り直す' }),
    );
    const [provenance] = await visibleBoxes(
      page.locator('summary', { hasText: 'この記録の取得条件' }),
    );
    // 従来の高さ (ボタン 34px、タブ 24px、入力欄 41px、折りたたみ 32px) から、大きく外れていない。
    expect(unlock?.height).toBeGreaterThanOrEqual(30);
    expect(unlock?.height).toBeLessThan(40);
    expect(discard?.height).toBeGreaterThanOrEqual(30);
    expect(discard?.height).toBeLessThan(40);
    expect(field?.height).toBeLessThan(MIN_TARGET_SIZE);
    expect(tab?.height).toBeLessThan(30);
    expect(summary?.height).toBeLessThan(40);
    expect(provenance?.height).toBeLessThan(MIN_TARGET_SIZE);
  });

  test.describe('幅 768px のタッチ端末', () => {
    test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

    test('幅 640px 以上でも、操作部が 44px 以上である。', async ({ page }) => {
      await openAndCreateVault(page);

      await expectTargetSizes(controls(page), '幅 768px のタッチ端末の操作部', {
        atLeast: 24,
      });
    });
  });
});

test.describe('Vault を捨てる操作', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('解錠のボタンと離れていて、1 度押しただけでは捨てない。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    const panel = userPanel(page);
    const discard = panel.getByRole('button', {
      name: 'Vault を捨てて作り直す',
    });
    const unlockRect = await panel
      .getByRole('button', { name: '解錠' })
      .boundingBox();
    const discardRect = await discard.boundingBox();
    expect(unlockRect).not.toBeNull();
    expect(discardRect).not.toBeNull();
    // 解錠のボタンの下端と、捨てるボタンの上端の間隔。誤って押さない距離をとる。
    const gap =
      (discardRect?.y ?? 0) -
      ((unlockRect?.y ?? 0) + (unlockRect?.height ?? 0));
    expect(gap).toBeGreaterThanOrEqual(16);

    await discard.click();

    await expect(panel.getByText('元には戻せません。')).toBeVisible();
    // 確認の間は、Vault がそのまま残っている。
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: '解錠' })).toBeVisible();
  });

  test('確認では、やめるにフォーカスが移り、やめると元のボタンに戻って Vault が残る。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    const panel = userPanel(page);
    await panel.getByRole('button', { name: 'Vault を捨てて作り直す' }).click();

    const cancel = panel.getByRole('button', { name: 'やめる' });
    await expect(cancel).toBeFocused();
    await expect(cancel).toHaveAccessibleDescription(
      'Vault とリカバリーコードを捨てます。元には戻せません。',
    );
    await cancel.click();

    await expect(
      panel.getByRole('button', { name: 'Vault を捨てて作り直す' }),
    ).toBeFocused();
    await expect(panel.getByText('元には戻せません。')).toBeHidden();
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
  });

  test('確認で捨てるを押すと、Vault を捨てて作成の画面に戻る。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    const panel = userPanel(page);
    await panel.getByRole('button', { name: 'Vault を捨てて作り直す' }).click();
    await panel.getByRole('button', { name: '捨てる' }).click();

    await expect(panel.getByText('Vault なし', { exact: true })).toBeVisible();
    await expect(userStatus(page)).toContainText(
      '保管していた Vault を捨てました。',
    );
  });
});

test.describe('Argon2id の負荷の注記', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('辞書攻撃と失敗を流す操作の、実行のボタンより前に出ている。', async ({
    page,
  }) => {
    await openAndCreateVault(page);

    for (const [title, button, notice] of [
      ['辞書攻撃', /件を試す/, '候補1件ごとに'],
      [
        '認証の失敗の一様性と所要時間',
        /失敗を流す/,
        '誤ったパスワードの解錠は',
      ],
    ] as const) {
      const card = attackCard(page, title);
      const note = card.getByText(notice, { exact: false });
      await expect(note, `${title}の注記`).toContainText(
        '約 46 MiB のメモリでArgon2idを計算します。端末によっては、時間がかかります。',
      );
      const noteBox = await note.boundingBox();
      const buttonBox = await card
        .getByRole('button', { name: button })
        .boundingBox();
      expect(noteBox, `${title}の注記の位置`).not.toBeNull();
      expect(buttonBox, `${title}のボタンの位置`).not.toBeNull();
      expect(noteBox?.y ?? 0, `${title}の注記は、ボタンより上`).toBeLessThan(
        buttonBox?.y ?? 0,
      );
    }
  });
});
