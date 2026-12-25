/**
 * fidelogic-vault の Playground の、攻撃のカードの E2E テスト。
 *
 * カードに出す関係する保証と、カードと利用者のパネルの行き来を検査する。
 */
import type { Locator, Page } from '@playwright/test';
import {
  ASSURANCE_LAYERS,
  ASSURANCE_ROWS,
  ATTACK_TARGETS,
  highlightedCells,
  parseCellMark,
  type AttackId,
} from '../src/components/islands/vault/assuranceMatrix';
import { STICKY_HEADER_HEIGHT } from '../src/components/islands/vault/hexReveal';
import { expect, test } from './fixtures';
import { expectTargetSizes } from './targetSizes';
import {
  attackCard,
  createVault,
  openAndCreateVault,
  submitUnlock,
  PASSWORD,
  unlockVault,
  userPanel,
  userStatus,
} from './vaultSteps';

test.describe('攻撃のカードの、関係する保証', () => {
  /** 関係する保証の表示。 */
  const related = (card: Locator): Locator =>
    card.locator('[data-related-properties]');

  /**
   * カードに出ている、強調したセルの鍵 (行と層) を、昇順で集める。
   *
   * @param card 対象の攻撃のカード。
   * @returns `cellKey` と同じ形式の鍵。
   */
  const highlightedKeys = async (card: Locator): Promise<string[]> => {
    const keys = await related(card)
      .locator('[data-row]')
      .evaluateAll((rows) =>
        rows.flatMap((row) =>
          Array.from(row.querySelectorAll('dd[data-highlighted="true"]')).map(
            (cell) =>
              `${row.getAttribute('data-row')}:${cell.getAttribute('data-layer')}`,
          ),
        ),
      );
    return keys.sort();
  };

  /** カードに出ている行の `id` を、並び順のまま集める。 */
  const rowIds = (card: Locator): Promise<string[]> =>
    related(card)
      .locator('[data-row]')
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute('data-row') ?? ''),
      );

  /** 攻撃が関わる行の `id` (マトリクスの定義から求めた期待値) を、表の行の順で返す。 */
  const expectedRowIds = (...attacks: AttackId[]): string[] => {
    const wanted = new Set(
      attacks.flatMap((attack) =>
        ATTACK_TARGETS[attack].map((target) => target.rowId),
      ),
    );
    return ASSURANCE_ROWS.filter((row) => wanted.has(row.id)).map(
      (row) => row.id,
    );
  };

  /** 攻撃に対応するセルの鍵 (マトリクスの定義から求めた期待値) を、昇順で返す。 */
  const expectedKeys = (...attacks: AttackId[]): string[] =>
    [...highlightedCells(attacks).keys()].sort();

  test.describe('幅 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('実行したカードにだけ、その攻撃に関わる行と層だけが強調して出る。', async ({
      page,
    }) => {
      await openAndCreateVault(page);

      const cases: ReadonlyArray<{
        readonly title: string;
        readonly attack: AttackId;
        readonly run: (card: Locator) => Promise<void>;
      }> = [
        {
          title: '平文の探索',
          attack: 'search',
          run: async (card) => {
            await card.getByLabel('探す文字列').fill('abc');
            await card.getByLabel('探す文字列').press('Enter');
          },
        },
        {
          title: 'メタデータの読み取り',
          attack: 'metadata',
          run: (card) => card.getByRole('button', { name: '読み取る' }).click(),
        },
        {
          title: '1 バイトの改ざん',
          attack: 'tamper',
          run: (card) =>
            card.getByRole('button', { name: '改ざんする' }).click(),
        },
        {
          title: '辞書攻撃',
          attack: 'dictionary',
          run: (card) => card.getByRole('button', { name: /件を試す/ }).click(),
        },
        {
          title: '認証の失敗の一様性と所要時間',
          attack: 'uniformity',
          run: (card) =>
            card.getByRole('button', { name: /失敗を流す/ }).click(),
        },
        {
          title: '施錠中と破棄したセッションの呼び出し',
          attack: 'handles',
          run: (card) => card.getByRole('button', { name: '呼び出す' }).click(),
        },
        {
          title: '再認証の無い特権操作',
          attack: 'privileged',
          run: (card) =>
            card.getByRole('button', { name: '特権操作を呼ぶ' }).click(),
        },
        {
          title: '線形メモリの走査 (記録の再生)',
          attack: 'memoryScan',
          run: (card) =>
            card.getByRole('button', { name: '全行を表示' }).click(),
        },
      ];

      for (const { title, attack, run } of cases) {
        const card = attackCard(page, title);
        await expect(related(card), `${title}の実行前`).toHaveCount(0);
        await run(card);
        await expect(related(card), `${title}の実行後`).toBeVisible({
          timeout: 20_000,
        });
        expect(await rowIds(card), `${title}の行`).toEqual(
          expectedRowIds(attack),
        );
        expect(await highlightedKeys(card), `${title}の強調`).toEqual(
          expectedKeys(attack),
        );
        // セルの文言は、マトリクスの定義と同じである。
        for (const rowId of expectedRowIds(attack)) {
          const row = ASSURANCE_ROWS.find(
            (candidate) => candidate.id === rowId,
          );
          for (const layer of ASSURANCE_LAYERS) {
            const detail = parseCellMark(row?.cells[layer.id] ?? '').detail;
            if (detail === undefined) {
              continue;
            }
            await expect(
              related(card).locator(
                `[data-row="${rowId}"] dd[data-layer="${layer.id}"]`,
              ),
              `${title}の${rowId}の${layer.id}`,
            ).toContainText(detail);
          }
        }
      }
    });

    test('巻き戻しのカードも、関係する行を出す。', async ({ page }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      const panel = userPanel(page);
      await panel.getByLabel('タイトル').fill('e2e-rollback-entry');
      await panel.getByRole('button', { name: '追加' }).click();
      await panel.getByRole('button', { name: '保存' }).click();
      await expect(userStatus(page)).toContainText('保存に成功。世代は 2');
      await panel.getByRole('button', { name: '施錠' }).click();

      const card = attackCard(page, '巻き戻し');
      await expect(related(card)).toHaveCount(0);
      await card.getByRole('button', { name: '置き換える' }).click();

      await expect(related(card)).toBeVisible();
      expect(await rowIds(card)).toEqual(expectedRowIds('rollback'));
      expect(await highlightedKeys(card)).toEqual(expectedKeys('rollback'));
    });

    test('2 つの攻撃を持つカードは、実行した攻撃を行ごとに示す。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '連続失敗と無操作の期限');

      await card.getByRole('button', { name: '誤った再認証を続ける' }).click();
      await expect(related(card)).toBeVisible({ timeout: 20_000 });
      expect(await highlightedKeys(card), '1 つ目の後').toEqual(
        expectedKeys('failureLimit'),
      );
      await expect(related(card).getByText('実行:')).toHaveCount(0);

      await card.getByRole('button', { name: '操作せずに待つ' }).click();
      await expect(
        related(card).getByText('実行: 連続失敗の上限、無操作の期限'),
      ).toBeVisible({ timeout: 20_000 });
      expect(await highlightedKeys(card), '2 つ目の後').toEqual(
        expectedKeys('failureLimit', 'idleLimit'),
      );
    });

    test('Vault を捨てて作り直すと、結果が消えたカードには出ない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, 'メタデータの読み取り');
      await card.getByRole('button', { name: '読み取る' }).click();
      await expect(related(card)).toBeVisible();

      const panel = userPanel(page);
      await panel
        .getByRole('button', { name: 'Vault を捨てて作り直す' })
        .click();
      await panel.getByRole('button', { name: '捨てる' }).click();
      await createVault(page);

      await expect(related(card)).toHaveCount(0);
    });

    test('文字は 12px 以上で、長い文言も枠からあふれない。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();

      const section = related(card);
      await expect(section).toBeVisible();
      const sizes = await section
        .locator('h5, p, dt, dd, dd span')
        .evaluateAll((elements) =>
          elements.map((element) =>
            parseFloat(getComputedStyle(element).fontSize),
          ),
        );
      expect(sizes.length).toBeGreaterThan(0);
      for (const size of sizes) {
        expect(size, '文字の大きさ').toBeGreaterThanOrEqual(12);
      }
      const overflows = await section
        .locator('dd, section')
        .evaluateAll(
          (elements) =>
            elements.filter(
              (element) => element.scrollWidth > element.clientWidth,
            ).length,
        );
      expect(overflows, '内容が幅からあふれた要素の数').toBe(0);
      expect(
        await section.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
        '関係する保証の領域',
      ).toBeLessThanOrEqual(0);
    });

    test('幅 320px でも、関係する行が枠からあふれない。', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await openAndCreateVault(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();

      const section = related(card);
      await expect(section).toBeVisible({ timeout: 20_000 });
      const overflows = await section
        .locator('dd, dt, p')
        .evaluateAll(
          (elements) =>
            elements.filter(
              (element) => element.scrollWidth > element.clientWidth,
            ).length,
        );
      expect(overflows, '内容が幅からあふれた要素の数').toBe(0);
      const sectionBox = await section.boundingBox();
      expect(
        (sectionBox?.x ?? 0) + (sectionBox?.width ?? 0),
        '関係する保証の右端',
      ).toBeLessThanOrEqual(320);
    });

    test('補足の行には、題材の文書の表にない旨を添える。', async ({ page }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();

      await expect(
        related(card).locator('[data-row="timedHandles"]'),
      ).toContainText('補足の行 (題材の文書の表にはない関連項目)');
    });
  });

  test.describe('保証のマトリクスが右に並ぶ幅との境界', () => {
    test.use({ hasTouch: true });

    test('幅 1279px では出し、1280px では出さない。', async ({ page }) => {
      await page.setViewportSize({ width: 1279, height: 800 });
      await openAndCreateVault(page);
      const card = attackCard(page, '再認証の無い特権操作');
      await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();
      await expect(related(card), '幅 1279px').toBeVisible();

      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(related(card), '幅 1280px (DOM には残る)').toHaveCount(1);
      await expect(related(card), '幅 1280px').toBeHidden();
    });
  });
});

