/**
 * Archify の図の静止画 (`diagram-images.mjs`) と、生成済みの画像のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  diagramImagePath,
  hashDiagramSource,
  IMAGE_THEMES,
  listDiagramSources,
  markSource,
  readSourceHash,
} from './diagram-images.mjs';
import { parseDiagramViewBox } from '../../src/utils/diagramViewBox.ts';

/** 図を置くディレクトリ。 */
const DIAGRAM_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../public/diagrams',
);

/** Archify がテーマを固定して書き出す SVG に似せた入力。 */
const exportedSvg = (theme) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg viewBox="0 0 10 5" data-theme="${theme}" xmlns="http://www.w3.org/2000/svg">`,
    '<style>svg { --bg: #000; }</style>',
    '<rect class="c-bg-rect" /></svg>',
  ].join('\n');

describe('図の静止画の生成', () => {
  it('元の図のハッシュを、ルートの SVG の前に書き込む。', () => {
    for (const theme of IMAGE_THEMES) {
      const image = markSource(exportedSvg(theme), theme, 'ab12');
      assert.ok(image.startsWith('<?xml'), '先頭は XML 宣言のまま。');
      assert.match(image, /<!-- source-sha256: ab12 -->\n<svg viewBox/);
      assert.equal(readSourceHash(image), 'ab12');
    }
  });

  it('テーマの違う SVG と、ルートの SVG が無い入力は、エラーにする。', () => {
    const message = /light テーマではない/;
    assert.throws(
      () => markSource(exportedSvg('dark'), 'light', 'ab12'),
      message,
    );
    assert.throws(
      () => markSource('<p data-theme="light">', 'light', 'ab12'),
      message,
    );
  });

  it('OS の設定に従う指定が残る SVG は、エラーにする。', () => {
    const svg = exportedSvg('dark').replace(
      'svg { --bg: #000; }',
      '@media (prefers-color-scheme: light) { svg { --bg: #fff; } }',
    );
    assert.throws(() => markSource(svg, 'dark', 'ab12'), /OS の設定/);
  });

  it('画像のパスは、図の HTML の拡張子をテーマと svg に置き換える。', () => {
    assert.equal(
      diagramImagePath('/diagrams/a/b.html', 'light'),
      '/diagrams/a/b.light.svg',
    );
    assert.throws(() => diagramImagePath('/diagrams/a/b.svg', 'dark'));
  });
});

describe('生成済みの図の静止画', () => {
  it('すべての図に、今の HTML から作った画像がテーマごとにある。', async () => {
    const sources = await listDiagramSources(DIAGRAM_ROOT);
    assert.ok(sources.length > 0, '図の HTML が無い。');
    for (const source of sources) {
      const html = await readFile(source, 'utf8');
      const hash = hashDiagramSource(html);
      const { width, height } = parseDiagramViewBox(html);
      for (const theme of IMAGE_THEMES) {
        const imagePath = diagramImagePath(source, theme);
        const image = await readFile(imagePath, 'utf8');
        // 失敗した場合は `pnpm run generate:diagram-images` で作り直す。
        assert.equal(readSourceHash(image), hash, `${imagePath} が古い。`);
        const rootTag = /<svg\b[^>]*>/.exec(image)?.[0] ?? '';
        assert.ok(rootTag.includes(` data-theme="${theme}"`), imagePath);
        // 記事の側は、画像の縦横比を HTML の図の `viewBox` から決める。
        assert.ok(
          rootTag.includes(` viewBox="0 0 ${width} ${height}"`),
          imagePath,
        );
        assert.ok(!image.includes('prefers-color-scheme'), imagePath);
        // 本体が欠けていないこと。
        assert.ok(image.trimEnd().endsWith('</svg>'), imagePath);
        assert.match(image, /<title[ >]/, imagePath);
        // 静止画で、外部の参照と script を持たないこと。
        assert.doesNotMatch(
          image,
          /<script|<animate|<foreignObject|[;{]\s*animation(?:-name)?\s*:/,
          imagePath,
        );
        assert.doesNotMatch(
          image,
          /(?:href="|url\(\s*['"]?)https?:/,
          imagePath,
        );
      }
    }
  });

  it('テーマごとの画像は、背景の色が違う。', async () => {
    for (const source of await listDiagramSources(DIAGRAM_ROOT)) {
      const backgrounds = [];
      for (const theme of IMAGE_THEMES) {
        const image = await readFile(diagramImagePath(source, theme), 'utf8');
        // テーマの指定は後ろのものが勝つため、最後の値を読む。
        const background = [...image.matchAll(/--bg:\s*([^;}]+)/g)].at(-1)?.[1];
        assert.ok(background, `${source} の ${theme} に背景の色が無い。`);
        backgrounds.push(background.trim());
      }
      assert.equal(new Set(backgrounds).size, IMAGE_THEMES.length, source);
    }
  });

  it('元の図の無い画像が残っていない。', async () => {
    const sources = await listDiagramSources(DIAGRAM_ROOT);
    const expected = new Set(
      sources.flatMap((source) =>
        IMAGE_THEMES.map((theme) => diagramImagePath(source, theme)),
      ),
    );
    const entries = await readdir(DIAGRAM_ROOT, {
      recursive: true,
      withFileTypes: true,
    });
    const orphans = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.svg'))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => !expected.has(file));
    assert.deepEqual(orphans, []);
  });
});
