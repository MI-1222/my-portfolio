/**
 * fidelogic-vault の Playground の、幅の狭い画面での操作の E2E テスト。
 *
 * タップ対象の大きさ、取り返しのつかない操作の確認、操作と結果の位置関係を検査する。
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ASSURANCE_ROWS } from '../src/components/islands/vault/assuranceMatrix';
import { STICKY_HEADER_HEIGHT } from '../src/components/islands/vault/hexReveal';
import { expect, test } from './fixtures';
import {
  attackCard,
  controls,
  expectTargetSizes,
  openAndCreateVault,
  unlockVault,
  userPanel,
  userStatus,
  visibleBoxes,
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
    await expectTargetSizes(
      panel.locator('button, input'),
      '作成前の操作部',
      2,
    );

    await panel.getByLabel('マスターパスワード').fill('e2e-password');
    await panel.getByRole('button', { name: '作成' }).click();
    await expect(panel.getByRole('button', { name: '控えた' })).toBeVisible();
    await expectTargetSizes(panel.locator('button'), '確認の操作部', 1);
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
    await expectTargetSizes(controls(page), '施錠中の操作部', 24);
  });

  test('解錠中の操作部 (保存、施錠、追加の欄) が 44px 以上である。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    await unlockVault(page);

    await expectTargetSizes(controls(page), '解錠中の操作部', 26);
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
      2,
    );
  });
});

test.describe('タップ対象の大きさの切り替わり', () => {
  test('幅 639px では、タッチ操作でなくても 44px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 844 });
    await openAndCreateVault(page);

    await expectTargetSizes(controls(page), '幅 639px の操作部', 24);
  });

  test('幅 640px のマウス操作では、従来の大きさである。', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 844 });
    await openAndCreateVault(page);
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
    expect(field?.height).toBeLessThan(44);
    expect(tab?.height).toBeLessThan(30);
    expect(summary?.height).toBeLessThan(40);
    expect(provenance?.height).toBeLessThan(44);
  });

  test.describe('幅 768px のタッチ端末', () => {
    test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

    test('幅 640px 以上でも、操作部が 44px 以上である。', async ({ page }) => {
      await openAndCreateVault(page);

      await expectTargetSizes(
        controls(page),
        '幅 768px のタッチ端末の操作部',
        24,
      );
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

/** hex の説明の案内の文言。 */
const HEX_HINT =
  'バイトをタップ(またはカーソルを合わせる)と、その区間の説明が出ます。';

