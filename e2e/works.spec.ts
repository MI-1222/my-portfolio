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

/**
 * クライアントのページ遷移で inline の module スクリプトを持つページに初めて移ると、Astro が差し込む data: のスクリプトが CSP に拒まれる。
 * 一覧の不具合ではないため、この 2 件は確認の対象から外す。
 *
 * @param browserIssues ブラウザのエラーの記録。
 */
function ignoreDataScriptViolation(browserIssues: {
  ignore: (pattern: RegExp) => void;
}): void {
  browserIssues.ignore(
    /Loading the script 'data:application\/javascript,' violates/,
  );
  browserIssues.ignore(/^csp: script-src-elem が data を拒否/);
}

/** 絞り込みのボタンの群。 */
function filters(page: Page): Locator {
  return page.getByRole('group', { name: '制作物の技術領域フィルタ' });
}

/** 制作物のカテゴリ。 */
type Category = (typeof categories)[number];

/** 一覧の制作物の要素。看板はカード、ほかは 1 行。 */
const ITEMS_SELECTOR = '#works-grid-container [data-project-category]';

/** 一覧の群。上から順に並ぶ。看板の群は見出しを持たない。 */
const GROUPS = [
  {
    heading: null,
    includes: (project: (typeof projects)[number]) => project.featured,
  },
  {
    heading: 'そのほかの制作物',
    includes: (project: (typeof projects)[number]) =>
      !project.featured && project.status !== 'PLANNING',
  },
  {
    heading: '構想中',
    includes: (project: (typeof projects)[number]) =>
      !project.featured && project.status === 'PLANNING',
  },
];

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
 * @returns 名前の一覧 (群の順で、群の中はデータの並び順)。
 */
function titlesOf(id: Category['id']): string[] {
  const shown = projects.filter(
    (project) => id === 'all' || project.category === id,
  );
  return GROUPS.flatMap((group) => shown.filter(group.includes)).map(
    (project) => project.title,
  );
}

/**
 * カテゴリで絞り込んだときに、表示されるはずの群の見出しを返す。制作物が無い群は出ない。
 *
 * @param id カテゴリの id。`all` は絞り込み無し。
 * @returns 見出しの一覧。
 */
function headingsOf(id: Category['id']): string[] {
  return GROUPS.flatMap((group) =>
    group.heading !== null &&
    projects.some(
      (project) =>
        (id === 'all' || project.category === id) && group.includes(project),
    )
      ? [group.heading]
      : [],
  );
}

