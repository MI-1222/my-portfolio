/**
 * トップの制作物の一覧の、カテゴリによる絞り込みと、カードの行き先の E2E テスト。
 *
 * 表示される制作物の期待値は、制作物のデータ (`src/data/projects.ts`) から求める。
 */
import type { Locator, Page } from '@playwright/test';
import {
  findPlaygroundByProjectId,
  playgroundPath,
  playgrounds,
} from '../src/data/playgrounds';
import {
  categories,
  extractProjectSlug,
  projects,
  requireProjectById,
} from '../src/data/projects';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { articleIds, PAGES } from './pageCases';
import { expectTargetSizes } from './targetSizes';

/** 絞り込みのボタンの群。 */
function filters(page: Page): Locator {
  return page.getByRole('group', { name: '制作物の技術領域フィルタ' });
}

/** 制作物のカテゴリ。 */
type Category = (typeof categories)[number];

/** グリッドの直下の要素。 */
const GRID_ITEMS_SELECTOR = '#works-grid-container > *';

/**
 * カテゴリのボタン。
 *
 * @param page 対象のページ。
 * @param category 対象のカテゴリ。
 * @returns ボタン。
 */
function filterButton(page: Page, category: Category): Locator {
  return filters(page).getByRole('button', {
    name: category.label,
    exact: true,
  });
}

/**
 * カテゴリで絞り込んだときに、表示されるはずの制作物の名前を返す。
 *
 * @param id カテゴリの id。`all` は絞り込み無し。
 * @returns 名前の一覧 (データの並び順)。
 */
function titlesOf(id: Category['id']): string[] {
  return projects
    .filter((project) => id === 'all' || project.category === id)
    .map((project) => project.title);
}

/**
 * 指定したカテゴリが選択中で、その制作物だけが出ていることを確かめる。
 * 隠れたカードが場所を残さないことは、グリッドの表示中の子の数で確かめる。
 *
 * @param page 対象のページ。
 * @param selected 選択中のはずのカテゴリ。
 */
async function expectSelected(page: Page, selected: Category): Promise<void> {
  for (const category of categories) {
    await expect(filterButton(page, category)).toHaveAttribute(
      'aria-pressed',
      String(category.id === selected.id),
    );
  }
  const titles = titlesOf(selected.id);
  // 何も表示されない期待値では、絞り込みの不具合を見逃す。
  expect(titles.length).toBeGreaterThan(0);
  await expect(page.locator('#works h3').filter({ visible: true })).toHaveText(
    titles,
  );
  // 見えないだけで場所を残す隠し方は不具合のため、`display` で数える。
  await expect
    .poll(() =>
      page
        .locator(GRID_ITEMS_SELECTOR)
        .evaluateAll(
          (items) =>
            items.filter((item) => getComputedStyle(item).display !== 'none')
              .length,
        ),
    )
    .toBe(titles.length);
}

/**
 * ヘッダーのリンクでページを移り、移った先の `astro:page-load` まで待つ。
 * DOM の差し替えの直後は、絞り込みの初期化が済んでいないことがある。
 *
 * @param page 対象のページ。
 * @param name リンクの名前。
 */
async function followBannerLink(page: Page, name: string): Promise<void> {
  await page.evaluate(() => {
    const record = window as unknown as { pageLoaded: boolean };
    record.pageLoaded = false;
    document.addEventListener(
      'astro:page-load',
      () => {
        record.pageLoaded = true;
      },
      { once: true },
    );
  });
  await page.getByRole('banner').getByRole('link', { name }).click();
  await page.waitForFunction(
    () => (window as unknown as { pageLoaded: boolean }).pageLoaded,
  );
}

