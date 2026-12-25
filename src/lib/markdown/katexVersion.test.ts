/**
 * 数式の HTML と CSS を、同じ版の KaTeX から作ることのテスト。
 *
 * HTML は `rehype-katex` が解決する `katex` が作り、CSS は直接依存の `katex` のものを記事のページが読む。
 * KaTeX は版によって HTML のクラス名が変わり、食い違ってもビルドは成功して、数式の表示だけが崩れる。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

/**
 * 指定したモジュールから解決した `katex` の版を返す。
 *
 * @param from 解決の起点になるモジュールの URL。
 * @returns `katex` の版。
 */
function resolveKatexVersion(from: string): string {
  const packagePath = createRequire(from).resolve('katex/package.json');
  return (JSON.parse(readFileSync(packagePath, 'utf8')) as { version: string })
    .version;
}

describe('KaTeX の版', () => {
  test('HTML を作る版と、CSS を読む版が一致する。', () => {
    const htmlVersion = resolveKatexVersion(
      import.meta.resolve('rehype-katex'),
    );
    const cssVersion = resolveKatexVersion(import.meta.url);

    assert.equal(cssVersion, htmlVersion);
  });
});
