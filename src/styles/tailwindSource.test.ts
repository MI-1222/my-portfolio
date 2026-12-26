/**
 * Tailwind がクラス名を走査する範囲 (`global.css`) のテスト。
 *
 * 範囲を指定しないと、Tailwind はリポジトリの直下から走査し、
 * 手元にだけあるディレクトリの文字列も CSS に出力する。そのため、手元と CI のビルドで CSS が食い違う。
 * 指定の文字列だけを検査し、実際の走査の結果は検査しない。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const globalCssUrl = new URL('./global.css', import.meta.url);

/** コメントを除いた `global.css`。コメントの中の指定を、有効な指定と取り違えないためである。 */
const globalCss = readFileSync(globalCssUrl, 'utf8').replaceAll(
  /\/\*[\s\S]*?\*\//gu,
  '',
);

/** `src/` の URL。 */
const sourceRoot = new URL('../', import.meta.url);

describe('Tailwind の走査の範囲', () => {
  test('`src/` を起点にして走査する。', () => {
    const imports = globalCss.match(/@import\s+['"]tailwindcss['"][^;]*;/gu);
    assert.deepEqual(imports, ["@import 'tailwindcss' source('../');"]);
  });

  test('`@source` で `src/` の外を走査に足さない。', () => {
    const outside = [...globalCss.matchAll(/@source\s+['"]([^'"]+)['"]/gu)]
      .map(([, path = '']) => path)
      .filter(
        (path) => !new URL(path, globalCssUrl).href.startsWith(sourceRoot.href),
      );
    assert.deepEqual(outside, []);
  });

  test('テストのファイルは走査から除く。', () => {
    // テストの入力例のクラス名が、本番の CSS に出力されるのを防ぐ。
    // 指定の中の `/**/` がコメントと一致するため、コメントを除く前の内容を読む。
    assert.match(
      readFileSync(globalCssUrl, 'utf8'),
      /^@source not '\.\.\/\*\*\/\*\.test\.ts';$/mu,
    );
  });
});
