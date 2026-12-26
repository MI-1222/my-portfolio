/**
 * 経歴 (`/history`) のタイムラインの表示を確かめる E2E テスト。
 * 幅の狭い画面での読みやすさは `history-mobile.spec.ts` が扱う。
 */
import type { Locator, Page } from '@playwright/test';
import { timelineCommits } from '../src/data/history';
import type { TimelineCommitItem } from '../src/data/history';
import { THEMES } from '../src/scripts/theme';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
  useStoredTheme,
} from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';

/** コメントを持つコミット。 */
const COMMENTED_COMMITS = timelineCommits.filter(
  (commit) => (commit.comments?.length ?? 0) > 0,
);

/**
 * コミットの行 (`<details>`) を返す。行はコミットメッセージと日時で特定する。
 *
 * @param page 経歴を開いたページ。
 * @param commit 対象のコミット。
 * @returns 行の要素。
 */
function rowOf(page: Page, commit: TimelineCommitItem): Locator {
  return page
    .locator('main details')
    .filter({ hasText: commit.commitMessage })
    .filter({ hasText: commit.timestamp })
    .first();
}

test('コメントのある行は、件数と同じ数のカードを、書き手と日時つきで持つ。', async ({
  page,
}) => {
  await page.goto('/history');
  expect(COMMENTED_COMMITS.length).toBeGreaterThan(0);

  for (const commit of COMMENTED_COMMITS) {
    const comments = commit.comments ?? [];
    const row = rowOf(page, commit);
    const heading = row.getByText('Comments', { exact: true });
    await expect(heading.locator('xpath=following-sibling::span')).toHaveText(
      String(comments.length),
    );

    // 見出しの次の要素が一覧で、その子が 1 件ずつのカードである。
    const cards = heading.locator('xpath=../following-sibling::div[1]/div');
    await expect(cards).toHaveCount(comments.length);
    for (const [index, comment] of comments.entries()) {
      const header = cards.nth(index).locator('> div').first();
      await expect(header).toContainText(comment.author ?? 'MI-1222');
      // 日時を持たないコメントは、コミットの日時を出す。
      await expect(header).toContainText(comment.timestamp ?? commit.timestamp);
    }
  }
});

test('すべての行が、グラフの列に、コミットの点と通過するレーンの線を持つ。', async ({
  page,
}) => {
  await page.goto('/history');

  const rows = page.locator('[data-animate="timeline-row"]');
  await expect(rows).toHaveCount(timelineCommits.length);
  for (const [index, commit] of timelineCommits.entries()) {
    const graph = rows.nth(index).locator('[data-animate="timeline-graph"]');
    await expect(graph).toBeVisible();
    // PR のマージは、二重の円で描く。
    await expect(graph.locator('circle')).toHaveCount(commit.isPrMerge ? 2 : 1);
    expect(await graph.locator('line, path').count()).toBeGreaterThanOrEqual(
      commit.activeLanes.length,
    );
    await expect(
      rows.nth(index).locator('[data-animate="timeline-mobile-dot"]'),
    ).toBeHidden();
  }
});

test('幅の狭い画面では、グラフの代わりに、行ごとの点を出す。', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.goto('/history');

  await expect(
    page.locator('[data-animate="timeline-mobile-dot"]:visible'),
  ).toHaveCount(timelineCommits.length);
  await expect(
    page.locator('[data-animate="timeline-graph"]:visible'),
  ).toHaveCount(0);
});

test('経歴の図は、不透明になって表示され、「拡大」でモーダルを開ける。', async ({
  page,
}) => {
  await page.goto('/history');
  const frame = page.locator('[data-mermaid-frame]').first();

  await expect(frame.locator('.mermaid-container > svg')).toBeVisible();
  // 描画の前は透明にしているため、不透明になることも確かめる。
  await expect(frame.locator('.mermaid-container')).toHaveCSS('opacity', '1');
  await expect(frame.locator('.mermaid-placeholder')).toHaveCount(0);

  await frame.getByRole('button', { name: '拡大' }).click();
  await expect(page.locator('#mermaid-modal-svg-wrapper svg')).toBeVisible();
  // 見出しは、図の外に出した題になる。
  await expect(page.locator('#mermaid-modal-title')).toHaveText(
    '2次試験の得点率（%）',
  );
});