test.describe('hex 表示', () => {
  test.describe('横向きの画面 (750x342)', () => {
    // 動きを減らす設定にして、画面を移す動作を即座に反映させる。移動の途中で測らないため。
    test.use({
      viewport: { width: 750, height: 342 },
      hasTouch: true,
      reducedMotion: 'reduce',
    });

    test('枠が画面の下端に近い位置でタップしても、説明が画面に入り、タップしたバイトも見えている。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const hex = page.getByRole('region', {
        name: 'Vault ファイルの hex 表示',
      });
      const frameHeight = (await hex.boundingBox())?.height ?? 0;
      expect(frameHeight, '枠の高さ').toBeLessThan(342 / 2);
      // 枠の下端を、画面の下端の 8px 手前に置く。説明の欄は、画面の外になる。
      await hex.evaluate((element, height) => {
        const top = element.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - (342 - height - 8), behavior: 'instant' });
      }, frameHeight);
      const explanation = hex.locator('xpath=../following-sibling::div[1]');
      expect((await explanation.boundingBox())?.y ?? 0).toBeGreaterThan(342);

      const run = hex.locator('span.inline-block > span').first();
      await run.tap();

      await expect(explanation).toContainText('オフセット');
      await expect
        .poll(async () => {
          const box = await explanation.boundingBox();
          return (box?.y ?? 0) + (box?.height ?? 0);
        }, '説明の下端が、画面の高さ以内')
        .toBeLessThanOrEqual(342);
      const runBox = await run.boundingBox();
      expect(runBox?.y ?? 0, 'タップしたバイトの上端').toBeGreaterThanOrEqual(
        STICKY_HEADER_HEIGHT,
      );
      expect(
        (runBox?.y ?? 0) + (runBox?.height ?? 0),
        'タップしたバイトの下端',
      ).toBeLessThanOrEqual(342);
    });

    test('どの区間をタップしても、説明が表示され、画面に収まる。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const hex = page.getByRole('region', {
        name: 'Vault ファイルの hex 表示',
      });
      const explanation = hex.locator('xpath=../following-sibling::div[1]');
      const runs = hex.locator('span.inline-block > span');
      const total = await runs.count();
      expect(total, '区間の数').toBeGreaterThanOrEqual(9);

      const texts = new Set<string>();
      for (let index = 0; index < total; index += 1) {
        // 毎回、枠の下端を画面の下端の近くへ戻し、説明の欄が画面の外にある状態から始める。
        await hex.evaluate((element) => {
          const { top, height } = element.getBoundingClientRect();
          window.scrollTo({
            top: window.scrollY + top - (342 - height - 8),
            behavior: 'instant',
          });
        });
        await runs.nth(index).tap();
        await expect(explanation).toContainText('オフセット');
        texts.add((await explanation.textContent()) ?? '');
        // 画面を移す動き (スクロール) が終わるのを待ってから測る。
        await expect
          .poll(async () => {
            const box = await explanation.boundingBox();
            return (box?.y ?? 0) + (box?.height ?? 0);
          }, `${index} 番目の区間の説明の下端`)
          .toBeLessThanOrEqual(342);
        expect(
          (await explanation.boundingBox())?.y ?? 0,
        ).toBeGreaterThanOrEqual(STICKY_HEADER_HEIGHT);
      }
      // 説明の長さが異なる、複数の種類の区間を確かめている。
      expect(texts.size).toBeGreaterThanOrEqual(5);
    });

    test('区間の一覧の行が、タッチ端末では幅 640px 以上でも 44px 以上である。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await page.locator('summary', { hasText: '区間の一覧' }).click();

      await expectTargetSizes(
        page.locator('details tbody tr'),
        '区間の一覧の行',
        9,
      );
    });
  });

  test.describe('マウス操作の低い画面 (750x342)', () => {
    // 動きを減らす設定にして、画面を移す動作が起きるなら、即座に起きるようにする。
    test.use({
      viewport: { width: 750, height: 342 },
      reducedMotion: 'reduce',
    });

    test('カーソルを合わせても、クリックしても、画面は動かない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const hex = page.getByRole('region', {
        name: 'Vault ファイルの hex 表示',
      });
      const frameHeight = (await hex.boundingBox())?.height ?? 0;
      // 枠の下端を、画面の下端の 8px 手前に置く。説明の欄は、画面の外になる。
      await hex.evaluate((element, height) => {
        const top = element.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - (342 - height - 8), behavior: 'instant' });
      }, frameHeight);
      const scrollBefore = await page.evaluate(() => window.scrollY);
      const run = hex.locator('span.inline-block > span').first();
      const explanation = hex.locator('xpath=../following-sibling::div[1]');
      // 操作の前は、説明の欄が画面の外にある。
      expect((await explanation.boundingBox())?.y ?? 0).toBeGreaterThan(342);

      await run.hover();
      await expect(explanation).toContainText('オフセット');
      await run.click();
      // 画面を移す動作が起きるなら、即座に反映される。描画を 2 回待ってから、位置を比べる。
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );

      expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
      await expect(explanation).toContainText('オフセット');
    });
  });

  test.describe('幅 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('案内の文言がタップを前提にしていて、区間の一覧の行が 44px 以上である。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await expect(page.getByText(HEX_HINT)).toBeVisible();

      await page.locator('summary', { hasText: '区間の一覧' }).click();
      await expectTargetSizes(
        page.locator('details tbody tr'),
        '区間の一覧の行',
        9,
      );
    });
  });

  test('幅 639px のマウス操作でも、区間の一覧の行が 44px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 844 });
    await openAndCreateVault(page);
    await page.locator('summary', { hasText: '区間の一覧' }).click();

    await expectTargetSizes(
      page.locator('details tbody tr'),
      '区間の一覧の行',
      9,
    );
  });

  test.describe('デスクトップ (1280x800、マウス)', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('枠の高さが 384px で、区間の一覧の行が従来の高さである。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const hex = page.getByRole('region', {
        name: 'Vault ファイルの hex 表示',
      });
      expect((await hex.boundingBox())?.height).toBe(384);

      await page.locator('summary', { hasText: '区間の一覧' }).click();
      const [row] = await visibleBoxes(page.locator('details tbody tr'));
      expect(row?.height).toBeLessThan(30);
    });
  });

  test('幅 640px のマウス操作では、区間の一覧の行が従来の高さである。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 844 });
    await openAndCreateVault(page);
    await page.locator('summary', { hasText: '区間の一覧' }).click();

    const [row] = await visibleBoxes(page.locator('details tbody tr'));
    expect(row?.height).toBeLessThan(30);
  });

  test('画面が低くても (1280x420)、画面の高さに応じて、枠が縮む。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await openAndCreateVault(page);
    const hex = page.getByRole('region', { name: 'Vault ファイルの hex 表示' });

    // 画面の高さから、固定ヘッダーと説明の欄の分を引いた高さ (下限は 8rem)。
    const height = (await hex.boundingBox())?.height ?? 0;
    expect(height).toBeLessThanOrEqual(420 - 208);
    expect(height).toBeGreaterThanOrEqual(128);
  });

  test('画面がさらに低くても (1280x300)、枠は 8rem (128px) より縮まない。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 300 });
    await openAndCreateVault(page);
    const hex = page.getByRole('region', { name: 'Vault ファイルの hex 表示' });

    expect((await hex.boundingBox())?.height).toBe(128);
  });
});