/**
 * 指定したカテゴリが選択中で、その制作物だけが出ていることを確かめる。
 * 隠れた制作物が場所を残さないことは、表示中の要素の数で確かめる。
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
  await expect(
    page.locator(ITEMS_SELECTOR).locator('h3, h4').filter({ visible: true }),
  ).toHaveText(titles);
  // 群ごとの制作物を確かめる。制作物が無い群は、場所を残さず隠れる。
  const groups = page.locator('#works [data-works-group]');
  await expect(groups).toHaveCount(GROUPS.length);
  for (const [index, group] of GROUPS.entries()) {
    const groupTitles = projects
      .filter(
        (project) =>
          (selected.id === 'all' || project.category === selected.id) &&
          group.includes(project),
      )
      .map((project) => project.title);
    const target = groups.nth(index);
    await expect(
      target
        .locator('[data-project-category]')
        .locator('h3, h4')
        .filter({ visible: true }),
    ).toHaveText(groupTitles);
    await expect
      .poll(() => target.evaluate((element) => element.checkVisibility()))
      .toBe(groupTitles.length > 0);
  }
  // 制作物が無い群は、見出しも出ない。
  await expect(
    page.locator('#works [data-works-group] > h3').filter({ visible: true }),
  ).toHaveText(headingsOf(selected.id));
  // 見えないだけで場所を残す隠し方は不具合のため、描画の有無で数える。
  await expect
    .poll(() =>
      page
        .locator(ITEMS_SELECTOR)
        .evaluateAll(
          (items) => items.filter((item) => item.checkVisibility()).length,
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
        const shown = [...document.querySelectorAll(selector)].filter((item) =>
          item.checkVisibility(),
        ).length;
        const { dataset } = document.body;
        dataset['layoutChanges'] = `${dataset['layoutChanges'] ?? ''}${shown},`;
      });
    }, ITEMS_SELECTOR);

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

  test('選択中のボタンは見た目が違い、ホバーしても変わらない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    /**
     * ボタンの文字、背景、枠線の色と、文字の太さ。
     * 色の遷移の途中の値を読まないよう、遷移の完了を待ってから 1 回だけ読む。
     */
    const appearance = (category: Category): Promise<string[]> =>
      filterButton(page, category).evaluate(async (element) => {
        await Promise.all(
          element.getAnimations().map((animation) => animation.finished),
        );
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

    // 選んでいないボタンは、ホバーで文字と枠線の色だけが変わる。
    await filterButton(page, second).hover();
    const hovered = await appearance(second);
    expect(hovered[0]).not.toBe(unselected[0]);
    expect(hovered[1]).toBe(unselected[1]);
    expect(hovered[2]).not.toBe(unselected[2]);
    expect(hovered[3]).toBe(unselected[3]);

    // 選び直した後は、前の選択の見た目が新しい選択に移る。
    await filterButton(page, second).click();
    await page.mouse.move(0, 0);
    expect(await appearance(second)).toEqual(selected);
    expect(await appearance(all)).toEqual(unselected);

    // 選択が外れたボタンは、ホバーの色が戻る。
    await filterButton(page, all).hover();
    expect(await appearance(all)).toEqual(hovered);
    await filterButton(page, second).hover();
    expect(await appearance(second)).toEqual(selected);
  });

  test('ほかのページから移って入っても絞り込め、離れて戻ると選択が初期化される。', async ({
    page,
    browserIssues,
  }) => {
    ignoreDataScriptViolation(browserIssues);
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

  /** 制作物のカードか行。 */
  function card(page: Page, title: string): Locator {
    return page.locator(ITEMS_SELECTOR).filter({
      has: page.getByRole('heading', { name: title, exact: true }),
    });
  }

  test('カードは指標を 2 件まで、行は公開状態を出し、要約文と技術タグは出さない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    // 指標を 3 件以上持つ看板が無いと、件数の上限を確かめられない。
    expect(
      projects.some(
        (project) => project.featured && (project.metrics?.length ?? 0) > 2,
      ),
    ).toBe(true);

    for (const project of projects) {
      const target = card(page, project.title);
      await expect(target.getByText(project.summary)).toHaveCount(0);
      if (project.featured) {
        await expect(target.locator('dl > div')).toHaveCount(
          Math.min(2, project.metrics?.length ?? 0),
        );
        continue;
      }
      // 構想中の行は、群の見出しで状態が分かる。
      await expect(
        target.getByText(project.status, { exact: true }),
      ).toHaveCount(project.status === 'PLANNING' ? 0 : 1);
      for (const tag of project.tags) {
        await expect(target.getByText(tag, { exact: true })).toHaveCount(0);
      }
    }
  });

  test('看板の制作物だけがカードになる。', async ({ page }) => {
    await gotoHydrated(page, '/');
    const featured = projects.filter((project) => project.featured);
    expect(featured.length).toBeGreaterThan(0);
    expect(featured.length).toBeLessThan(projects.length);
    await expect(page.locator('#works article h3')).toHaveText(
      featured.map((project) => project.title),
    );
  });

  test('看板でない制作物の行は、名前の位置を押すと `link` のページへ移る。', async ({
    page,
    browserIssues,
  }) => {
    ignoreDataScriptViolation(browserIssues);
    const target = projects.find(
      (project) => !project.featured && project.link !== undefined,
    );
    if (!target?.link) {
      throw new Error('`link` を持つ、看板でない制作物が無い。');
    }
    await gotoHydrated(page, '/');
    const title = card(page, target.title).getByRole('heading');
    await title.scrollIntoViewIfNeeded();
    const box = await title.boundingBox();
    if (box === null) {
      throw new Error('名前が描画されていない。');
    }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(new RegExp(`${target.link}/?$`));
  });

  test('記事のある制作物に「記事を読む」が、Playground のある制作物にそのリンクが出る。', async ({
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
      // 非公開の表示は、行き先の無い非公開の制作物だけに出る。構想中は、見出しで状態が分かる。
      await expect(target.getByText('[Private]')).toHaveCount(
        !project.isPublic && !project.link && project.status !== 'PLANNING'
          ? 1
          : 0,
      );
      await expect(
        target.locator('a[href^="https://github.com/"]'),
      ).toHaveCount(project.githubUrl ? 1 : 0);
      if (project.githubUrl) {
        await expect(
          target.locator('a[href^="https://github.com/"]'),
        ).toHaveAttribute('href', project.githubUrl);
      }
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

test.describe('制作物の行き先のタップ対象', () => {
  test.use({
    reducedMotion: 'reduce',
    viewport: { width: 320, height: 800 },
  });

  test('幅 320px で、行き先と GitHub のリンクが 44px 以上で、互いに重ならない。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    const links = page.locator(`${ITEMS_SELECTOR} a[href]:not(.absolute)`);
    // 件数を下限だけにすると、Playground のリンクが消えても成功するため、データから求めた数と比べる。
    const expectedCount =
      projects.filter((project) => project.githubUrl).length +
      projects.filter((project) => findPlaygroundByProjectId(project.id))
        .length;
    await expectTargetSizes(links, '制作物の行き先のリンク', expectedCount);

    const overlaps = await page.locator(ITEMS_SELECTOR).evaluateAll((items) =>
      items.flatMap((card) => {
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