test.describe('制作物の絞り込み', () => {
  // 絞り込みだけを確かめるため、画面に入ったカードを動かす演出を止める。
  test.use({ reducedMotion: 'reduce' });

  const all = categories[0];
  const second = categories[1];

  test(`開いた直後は、「${all.label}」が選択中で、すべての制作物が出る。`, async ({
    page,
  }) => {
    await gotoHydrated(page, '/');

    await expect(filters(page).getByRole('button')).toHaveText(
      categories.map((category) => category.label),
    );
    await expectSelected(page, all);
  });

  test(`カテゴリを選ぶと、そのカテゴリの制作物だけが出て、「${all.label}」で元に戻る。`, async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    // 演出のモジュールに位置の再計算を促す `layout-change` は、表示を切り替えた後に発行する。
    // 発行の時点の表示件数を記録する。
    await page.evaluate((selector) => {
      window.addEventListener('layout-change', () => {
        const shown = [...document.querySelectorAll(selector)].filter(
          (item) => getComputedStyle(item).display !== 'none',
        ).length;
        const { dataset } = document.body;
        dataset['layoutChanges'] = `${dataset['layoutChanges'] ?? ''}${shown},`;
      });
    }, GRID_ITEMS_SELECTOR);

    for (const category of [...categories.slice(1), all]) {
      const button = filterButton(page, category);
      await page.evaluate(() => {
        delete document.body.dataset['layoutChanges'];
      });
      await button.click();

      await expectSelected(page, category);
      await expect(page.locator('body')).toHaveAttribute(
        'data-layout-changes',
        `${titlesOf(category.id).length},`,
      );

      // 選択中のボタンをもう一度押しても、選択は変わらない。
      await button.click();
      await expectSelected(page, category);
    }
  });

  test('選択中のボタンは、ほかのボタンと見た目が違う。', async ({ page }) => {
    await gotoHydrated(page, '/');
    /** ボタンの文字、背景、枠線の色と、文字の太さ。 */
    const appearance = (category: Category): Promise<string[]> =>
      filterButton(page, category).evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.color,
          style.backgroundColor,
          style.borderTopColor,
          style.fontWeight,
        ];
      });
    const selected = await appearance(all);
    const unselected = await appearance(second);
    for (const [index, value] of selected.entries()) {
      expect(value).not.toBe(unselected[index]);
    }

    await filterButton(page, second).click();
    // ポインタを外し、ホバーの色を避ける。色の遷移の後の値を読む。
    await page.mouse.move(0, 0);

    await expect.poll(() => appearance(second)).toEqual(selected);
    await expect.poll(() => appearance(all)).toEqual(unselected);
  });

  test('ほかのページから移って入っても絞り込め、離れて戻ると選択が初期化される。', async ({
    page,
    browserIssues,
  }) => {
    // クライアントのページ遷移で inline の module スクリプトを持つページに初めて移ると、Astro が差し込む data: のスクリプトが CSP に拒まれる。
    // 絞り込みの不具合ではないため、この 2 件は確認の対象から外す。
    browserIssues.ignore(
      /Loading the script 'data:application\/javascript,' violates/,
    );
    browserIssues.ignore(/^csp: script-src-elem が data を拒否/);
    await gotoHydrated(page, '/history');
    await markDocument(page);

    await followBannerLink(page, 'Works');
    await filterButton(page, second).click();
    await expectSelected(page, second);

    await followBannerLink(page, 'History');
    await followBannerLink(page, 'Works');
    await expectSelected(page, all);
    await filterButton(page, second).click();
    await expectSelected(page, second);

    // 文書の読み込み直しではなく、クライアントのページ遷移で移ったことを確かめる。
    expect(await hasDocumentMark(page)).toBe(true);
  });
});

test.describe('制作物のカードの行き先', () => {
  // カードを動かす演出を止め、押す位置を固定する。
  test.use({ reducedMotion: 'reduce' });

  /** 制作物ごとの、カードに出るはずの行き先。 */
  const destinations = projects.map((project) => {
    const slug = extractProjectSlug(project.link);
    return {
      project,
      hasArticle: slug !== null && articleIds.has(slug),
      playground: findPlaygroundByProjectId(project.id),
    };
  });

  /** 制作物のカード。 */
  function card(page: Page, title: string): Locator {
    return page.locator('#works article').filter({
      has: page.getByRole('heading', { level: 3, name: title, exact: true }),
    });
  }

  test('記事のあるカードに「記事を読む」が、Playground のあるカードにそのリンクが出る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    // 期待値がどちらかに偏ると、出し分けの不具合を見逃す。
    expect(destinations.some((item) => item.hasArticle)).toBe(true);
    expect(destinations.some((item) => !item.hasArticle)).toBe(true);
    expect(destinations.some((item) => item.playground)).toBe(true);
    expect(destinations.some((item) => !item.playground)).toBe(true);

    for (const { project, hasArticle, playground } of destinations) {
      const target = card(page, project.title);
      await expect(target).toHaveCount(1);
      const isWip = extractProjectSlug(project.link) !== null && !hasArticle;
      await expect(target.getByText('[Article: WIP]')).toHaveCount(
        isWip ? 1 : 0,
      );
      await expect(
        target.getByText('記事を読む →').filter({ visible: true }),
      ).toHaveCount(hasArticle ? 1 : 0);
      await expect(
        target.getByRole('link', { name: `${project.title}の記事を読む` }),
      ).toHaveCount(hasArticle ? 1 : 0);
      const demoLink = target.getByRole('link', { name: /Playground を開く/ });
      await expect(demoLink.filter({ visible: true })).toHaveCount(
        playground ? 1 : 0,
      );
      if (playground) {
        await expect(demoLink).toHaveAttribute(
          'href',
          playgroundPath(playground.id),
        );
      }
    }
  });

  for (const width of [320, 1280]) {
    test(`幅 ${width}px で、表示どおりの位置を押すと、記事と Playground へ移る。`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const target = destinations.find(
        (item) => item.hasArticle && item.playground,
      );
      if (!target?.playground) {
        throw new Error('記事と Playground の両方がある制作物が無い。');
      }
      const { project, playground } = target;

      // 「記事を読む」は見た目だけの表示で、重ねたカード全体のリンクが受ける。位置を指定して押す。
      await gotoHydrated(page, '/');
      const articleLabel = card(page, project.title).getByText('記事を読む →');
      await articleLabel.scrollIntoViewIfNeeded();
      const box = await articleLabel.boundingBox();
      if (box === null) {
        throw new Error('「記事を読む」が描画されていない。');
      }
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(new RegExp(`${project.link}/?$`));

      await gotoHydrated(page, '/');
      await card(page, project.title)
        .getByRole('link', { name: `${playground.title} を開く` })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`${playgroundPath(playground.id)}$`),
      );
    });
  }
});

