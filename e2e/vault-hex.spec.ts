/**
 * fidelogic-vault の Playground の、hex 表示と横にスクロールする枠の E2E テスト。
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ASSURANCE_ROWS } from '../src/components/islands/vault/assuranceMatrix';
import { STICKY_HEADER_HEIGHT } from '../src/components/islands/vault/hexReveal';
import { expect, test } from './fixtures';
import { expectTargetSizes, visibleBoxes } from './targetSizes';
import { attackCard, openAndCreateVault, showHexPanel } from './vaultSteps';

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
      const hex = await showHexPanel(page);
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
      const hex = await showHexPanel(page);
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
      await showHexPanel(page);
      await page.locator('summary', { hasText: '区間の一覧' }).click();

      await expectTargetSizes(
        page.locator('details tbody tr'),
        '区間の一覧の行',
        { atLeast: 9 },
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
      const hex = await showHexPanel(page);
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
      await showHexPanel(page);
      await expect(page.getByText(HEX_HINT)).toBeVisible();

      await page.locator('summary', { hasText: '区間の一覧' }).click();
      await expectTargetSizes(
        page.locator('details tbody tr'),
        '区間の一覧の行',
        { atLeast: 9 },
      );
    });
  });

  test('幅 639px のマウス操作でも、区間の一覧の行が 44px 以上である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 639, height: 844 });
    await openAndCreateVault(page);
    await showHexPanel(page);
    await page.locator('summary', { hasText: '区間の一覧' }).click();

    await expectTargetSizes(
      page.locator('details tbody tr'),
      '区間の一覧の行',
      { atLeast: 9 },
    );
  });

  test.describe('デスクトップ (1280x800、マウス)', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('枠の高さが 384px で、区間の一覧の行が従来の高さである。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const hex = await showHexPanel(page);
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
    await showHexPanel(page);
    await page.locator('summary', { hasText: '区間の一覧' }).click();

    const [row] = await visibleBoxes(page.locator('details tbody tr'));
    expect(row?.height).toBeLessThan(30);
  });

  test('画面が低くても (1280x420)、画面の高さに応じて、枠が縮む。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await openAndCreateVault(page);
    const hex = await showHexPanel(page);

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
    const hex = await showHexPanel(page);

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

      await expectScrollableRegion(page, await showHexPanel(page), 'hex 表示');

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
