/**
 * Archify の図 (`public/diagrams/` の HTML) から、テーマごとの静止画 (SVG) を作るスクリプト。
 *
 * 記事は、幅の狭い画面とタッチ端末では、図の iframe の代わりにこの画像を表示する。
 * 画像は図の HTML の隣に `<図>.<テーマ>.svg` で置き、git で管理する。
 * 図を作り直したら、このスクリプトも実行する。実行を忘れると、`diagram-images.test.mjs` が失敗する。
 *
 * 図の書き出しの機能 (Export の、テーマを固定した SVG) を、ブラウザで操作して使う。
 * 初回は `pnpm exec playwright install chromium` でブラウザを導入する。
 *
 * 使い方:
 *
 *     pnpm run generate:diagram-images
 */
import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  diagramImagePath,
  hashDiagramSource,
  IMAGE_THEMES,
  listDiagramSources,
  markSource,
} from './lib/diagram-images.mjs';

/** リポジトリのルート。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const browser = await chromium.launch();
try {
  for (const source of await listDiagramSources(
    path.join(ROOT, 'public/diagrams'),
  )) {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(source).href);
    const hash = hashDiagramSource(await readFile(source, 'utf8'));
    for (const theme of IMAGE_THEMES) {
      await page.locator('#btn-export').click();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator(`#export-menu button[data-format="svg-${theme}"]`).click(),
      ]);
      const svg = await readFile(await download.path(), 'utf8');
      const output = diagramImagePath(source, theme);
      await writeFile(output, markSource(svg, theme, hash));
      process.stdout.write(`生成しました: ${path.relative(ROOT, output)}\n`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