test.describe('Playground の目次のカードの行き先', () => {
  test.use({ reducedMotion: 'reduce' });

  test('各カードに「Playground を開く」と「記事を読む」が出て、それぞれへ移る。', async ({
    page,
  }) => {
    expect(playgrounds.length).toBeGreaterThan(0);
    for (const playground of playgrounds) {
      const { link } = requireProjectById(playground.projectId);
      const card = page.locator('main article').filter({
        has: page.getByRole('heading', {
          level: 2,
          name: playground.title,
          exact: true,
        }),
      });

      // 「Playground を開く」は見た目だけの表示で、重ねたカード全体のリンクが受ける。位置を指定して押す。
      await gotoHydrated(page, '/playground/');
      const label = card.getByText('Playground を開く →');
      await expect(label).toBeVisible();
      await label.scrollIntoViewIfNeeded();
      const box = await label.boundingBox();
      if (box === null) {
        throw new Error('「Playground を開く」が描画されていない。');
      }
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(
        new RegExp(`${playgroundPath(playground.id)}$`),
      );
      // 読み込みの途中で次のページへ移ると、中断した処理がエラーを出しうるため、完了を待つ。
      const { readyText } =
        PAGES.find((item) => item.path === playgroundPath(playground.id)) ?? {};
      if (readyText === undefined) {
        throw new Error(`${playground.id} の完了を示す文が無い。`);
      }
      await expect(
        page.getByText(readyText).filter({ visible: true }).first(),
      ).toBeVisible();

      await gotoHydrated(page, '/playground/');
      await card
        .getByRole('link', { name: `${playground.projectId} の記事を読む` })
        .click();
      await expect(page).toHaveURL(new RegExp(`${link}/?$`));
    }
  });
});

test.describe('制作物のカードのタップ対象', () => {
  test.use({
    reducedMotion: 'reduce',
    viewport: { width: 320, height: 800 },
  });

  test('幅 320px で、行き先と GitHub のリンクが 44px 以上で、互いに重ならない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    const links = page.locator('#works article a[href]:not(.absolute)');
    // 件数を下限だけにすると、Playground のリンクが消えても成功するため、データから求めた数と比べる。
    const expectedCount =
      projects.filter((project) => project.githubUrl).length +
      projects.filter((project) => findPlaygroundByProjectId(project.id))
        .length;
    await expectTargetSizes(links, '制作物のカードのリンク', expectedCount);

    const overlaps = await page.locator('#works article').evaluateAll((cards) =>
      cards.flatMap((card) => {
        const boxes = [...card.querySelectorAll('a[href]:not(.absolute)')].map(
          (link) => ({
            name: (link.textContent ?? '').trim(),
            box: link.getBoundingClientRect(),
          }),
        );
        return boxes.flatMap((first, index) =>
          boxes
            .slice(index + 1)
            .filter(
              (second) =>
                first.box.left < second.box.right &&
                second.box.left < first.box.right &&
                first.box.top < second.box.bottom &&
                second.box.top < first.box.bottom,
            )
            .map((second) => `${first.name} と ${second.name}`),
        );
      }),
    );
    expect(overlaps).toEqual([]);
  });
});
