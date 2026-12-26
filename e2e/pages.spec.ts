/**
 * 主要ページの表示の E2E テスト。
 *
 * Worker の配信を通して各ページを開き、応答の状態、見出し、オリジンの分離の状態、
 * コンソールのエラーと CSP の違反が無いこと (fixture が確かめる)、狭い画面で横にはみ出さないことを検査する。
 */
import { readFileSync } from 'node:fs';
import {
  findPlaygroundByProjectId,
  playgroundPath,
} from '../src/data/playgrounds';
import { projects } from '../src/data/projects';
import { THEMES } from '../src/scripts/theme';
import { expect, test, useStoredTheme } from './fixtures';
import {
  PAGES,
  MOBILE_VIEWPORT,
  articleIds,
  linkedProjects,
  openPage,
} from './pageCases';
import { expectTargetSizes } from './targetSizes';

test('詳細ページの一覧に、記事のあるページと準備中のページの両方が含まれる。', () => {
  const withArticle = linkedProjects.filter(({ slug }) => articleIds.has(slug));
  const workInProgress = linkedProjects.filter(
    ({ slug }) => !articleIds.has(slug),
  );

  expect(withArticle.length).toBeGreaterThan(0);
  expect(workInProgress.length).toBeGreaterThan(0);
});

test('記事のHTMLで、段落、見出し、span要素の中に段落が無い。', async ({
  request,
}) => {
  const slugs = linkedProjects
    .map(({ slug }) => slug)
    .filter((slug) => articleIds.has(slug));

  for (const slug of slugs) {
    const response = await request.get(`/projects/${slug}/`);
    expect(response.ok(), slug).toBe(true);
    const html = await response.text();
    expect(html, slug).not.toMatch(/<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?<p\b/);
    expect(html, slug).not.toMatch(/<(?:span|h[1-6])\b[^>]*>\s*<p\b/);
  }
});

test('経歴の凡例には、コミットのあるブランチだけが載る。', async ({ page }) => {
  await page.goto('/history');
  const legend = page.getByText('Branches:', { exact: true }).locator('..');

  await expect(legend.locator(':scope > span')).toHaveText([
    'Branches:',
    'main',
    'feat/high-school',
    'feat/math',
    'feat/certifications',
    'feat/web-dx',
  ]);
});

test('フッターには、測っていない稼働状況や、著作権の表示と矛盾する語を出さない。', async ({
  page,
}) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');

  await expect(footer).toContainText('Preact Islands');
  await expect(footer).not.toContainText(
    /Vanilla|STATUS|Operational|Privacy|Public Domain/,
  );
});

for (const theme of THEMES) {
  test.describe(`${theme} テーマ`, () => {
    test.beforeEach(async ({ context }) => {
      await useStoredTheme(context, theme);
    });

    for (const pageCase of PAGES) {
      test(`${pageCase.path} を表示できる。`, async ({
        page,
        browserIssues,
      }) => {
        await openPage(page, pageCase, browserIssues);

        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page).toHaveTitle(/\S/);
        // inline の module スクリプトがあると、Astro がソフト遷移で `data:` のスクリプトを差し込み、CSP に拒まれる。
        await expect(
          page.locator('script[type="module"]:not([src])'),
        ).toHaveCount(0);
        expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(
          pageCase.isolated,
        );
        if (pageCase.noindex === true) {
          await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
            'content',
            /noindex/,
          );
        } else if (pageCase.status === 200) {
          await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
        }
      });
    }
  });
}