/** 横にスクロールできる枠の案内の文言。 */
const SCROLL_HINT = '← 横にスクロールできます';

/**
 * 横にスクロールする枠について、手がかりと操作を確かめる。
 *
 * @param page 対象のページ。
 * @param region 枠。
 * @param label 失敗時の説明に使う枠の名前。
 */
async function expectScrollableRegion(
  page: Page,
  region: Locator,
  label: string,
): Promise<void> {
  await expect(region, `${label}の枠`).toBeVisible();
  await expect(region, `${label}は、キーボードで届く`).toHaveAttribute(
    'tabindex',
    '0',
  );
  await expect
    .poll(
      () =>
        region.evaluate((element) =>
          getComputedStyle(element)
            .getPropertyValue('--scroll-fade-end')
            .trim(),
        ),
      { message: `${label}は、右の端に薄れの幅を掛ける` },
    )
    .toBe('1.5rem');
  await expect(region, `${label}は、右に続きがあることを示す`).toHaveAttribute(
    'data-fade-end',
    'true',
  );
  await expect(region, `${label}は、先頭では左の薄れが無い`).toHaveAttribute(
    'data-fade-start',
    'false',
  );
  await expect(
    region.locator('xpath=..').getByText(SCROLL_HINT),
    `${label}の案内`,
  ).toBeVisible();

  // キーボードで枠に届き、矢印キーでスクロールできる。
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => region.evaluate((element) => element.scrollLeft), {
      message: `${label}は、矢印キーでスクロールする`,
    })
    .toBeGreaterThan(0);
  await expect(region, `${label}は、動かすと左の薄れが出る`).toHaveAttribute(
    'data-fade-start',
    'true',
  );

  // 末尾まで動かすと、右の薄れが消える。案内は、スクロールできるあいだは出したままにする。
  await region.evaluate((element) => {
    element.scrollTo({ left: element.scrollWidth, behavior: 'instant' });
  });
  await expect(region, `${label}は、末尾では右の薄れが無い`).toHaveAttribute(
    'data-fade-end',
    'false',
  );
  await expect(
    region.locator('xpath=..').getByText(SCROLL_HINT),
    `${label}の案内は、スクロールできるあいだは出したままにする`,
  ).toBeVisible();
}

