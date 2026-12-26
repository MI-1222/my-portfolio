/**
 * `global.css` が、分割した書式のファイルを読み込むことのテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** `global.css` の中身。 */
const globalCss = readFileSync(
  new URL('./global.css', import.meta.url),
  'utf8',
);

describe('global.css の読み込み', () => {
  test('本文と Mermaid の書式を、この順に読み込む。', () => {
    // 宣言の順がカスケードに影響するため、順も確かめる。行頭から書いた指定だけを数える。
    const imports = [...globalCss.matchAll(/^@import '(\.\/[^']+)';$/gm)].map(
      ([, path]) => path,
    );

    assert.deepEqual(imports, ['./prose.css', './mermaid.css']);
  });
});