test('ソフト遷移で経歴へ戻っても、図を描く。', async ({
  page,
  browserIssues,
}) => {
  // ソフト遷移で Astro が差し込む `data:` の script は CSP に拒まれる。このテストの対象ではないため外す。
  browserIssues.ignore(
    /data:application\/javascript|script-src(-elem)? が data を拒否/u,
  );
  await gotoHydrated(page, '/history');
  const svg = page.locator('.mermaid-container > svg');
  await expect(svg).toBeVisible();
  await markDocument(page);

  await page.locator('header a[href="/"]').first().click();
  // 経歴の URL も `/` で終わるため、パスの全体を比べる。
  await expect(page).toHaveURL('/');
  await page.goBack();

  await expect(page).toHaveURL(/\/history/u);
  await expect(svg).toBeVisible();
  expect(await hasDocumentMark(page)).toBe(true);
});

test('行を開閉すると、高さの変化を `layout-change` で知らせる。', async ({
  page,
}) => {
  await page.goto('/history');
  await expect(page.locator('.mermaid-container > svg')).toBeVisible();
  await page.evaluate(() => {
    window.addEventListener('layout-change', () => {
      const count = Number(document.body.dataset.layoutChanges ?? '0');
      document.body.dataset.layoutChanges = String(count + 1);
    });
  });

  const summary = page.locator('[data-animate="timeline-row"] summary').first();
  await summary.click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-layout-changes',
    '1',
  );
  await summary.click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-layout-changes',
    '2',
  );
});

