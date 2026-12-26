/**
 * `src/` で使う色のクラスが、`global.css` の `@theme` にあることのテスト。
 *
 * Tailwind は `@theme` に無い色のクラスを警告せず、CSS を出力しない。そのため、背景や文字の色が当たらないだけになる。
 * サイトのトークンの系統 (`canvas`、`surface`、`border`、`text`、`accent`、`error`、`focus`) で始まる名前だけを検査する。
 * あわせて、テーマに追従しない、任意値に直接書いた色の値を禁じる。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const sourceRoot = new URL('../', import.meta.url);

/** `global.css` の `@theme` ブロックの中身。テーマごとの値だけのブロックと、コメントは含めない。 */
const themeBlock =
  /@theme\s*\{([\s\S]*?)\n\}/u.exec(
    readFileSync(new URL('./global.css', import.meta.url), 'utf8').replaceAll(
      /\/\*[\s\S]*?\*\//gu,
      '',
    ),
  )?.[1] ?? '';

/** `@theme` にある `--color-*` の名前。`--color-` は除く。 */
const definedNames = new Set(
  [...themeBlock.matchAll(/--color-([a-z0-9-]+):/gu)].map(([, name]) => name),
);

/** 色を値に取るユーティリティの接頭辞。`border-t-` のように辺を指定する形も含む。 */
const COLOR_PREFIX =
  'bg|text|border(?:-[trblxyse])?|outline|fill|stroke|ring(?:-offset)?|(?:inset-|drop-|text-)?shadow|inset-ring|caret|accent|divide|decoration|from|via|to';

/** 色のユーティリティのクラス。前の文字で、CSS の変数名 (`--color-…`) の途中への一致を除く。 */
const COLOR_CLASS = new RegExp(
  `(?<![\\w-])(?:${COLOR_PREFIX})-((?:canvas|surface|border|text|accent|error|focus)(?:-[a-zA-Z0-9]+)*)(?![\\w-])`,
  'gu',
);

/** 任意値の中に、固定の色 (HEX、`rgb()`、`hsl()`、`oklch()`、`oklab()`) を持つクラス。 */
const FIXED_COLOR_CLASS = new RegExp(
  `(?<![\\w-])(?:${COLOR_PREFIX})-\\[[^\\]\\s]*?(?:#[0-9a-fA-F]{3,8}(?![0-9a-fA-F])|(?:(?:rgb|hsl)a?|oklch|oklab)\\()[^\\]\\s]*\\]`,
  'gu',
);

/** クラス名を書くファイルの、`src/` からの相対パス。テストは除く。 */
const sourcePaths = readdirSync(sourceRoot, { recursive: true })
  .map(String)
  .filter(
    (path) =>
      /\.(?:astro|tsx|ts|mdx|css)$/u.test(path) && !path.endsWith('.test.ts'),
  );

describe('色のトークン', () => {
  test('`src/` の色のクラスは、すべて定義済みの色を指す。', () => {
    const used = sourcePaths.flatMap((path) =>
      [
        ...readFileSync(new URL(path, sourceRoot), 'utf8').matchAll(
          COLOR_CLASS,
        ),
      ].map(([className, name]) => ({ path, className, name })),
    );
    // 走査や正規表現が壊れて、何も検査せずに成功するのを防ぐ。
    for (const extension of ['.astro', '.tsx']) {
      assert.ok(
        used.some(({ path }) => path.endsWith(extension)),
        `${extension} の色のクラスを検出できない。`,
      );
    }

    const undefinedClasses = used
      .filter(({ name }) => !definedNames.has(name))
      .map(({ path, className }) => `${path}: ${className}`);
    assert.deepEqual([...new Set(undefinedClasses)], []);
  });

  test('`src/` のクラスは、任意値で色の値を直接指定しない。', () => {
    // 正規表現が壊れて、何も検出せずに成功するのを防ぐ。
    assert.deepEqual(
      [
        'sm:bg-[#e3b341]/10 border-t-[#fff] bg-accent-amber',
        'hover:shadow-[0_0_8px_rgba(1,2,3,0.4)]',
        'text-[rgb(1,2,3)] fill-[hsl(1_2%_3%)] stroke-[oklch(70%_0.1_20)]',
        'shadow-[0_0_8px_color-mix(in_srgb,var(--color-accent-cyan)_8%,transparent)]',
      ]
        .join(' ')
        .match(FIXED_COLOR_CLASS),
      [
        'bg-[#e3b341]',
        'border-t-[#fff]',
        'shadow-[0_0_8px_rgba(1,2,3,0.4)]',
        'text-[rgb(1,2,3)]',
        'fill-[hsl(1_2%_3%)]',
        'stroke-[oklch(70%_0.1_20)]',
      ],
    );

    // 固定の色は、テーマの切り替えに追従しない。
    const fixedColorClasses = sourcePaths.flatMap((path) =>
      [
        ...readFileSync(new URL(path, sourceRoot), 'utf8').matchAll(
          FIXED_COLOR_CLASS,
        ),
      ].map(([className]) => `${path}: ${className}`),
    );
    assert.deepEqual([...new Set(fixedColorClasses)], []);
  });

  test('Mermaid の図の色の変数は、対応する色のトークンを参照する。', () => {
    const declarations = [
      ...readFileSync(
        new URL('./global.css', import.meta.url),
        'utf8',
      ).matchAll(/(--pele-[a-z-]+):\s*([^;]+);/gu),
    ]
      .filter(
        ([, name]) =>
          !['--pele-bg', '--pele-font', '--pele-radius'].includes(name),
      )
      .map(([, name, value]) => `${name}: ${value}`);

    // 変数の削除や名前の誤りは、`pele` の固定の既定色になるため、完全に一致することを確かめる。
    assert.deepEqual(declarations, [
      '--pele-fg: var(--color-text-primary)',
      '--pele-muted: var(--color-text-secondary)',
      '--pele-line: var(--color-accent-cyan)',
      '--pele-surface: var(--color-surface)',
      '--pele-surface-alt: var(--color-surface-subtle)',
      '--pele-border: var(--color-border-subtle)',
      '--pele-accent: var(--color-accent-cyan)',
      '--pele-error: var(--color-error)',
      // ライトの上書き。
      '--pele-line: var(--color-accent-blue)',
      '--pele-accent: var(--color-accent-blue)',
    ]);
  });
});