test.describe('広い画面の列の幅', () => {
  test('幅 1920px でも、保証のマトリクスの列は、幅 1280px と同じ幅である。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAndCreateVault(page);
    const matrix = page.getByRole('region', {
      name: '保証のマトリクス',
      exact: true,
    });
    const narrow = await matrix.boundingBox();
    await page.setViewportSize({ width: 1920, height: 900 });
    const wide = await matrix.boundingBox();
    if (narrow === null || wide === null) {
      throw new Error('保証のマトリクスが描画されていない。');
    }

    // 本文の幅の上限は 1280px のため、広い画面で列の比率を変えない。
    expect(wide.width).toBeCloseTo(narrow.width, 0);
  });
});

test.describe('攻撃のカードと利用者のパネルの行き来', () => {
  /** 状態の帯。 */
  const band = (page: Page): Locator => page.locator('[data-vault-state-band]');

  /**
   * 見出しの上端が、貼り付いた部品 (ヘッダーと、あれば状態の帯) の直下に来るまで待つ。
   *
   * @param page 対象のページ。
   * @param heading 見出し。
   * @param label 失敗時の説明に使う見出しの名前。
   */
  const expectBelowStickyParts = async (
    page: Page,
    heading: Locator,
    label: string,
  ): Promise<void> => {
    /** 見出しの上端と、貼り付いた部品の下端の差 (px)。 */
    const gap = async (): Promise<number> => {
      const bandBox = (await band(page).isVisible())
        ? await band(page).boundingBox()
        : null;
      const bottom = bandBox
        ? bandBox.y + bandBox.height
        : STICKY_HEADER_HEIGHT;
      return ((await heading.boundingBox())?.y ?? -1000) - bottom;
    };
    // スムーズスクロールの途中の値を除くため、同じ値が 3 回続くまで待つ。
    let previous = Number.NaN;
    let steady = 0;
    for (let attempt = 0; attempt < 100 && steady < 3; attempt += 1) {
      const current = await gap();
      steady = current === previous ? steady + 1 : 0;
      previous = current;
      await page.waitForTimeout(100);
    }
    expect(steady, `${label}の位置が止まる`).toBeGreaterThanOrEqual(3);
    // 余白は 12px。上限と下限を、止まった位置に対して一度に確かめる。
    expect(
      previous,
      `${label}の上端と、貼り付いた部品の下端の差`,
    ).toBeGreaterThanOrEqual(8);
    expect(previous, `${label}の上端と、貼り付いた部品の下端の差`).toBeLessThan(
      20,
    );
    await expect(heading, `${label}にフォーカスがある`).toBeFocused();
  };

  test.describe('幅 390px', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: 'reduce',
    });

    test('改ざんの後、利用者のパネルへ移り、解錠して、カードへ戻って結果を読める。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '1 バイトの改ざん');
      const panel = userPanel(page);
      const heading = panel.getByRole('heading', { name: '利用者のパネル' });
      const cardHeading = card.getByRole('heading', {
        name: '1 バイトの改ざん',
      });
      await expect(
        panel.getByRole('button', { name: /カードへ戻る/ }),
      ).toHaveCount(0);

      await card.getByRole('button', { name: '改ざんする' }).click();
      await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();

      await expectBelowStickyParts(page, heading, '利用者のパネルの見出し');
      const back = panel.getByRole('button', {
        name: '← 「1 バイトの改ざん」のカードへ戻る',
      });
      await expect(back).toBeVisible();
      await expectTargetSizes(back, '戻るリンク', { atLeast: 1 });

      await submitUnlock(page, PASSWORD);
      await expect(userStatus(page)).toContainText('解錠に失敗');

      await back.click();
      await expectBelowStickyParts(page, cardHeading, 'カードの見出し');
      await expect(
        card.getByText('利用者の解錠 (パスワード): 失敗'),
        '戻った先で、結果が画面に見えている',
      ).toBeInViewport();
      await expect(back, '戻った後は、戻るリンクを消す').toHaveCount(0);
    });

    test('結果が出た後も、カードから利用者のパネルへ移れる。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '1 バイトの改ざん');
      await card.getByRole('button', { name: '改ざんする' }).click();
      const panel = userPanel(page);
      await submitUnlock(page, PASSWORD);
      await expect(card).toContainText('利用者の解錠 (パスワード): 失敗');

      await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();

      await expectBelowStickyParts(
        page,
        panel.getByRole('heading', { name: '利用者のパネル' }),
        '利用者のパネルの見出し',
      );
    });

    test('Vault を捨てると、戻るリンクも消える。', async ({ page }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '1 バイトの改ざん');
      const panel = userPanel(page);
      await card.getByRole('button', { name: '改ざんする' }).click();
      await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();
      const back = panel.getByRole('button', { name: /カードへ戻る/ });
      await expect(back).toBeVisible();

      await panel
        .getByRole('button', { name: 'Vault を捨てて作り直す' })
        .click();
      await panel.getByRole('button', { name: '捨てる' }).click();

      await expect(back).toHaveCount(0);
    });

    test.describe('動きを減らす設定が無い場合', () => {
      test.use({ reducedMotion: 'no-preference' });

      test('スムーズスクロールでも、移った先は貼り付いた部品の直下に収まる。', async ({
        page,
      }) => {
        await openAndCreateVault(page);
        const card = attackCard(page, '1 バイトの改ざん');
        const panel = userPanel(page);
        await card.getByRole('button', { name: '改ざんする' }).click();
        await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();
        await expectBelowStickyParts(
          page,
          panel.getByRole('heading', { name: '利用者のパネル' }),
          '利用者のパネルの見出し',
        );

        await panel
          .getByRole('button', { name: '← 「1 バイトの改ざん」のカードへ戻る' })
          .click();
        await expectBelowStickyParts(
          page,
          card.getByRole('heading', { name: '1 バイトの改ざん' }),
          'カードの見出し',
        );
      });
    });

    test('巻き戻しのカードからも、利用者のパネルへ移り、戻れる。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      await unlockVault(page);
      const panel = userPanel(page);
      await panel.getByLabel('タイトル').fill('e2e-nav-entry');
      await panel.getByRole('button', { name: '追加' }).click();
      await panel.getByRole('button', { name: '保存' }).click();
      await expect(userStatus(page)).toContainText('保存に成功。世代は 2');
      await panel.getByRole('button', { name: '施錠' }).click();

      const card = attackCard(page, '巻き戻し');
      await card.getByRole('button', { name: '置き換える' }).click();
      await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();

      await expectBelowStickyParts(
        page,
        panel.getByRole('heading', { name: '利用者のパネル' }),
        '利用者のパネルの見出し',
      );
      await panel
        .getByRole('button', { name: '← 「巻き戻し」のカードへ戻る' })
        .click();
      await expectBelowStickyParts(
        page,
        card.getByRole('heading', { name: '巻き戻し' }),
        'カードの見出し',
      );
    });
  });

  test.describe('デスクトップ (1280x800)', () => {
    test.use({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
    });

    test('状態の帯が無い幅でも、見出しは固定ヘッダーの直下に移る。', async ({
      page,
    }) => {
      await openAndCreateVault(page);
      const card = attackCard(page, '1 バイトの改ざん');
      await card.getByRole('button', { name: '改ざんする' }).click();
      await card.getByRole('button', { name: '利用者のパネルへ ↑' }).click();

      await expectBelowStickyParts(
        page,
        userPanel(page).getByRole('heading', { name: '利用者のパネル' }),
        '利用者のパネルの見出し',
      );
    });
  });
});

test.describe('認証の失敗の一様性のカードの説明', () => {
  test('標本に含めない1周を合わせた回数と、標本の件数を出す。', async ({
    page,
  }) => {
    await openAndCreateVault(page);
    const card = attackCard(page, '認証の失敗の一様性と所要時間');
    await expect(card).toContainText('4種類、31回ずつ流します');
    await expect(card).toContainText('それぞれ最初の1回は標本に含めません');

    await card.getByRole('button', { name: /失敗を流す/ }).click();
    await expect(card).toContainText('この実行では、標本の120回すべてが', {
      timeout: 20_000,
    });
  });
});