test('図の構文エラーの表示は、図のコードをマークアップではなく文字のまま出す。', async ({
  page,
  browserIssues,
}) => {
  browserIssues.ignore(/Mermaid render error/u);
  // 経歴の図のコードを、描けない文字列に差し替えて配信する。属性の値は、読み込むと `code` になる。
  const code = 'invalid <b>bold</b> &amp; x<y';
  const attribute = code.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  await page.route('**/history/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /data-mermaid="[^"]*"/u,
      () => `data-mermaid="${attribute}"`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/history/');

  const fallback = page.locator('.mermaid-container > pre');
  await expect(fallback).toHaveText(code);
  await expect(fallback.locator('*')).toHaveCount(0);
  // 図の代わりに出す表示も、透明にせず、読み込み中の表示を残さない。
  await expect(page.locator('.mermaid-container')).toHaveCSS('opacity', '1');
  await expect(page.locator('.mermaid-placeholder')).toHaveCount(0);
});

test.describe('グラフの線の演出', () => {
  /** グラフの線 (縦線と曲線)。 */
  const GRAPH_LINES = '[data-animate="timeline-graph"] :is(path, line)';

  /**
   * 演出が付いた線の数を返す。演出を付けた線は、`pathLength` か破線の指定を持つ。
   *
   * @param page 経歴を開いたページ。
   * @returns 演出の指定が残っている線の数。
   */
  const countAnimatedLines = (page: Page): Promise<number> =>
    page
      .locator(GRAPH_LINES)
      .evaluateAll(
        (lines) =>
          lines.filter(
            (line) =>
              line.hasAttribute('pathLength') ||
              (line as SVGElement).style.strokeDasharray !== '',
          ).length,
      );

  test('グラフを出さない幅では作らず、出す幅では全部の線を描き切り、狭めると外す。', async ({
    page,
  }) => {
    // 演出は空き時間に読み込まれる。画面内の行のモバイルの点が脈動したことで、初期化の完了を知る。
    await page.addInitScript(() => {
      new MutationObserver((records) => {
        for (const { target } of records) {
          if (
            target instanceof HTMLElement &&
            target.dataset.animate === 'timeline-mobile-dot'
          ) {
            document.documentElement.dataset.motionStarted = 'true';
          }
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
      });
    });
    await page.setViewportSize({ width: 639, height: 900 });
    await page.goto('/history');
    await expect(page.locator('html')).toHaveAttribute(
      'data-motion-started',
      'true',
    );
    const lineCount = await page.locator(GRAPH_LINES).count();
    expect(lineCount).toBeGreaterThan(0);
    expect(await countAnimatedLines(page)).toBe(0);

    // 区切りの 640px 以上では、全部の行が画面に収まる高さにして、線が最後まで伸びることを確かめる。
    await page.setViewportSize({ width: 640, height: 20_000 });
    await expect.poll(() => countAnimatedLines(page)).toBe(lineCount);
    await expect
      .poll(() =>
        page
          .locator(GRAPH_LINES)
          .evaluateAll(
            (lines) =>
              lines.filter(
                (line) =>
                  Number.parseFloat(getComputedStyle(line).strokeDashoffset) !==
                  0,
              ).length,
          ),
      )
      .toBe(0);

    await page.setViewportSize({ width: 639, height: 900 });
    await expect.poll(() => countAnimatedLines(page)).toBe(0);
  });
});

for (const { width, shown, hidden } of [
  { width: 1280, shown: 'circle', hidden: 'mobile-dot' },
  { width: 639, shown: 'mobile-dot', hidden: 'circle' },
] as const) {
  test(`幅 ${width}px では、表示している側の点だけが脈動する。`, async ({
    page,
  }) => {
    // 点の脈動は、`style` か `transform` の属性の書き換えとして現れる。
    await page.addInitScript(() => {
      new MutationObserver((records) => {
        for (const { target } of records) {
          const element = target as Element;
          if (element.matches('[data-animate="timeline-graph"] circle')) {
            document.documentElement.dataset.circlePulsed = 'true';
          }
          if (element.matches('[data-animate="timeline-mobile-dot"]')) {
            document.documentElement.dataset.mobileDotPulsed = 'true';
          }
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'transform'],
      });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/history');

    const root = page.locator('html');
    await expect(root).toHaveAttribute(`data-${shown}-pulsed`, 'true');
    expect(await root.getAttribute(`data-${hidden}-pulsed`)).toBeNull();
  });
}

/** 経歴のグラフと凡例の色の測定結果。 */
interface GraphColors {
  /** ページの背景色。 */
  canvas: string;
  /** アクセントのトークンの解決値。 */
  tokens: string[];
  /** PR のマージに使うアクセントの解決値。 */
  merge: string;
  /** 線、点の枠、凡例の点、モバイルの点の色。 */
  marks: string[];
  /** 点の中の塗り。 */
  ringFills: string[];
  /** PR のマージの内側の点の塗り。 */
  mergeDotFills: string[];
}

/**
 * 色の相対輝度の比 (WCAG のコントラスト比) を返す。
 *
 * @param first `rgb(r, g, b)` の色。
 * @param second `rgb(r, g, b)` の色。
 * @returns コントラスト比。
 */
function contrastRatio(first: string, second: string): number {
  const luminance = (color: string): number => {
    const [red = 0, green = 0, blue = 0] = (color.match(/\d+/gu) ?? [])
      .slice(0, 3)
      .map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return (light + 0.05) / (dark + 0.05);
}

for (const theme of THEMES) {
  test(`${theme} テーマで、グラフと凡例の色はアクセントのトークンと一致し、背景と 3:1 以上である。`, async ({
    page,
    context,
  }) => {
    await useStoredTheme(context, theme);
    await page.goto('/history');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const colors = await page.evaluate((): GraphColors => {
      const unique = (values: string[]): string[] => [...new Set(values)];
      const computed = (
        selector: string,
        property: 'stroke' | 'fill' | 'backgroundColor',
      ): string[] =>
        unique(
          [...document.querySelectorAll(selector)].map(
            (element) => getComputedStyle(element)[property],
          ),
        );
      const probe = document.body.appendChild(document.createElement('span'));
      const resolve = (accent: string): string => {
        probe.style.color = `var(--color-accent-${accent})`;
        return getComputedStyle(probe).color;
      };
      const accents = ['green', 'cyan', 'amber', 'coral', 'blue', 'purple'];
      const tokens = accents.map(resolve);
      const merge = resolve('purple');
      probe.remove();

      const graph = '[data-animate="timeline-graph"]';
      return {
        canvas: getComputedStyle(document.body).backgroundColor,
        tokens,
        merge,
        marks: unique([
          ...computed(`${graph} :is(path, line)`, 'stroke'),
          ...computed(`${graph} circle.fill-canvas`, 'stroke'),
          ...computed('[data-legend-dot]', 'backgroundColor'),
          ...computed(
            '[data-animate="timeline-mobile-dot"]',
            'backgroundColor',
          ),
        ]),
        ringFills: computed(`${graph} circle.fill-canvas`, 'fill'),
        mergeDotFills: computed(`${graph} circle:not(.fill-canvas)`, 'fill'),
      };
    });

    expect(colors.marks.length).toBeGreaterThan(1);
    for (const color of colors.marks) {
      // 未定義の変数は `none` や透明になるため、トークンの色との一致で確かめる。
      expect(colors.tokens).toContain(color);
      expect(
        contrastRatio(color, colors.canvas),
        `${color} と ${colors.canvas}`,
      ).toBeGreaterThanOrEqual(3);
    }
    expect(colors.ringFills).toEqual([colors.canvas]);
    expect(colors.mergeDotFills).toEqual([colors.merge]);
  });
}