test.describe('狭い画面', () => {
  test.use({ viewport: MOBILE_VIEWPORT });

  for (const pageCase of PAGES) {
    test(`${pageCase.path} が横にはみ出さない。`, async ({
      page,
      browserIssues,
    }) => {
      await openPage(page, pageCase, browserIssues);

      // 縦のスクロールバーの幅を含まない、表示領域の幅と比べる。
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('記事の実行ボタン', () => {
  /**
   * ボタンの幅を変えて確かめる、画面の幅。
   * 説明が表示される境目 (640px) の前後と、スマートフォンから広いデスクトップまでを含む。
   */
  const WIDTHS = [390, 639, 640, 700, 1024, 1280];
  /** ラベルが残っているとみなす、最小の幅。説明に押し潰されて幅 0 になる不具合の再発を検出する。 */
  const MIN_LABEL_WIDTH = 80;
  /** 実行ボタンを置く記事。説明の長さが異なる。 */
  const ARTICLE_PATHS = ['/projects/sokuto/', '/projects/fidelogic-vault/'];

  for (const path of ARTICLE_PATHS) {
    const pageCase = PAGES.find((candidate) => candidate.path === path);
    if (pageCase === undefined) {
      throw new Error(`${path} が検査するページの一覧に無い。`);
    }

    for (const width of WIDTHS) {
      test(`${path} の幅 ${width}px で、ラベルと CLI Preview が見え、ボタンからはみ出さない。`, async ({
        page,
        browserIssues,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await openPage(page, pageCase, browserIssues);

        const buttons = await page.locator('.terminal-runner-btn').all();
        expect(buttons.length).toBeGreaterThan(0);
        for (const button of buttons) {
          const buttonBox = await button.boundingBox();
          const labelBox = await button
            .locator('.truncate')
            .first()
            .boundingBox();
          const badgeBox = await button
            .getByText('CLI Preview', { exact: true })
            .boundingBox();
          if (buttonBox === null || labelBox === null || badgeBox === null) {
            throw new Error(
              'ボタン、ラベル、CLI Preview のいずれかが描画されていない。',
            );
          }

          expect(labelBox.width).toBeGreaterThanOrEqual(MIN_LABEL_WIDTH);
          expect(badgeBox.width).toBeGreaterThan(0);
          // ラベルと CLI Preview が重ならず、CLI Preview がボタンの枠の中に収まる。
          expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(badgeBox.x);
          expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
            buttonBox.x + buttonBox.width,
          );
          // 中身がボタンの幅を超えて、はみ出さない。
          const overflow = await button.evaluate(
            (element) => element.scrollWidth - element.clientWidth,
          );
          expect(overflow).toBeLessThanOrEqual(0);
        }
      });
    }
  }
});

test.describe('記事の説明文', () => {
  for (const { path, slug } of linkedProjects.filter(({ slug }) =>
    articleIds.has(slug),
  )) {
    test(`${path} の meta description と共有時の説明が、記事の短い説明になる。`, async ({
      page,
    }) => {
      const source = readFileSync(
        new URL(`../src/content/projects/${slug}.mdx`, import.meta.url),
        'utf8',
      );
      const description = /^description: '(.+)'$/m.exec(source)?.[1];
      if (description === undefined) {
        throw new Error(`${slug}.mdx に description が無い。`);
      }
      await page.goto(path);
      for (const selector of [
        'meta[name="description"]',
        'meta[property="og:description"]',
        'meta[name="twitter:description"]',
      ]) {
        await expect(page.locator(selector)).toHaveAttribute(
          'content',
          description,
        );
      }
      const structuredData = await page
        .locator('script[type="application/ld+json"]')
        .textContent();
      const nodes = JSON.parse(structuredData ?? '[]') as {
        '@type': string;
        description?: string;
      }[];
      expect(
        nodes.find((node) => node['@type'] === 'TechArticle')?.description,
      ).toBe(description);
    });
  }
});

test.describe('準備中のページの GitHub のボタン', () => {
  /** 記事が無く、GitHub へのボタンを出すページのパス。 */
  const PATHS = linkedProjects
    .filter(
      ({ path, slug }) =>
        !articleIds.has(slug) &&
        projects.some((item) => item.link === path && item.githubUrl),
    )
    .map(({ path }) => path);
  /** アイコンが見分けられるとみなす、背景とのコントラスト比の下限 (WCAG 2 の非テキスト)。 */
  const MIN_ICON_CONTRAST = 3;

  /**
   * 不透明な `rgb()` 形式の色の、相対輝度を返す。
   * 半透明の色は、背後の色が分からず比を決められないため、失敗にする。透明な背景を黒とみなさないためである。
   *
   * @param color 計算済みの色の値。
   */
  function luminance(color: string): number {
    const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (match === null) {
      throw new Error(`不透明な色ではない: ${color}`);
    }
    const [red, green, blue] = match.slice(1).map((value) => {
      const channel = Number(value) / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }

  test('検査するページがある。', () => {
    expect(PATHS.length).toBeGreaterThan(0);
  });

  for (const theme of THEMES) {
    for (const path of PATHS) {
      test(`${theme} テーマの ${path} で、アイコンがボタンの背景と区別できる。`, async ({
        page,
        context,
      }) => {
        await useStoredTheme(context, theme);
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const button = page.getByRole('link', {
          name: 'View Source on GitHub',
        });
        const background = await button.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        );
        // 隣の「別タブで開く」アイコンと取り違えないよう、GitHub のマークの viewBox で選ぶ。
        const icon = button.locator('svg[viewBox="0 0 98 96"]');
        await expect(icon).toBeVisible();
        const box = await icon.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(0);
        const fill = await icon.evaluate(
          (element) => getComputedStyle(element).fill,
        );

        const [dim, bright] = [luminance(background), luminance(fill)].sort(
          (a, b) => a - b,
        ) as [number, number];
        expect((bright + 0.05) / (dim + 0.05)).toBeGreaterThanOrEqual(
          MIN_ICON_CONTRAST,
        );
      });
    }
  }
});

test.describe('記事の前後のナビゲーション', () => {
  /** 記事の id、題、公開日。ページの側と同じく、公開日の新しい順に並べる。 */
  const articles = [...articleIds]
    .map((id) => {
      const source = readFileSync(
        new URL(`../src/content/projects/${id}.mdx`, import.meta.url),
        'utf8',
      );
      const field = (key: string): string =>
        new RegExp(`^${key}: '(.+)'$`, 'm').exec(source)?.[1] ?? '';
      return { id, title: field('title'), publishedAt: field('publishedAt') };
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  test('「前」は 1 つ新しい記事、「次」は 1 つ古い記事を、題を添えて指す。', async ({
    page,
  }) => {
    const nav = page.getByRole('navigation', { name: '前後のナビゲーション' });

    for (const [index, article] of articles.entries()) {
      expect(article.title).not.toBe('');
      await page.goto(`/projects/${article.id}`);
      await expect(nav).toBeVisible();

      for (const [label, neighbor] of [
        ['PREV DOSSIER', articles[index - 1]],
        ['NEXT DOSSIER', articles[index + 1]],
      ] as const) {
        const link = nav.getByRole('link', { name: label });
        if (neighbor === undefined) {
          await expect(link).toHaveCount(0);
          continue;
        }
        await expect(link).toHaveAttribute('href', `/projects/${neighbor.id}/`);
        await expect(link).toContainText(neighbor.title);
      }
    }
  });
});

test.describe('準備中のページの本文', () => {
  for (const { path, slug } of linkedProjects.filter(
    ({ slug }) => !articleIds.has(slug),
  )) {
    test(`${path} に、そのページの案内と、公開中の記事すべてへのリンクが出る。`, async ({
      page,
    }) => {
      await page.goto(path);

      await expect(
        page.getByRole('region', { name: '記事準備中の案内' }),
      ).toContainText(`cat /projects/${slug}.mdx`);
      const links = page
        .getByRole('region', { name: '公開中の技術解説記事' })
        .getByRole('link');
      expect(articleIds.size).toBeGreaterThan(0);
      await expect(links).toHaveCount(articleIds.size);
      const hrefs = await links.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('href')),
      );
      expect([...hrefs].sort()).toEqual(
        [...articleIds].map((id) => `/projects/${id}/`).sort(),
      );
    });
  }
});

test.describe('記事の数式', () => {
  test('添字と分子分母の文字が、数式の本文より小さく表示される。', async ({
    page,
    browserIssues,
  }) => {
    const pageCase = PAGES.find(
      (candidate) => candidate.path === '/projects/sokuto/',
    );
    if (pageCase === undefined) {
      throw new Error('/projects/sokuto が検査するページの一覧に無い。');
    }
    await openPage(page, pageCase, browserIssues);

    // 文字を縮める指定は `katex` の CSS が持つ。版が HTML と食い違うと、縮まずに本文と同じ大きさになる。
    const ratios = await page
      .locator('.katex-display .katex-html .sizing.mtight')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const formula = element.closest('.katex');
          if (formula === null) {
            throw new Error('数式の枠が見つからない。');
          }
          return (
            parseFloat(getComputedStyle(element).fontSize) /
            parseFloat(getComputedStyle(formula).fontSize)
          );
        }),
      );

    expect(ratios.length).toBeGreaterThan(0);
    for (const ratio of ratios) {
      expect(ratio).toBeLessThan(1);
    }
  });
});

test.describe('記事の末尾の導線', () => {
  /** 記事のある制作物。 */
  const articles = linkedProjects.filter(({ slug }) => articleIds.has(slug));

  test('検査する記事がある。', () => {
    expect(articles.length).toBeGreaterThan(0);
  });

  for (const { path, slug } of articles) {
    test(`${path} の本文の後に、その制作物の GitHub と Playground へのリンクが出る。`, async ({
      page,
      browserIssues,
    }) => {
      const project = projects.find((item) => item.id === slug);
      const playground = findPlaygroundByProjectId(slug);
      await page.setViewportSize(MOBILE_VIEWPORT);
      await openPage(
        page,
        { path, status: 200, isolated: false },
        browserIssues,
      );

      const links = page.getByRole('navigation', {
        name: 'この制作物へのリンク',
      });
      const github = links.getByRole('link', { name: 'View on GitHub' });
      const demo = links.getByRole('link', { name: 'Playground' });
      // 行き先が無い制作物では、そのリンクを出さない。
      await expect(github).toHaveCount(project?.githubUrl ? 1 : 0);
      await expect(demo).toHaveCount(playground ? 1 : 0);
      const expectedCount =
        Number(Boolean(project?.githubUrl)) + Number(Boolean(playground));
      if (expectedCount === 0) {
        await expect(links).toHaveCount(0);
        return;
      }
      if (project?.githubUrl) {
        await expect(github).toHaveAttribute('href', project.githubUrl);
      }
      if (playground) {
        await expect(demo).toHaveAttribute(
          'href',
          playgroundPath(playground.id),
        );
      }
      await expectTargetSizes(
        links.getByRole('link'),
        '記事の末尾のリンク',
        expectedCount,
      );

      // 本文より後に置く。
      const articleBox = await page.locator('article.prose').boundingBox();
      const linksBox = await links.boundingBox();
      if (articleBox === null || linksBox === null) {
        throw new Error('本文か導線が描画されていない。');
      }
      expect(linksBox.y).toBeGreaterThanOrEqual(
        articleBox.y + articleBox.height,
      );
    });
  }
});
