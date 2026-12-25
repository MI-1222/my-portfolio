/**
 * 記事の Mermaid の図を扱う E2E テストの共通の手順。
 */
import type { Page } from '@playwright/test';

/** sokuto の記事の Mermaid の図の数。 */
export const SOKUTO_DIAGRAM_COUNT = 3;

/**
 * 記事の Mermaid の図が、指定した数だけ描かれるまで待つ。
 *
 * 図は読み込みの後に非同期でコードの表示から SVG に差し替わり、記事の高さが変わる。
 * 待たずに見出しへ移動すると、移動の後に高さが変わって、見出しが画面の外へずれる。
 * 差し替えは 1 枚ずつ進むため、すべての図の数を指定する。
 * 描画に失敗した図は数えないため、時間切れになる。
 *
 * @param page 図を持つ記事を開いたページ。
 * @param diagramCount 記事の図の数。
 */
export async function waitForMermaidRendered(
  page: Page,
  diagramCount: number,
): Promise<void> {
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('article.prose .mermaid-rendered svg')
        .length === count,
    diagramCount,
  );
}
