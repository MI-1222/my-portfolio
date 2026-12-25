/**
 * 幅の狭い画面の文字の大きさの、ソースの検査。
 *
 * 12px 未満の文字のクラスは、幅 640px 未満で 12px にする指定 (`max-sm:text-xs`) と組にする。
 * 操作しないと出ない状態の表示は、実ブラウザの検査が届かないため、ここで確かめる。
 * ターミナルとコマンドパレットは、端末風の表示のため対象外にする。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SOURCE_DIR = fileURLToPath(new URL('../', import.meta.url));

/** 検査しないディレクトリ (`src/` からの相対パス)。 */
const EXCLUDED = ['components/islands/terminal/', 'components/islands/cmdk/'];

/** 12px (0.75rem) 未満の文字のクラス。 */
const SMALL_CLASS =
  /text-\[(?:(?:\d|1[01])(?:\.\d+)?px|0\.(?:[0-6]\d*|7(?:[0-4]\d*)?)rem)\]/;

/**
 * 組になる指定が無い、12px 未満の文字のクラスがある行かを返す。
 * クラスの順は整形で入れ替わるため、引用符で区切った同じ文字列の中にあるかで判定する。
 * 行をまたぐテンプレートリテラルも拾うため、引用符が閉じていることは求めない。
 */
function hasUnpairedSmallClass(line: string): boolean {
  return line
    .split(/["'`]/)
    .some((text) => SMALL_CLASS.test(text) && !text.includes('max-sm:text-xs'));
}

describe('12px 未満の文字のクラス', () => {
  const files = readdirSync(SOURCE_DIR, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && /\.(astro|mdx|tsx?)$/.test(entry.name))
    .filter((entry) => !entry.name.endsWith('.test.ts'))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({
      path,
      name: relative(SOURCE_DIR, path).split(sep).join('/'),
    }))
    .filter(({ name }) => !EXCLUDED.some((prefix) => name.startsWith(prefix)));

  test('検査するファイルがある。', () => {
    assert.ok(files.some(({ name }) => name.endsWith('WorksGrid.astro')));
    assert.ok(files.some(({ name }) => name.endsWith('AttackerPanel.tsx')));
  });

  test('組の指定が無い文字列だけを違反にすることを確認。', () => {
    assert.ok(hasUnpairedSmallClass('class="font-mono text-[11px]"'));
    assert.ok(hasUnpairedSmallClass("a ? 'text-[10px]' : 'max-sm:text-xs'"));
    assert.ok(
      !hasUnpairedSmallClass(
        'class="text-[11px] tracking-wide max-sm:text-xs"',
      ),
    );
    assert.ok(hasUnpairedSmallClass('class={`font-mono text-[11px] ${'));
    assert.ok(hasUnpairedSmallClass('class="text-[0.7rem]"'));
    assert.ok(!hasUnpairedSmallClass('class="text-[0.75rem]"'));
    assert.ok(!hasUnpairedSmallClass('class="text-xs sm:text-[13px]"'));
  });

  test('幅の狭い画面で 12px にする指定と組になっていることを確認。', () => {
    const violations = files.flatMap(({ path, name }) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          hasUnpairedSmallClass(line) ? [`${name}:${index + 1}`] : [],
        ),
    );
    assert.deepEqual(violations, []);
  });
});