test.describe('横にスクロールする枠', () => {
  test.describe('幅 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('メタデータの戻り値、API の表、辞書攻撃の表、hex が、手がかりとキーボードで届く枠を持つ。', async ({
      page,
    }) => {
      await openAndCreateVault(page);

      const metadataCard = attackCard(page, 'メタデータの読み取り');
      await metadataCard.getByRole('button', { name: '読み取る' }).click();
      await expectScrollableRegion(
        page,
        metadataCard.getByRole('region', {
          name: 'readVaultMetadata の戻り値 (横にスクロールできる)',
        }),
        'メタデータの戻り値',
      );

      const privilegedCard = attackCard(page, '再認証の無い特権操作');
      await privilegedCard
        .getByRole('button', { name: '特権操作を呼ぶ' })
        .click();
      await expectScrollableRegion(
        page,
        privilegedCard.getByRole('region', {
          name: '再認証の無い特権操作の手順の結果の表 (横にスクロールできる)',
        }),
        '手順の結果の表',
      );

      const dictionaryCard = attackCard(page, '辞書攻撃');
      await dictionaryCard.getByRole('button', { name: /件を試す/ }).click();
      await expectScrollableRegion(
        page,
        dictionaryCard.getByRole('region', {
          name: '辞書攻撃の試行の表 (横にスクロールできる)',
        }),
        '辞書攻撃の表',
      );

      await expectScrollableRegion(
        page,
        page.getByRole('region', { name: 'Vault ファイルの hex 表示' }),
        'hex 表示',
      );

      await expectScrollableRegion(
        page,
        page.getByRole('region', {
          name: '保証のマトリクス (横にスクロールできる)',
        }),
        '保証のマトリクス',
      );

      // 攻撃の実行後に現れた枠も、キーボードで届く (axe の検査は、ページを開いた直後しか見ない)。
      const results = await new AxeBuilder({ page })
        .withRules(['scrollable-region-focusable'])
        .analyze();
      expect(
        results.violations.map((violation) => violation.id),
        'キーボードで届かないスクロール枠',
      ).toEqual([]);
    });

    test('失敗の一様性の表が、手がかりとキーボードで届く枠を持ち、先頭の列が潰れない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);

      const card = attackCard(page, '認証の失敗の一様性と所要時間');
      await card.getByRole('button', { name: /失敗を流す/ }).click();
      const table = card.getByRole('region', {
        name: '失敗の種類ごとの識別子と所要時間の表 (横にスクロールできる)',
      });
      await expect(table).toBeVisible();
      expect(
        (await table.locator('tbody td:first-child').first().boundingBox())
          ?.width ?? 0,
      ).toBeGreaterThan(100);
      await expectScrollableRegion(page, table, '失敗の一様性の表');
    });

    test('手順の結果の表は、先頭の列の文字が 1 行に 1〜3 文字へ潰れない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();

      const firstColumn = card
        .getByRole('region', {
          name: '再認証の無い特権操作の手順の結果の表 (横にスクロールできる)',
        })
        .locator('tbody tr td:first-child')
        .first();
      await expect(firstColumn).toBeVisible();
      expect((await firstColumn.boundingBox())?.width ?? 0).toBeGreaterThan(
        100,
      );
    });
  });

  test.describe('保証のマトリクスの補足', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('表が枠より広くても、補足は枠の幅に収まり、横にスクロールしても動かず、12px 以上である。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const frame = page.getByRole('region', {
        name: '保証のマトリクス (横にスクロールできる)',
      });
      const notes = frame.locator('[data-note-for] > td > div');
      expect(await notes.count(), '補足の数').toBe(
        ASSURANCE_ROWS.filter((row) => row.note !== undefined).length,
      );
      expect(
        await frame.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
        '表が枠より広い',
      ).toBeGreaterThan(0);

      for (const left of [0, 100000]) {
        await frame.evaluate((element, target) => {
          element.scrollTo({ left: target, behavior: 'instant' });
        }, left);
        expect(
          await frame.evaluate((element) => element.scrollLeft),
          `枠のスクロール (${left})`,
        ).toBe(
          left === 0
            ? 0
            : await frame.evaluate(
                (element) => element.scrollWidth - element.clientWidth,
              ),
        );
        const frameBox = await frame.boundingBox();
        for (const note of await notes.all()) {
          const box = await note.boundingBox();
          const name = (await note.textContent())?.slice(0, 12);
          expect(
            box?.x ?? 0,
            `補足「${name}」の左端 (スクロール ${left})`,
          ).toBeGreaterThanOrEqual((frameBox?.x ?? 0) - 1);
          expect(
            (box?.x ?? 0) + (box?.width ?? 0),
            `補足「${name}」の右端 (スクロール ${left})`,
          ).toBeLessThanOrEqual(
            (frameBox?.x ?? 0) + (frameBox?.width ?? 0) + 1,
          );
        }
      }

      // 表の本体と、補足、見出しの文字が、すべて 12px 以上である。
      const sizes = await frame
        .locator('th, td, td span, td div')
        .evaluateAll((elements) =>
          elements.map((element) => ({
            text: (element.textContent ?? '').trim().slice(0, 12),
            size: parseFloat(getComputedStyle(element).fontSize),
          })),
        );
      expect(sizes.length, '文字の大きさを調べた要素の数').toBeGreaterThan(0);
      for (const { text, size } of sizes) {
        expect(size, `「${text}」の文字の大きさ`).toBeGreaterThanOrEqual(12);
      }
    });
  });

  test.describe('デスクトップ (1280x800)', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('あふれない枠 (保証のマトリクス) には、案内も薄れも出ない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);

      const matrix = page.getByRole('region', {
        name: '保証のマトリクス (横にスクロールできる)',
      });
      await expect(matrix).toBeVisible();
      await expect(matrix).toHaveAttribute('data-fade-end', 'false');
      await expect(matrix).toHaveAttribute('data-fade-start', 'false');
      await expect(
        matrix.locator('xpath=..').getByText(SCROLL_HINT),
      ).toBeHidden();
    });
  });
});
