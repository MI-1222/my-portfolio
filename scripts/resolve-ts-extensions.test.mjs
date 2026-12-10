/**
 * `resolve-ts-extensions.mjs` の解決と読み込みのフックのテスト。
 * `pnpm run test` はこのフックを読み込んだ状態で動くため、一時ディレクトリに置いたファイルを動的に import して挙動を確かめる。
 * JSX の変換そのものは、ターミナルのコマンドのテスト (`.tsx` を読み込む) が確かめる。
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 一時ディレクトリ。テストの後に消す。 */
let directory = '';

/** 一時ディレクトリのファイルを import する。 */
function importFixture(name) {
  return import(pathToFileURL(join(directory, name)).href);
}

before(() => {
  directory = mkdtempSync(join(tmpdir(), 'resolve-ts-extensions-'));
  const files = {
    'both.ts': "export const kind: string = 'ts';\n",
    'both.tsx': "export const kind: string = 'tsx';\n",
    'prefers-ts.ts': "export { kind } from './both';\n",
    'only-tsx.tsx': "export const kind: string = 'tsx';\n",
    'finds-tsx.ts': "export { kind } from './only-tsx';\n",
    'finds-tsx-from-tsx.tsx': "export { kind } from './only-tsx';\n",
    'broken.tsx': 'export const = ;\n',
    'imports-broken.ts': "export * from './broken';\n",
    'missing.ts': "export * from './nothing';\n",
    'plain.mjs': "export * from './both';\n",
  };
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(directory, name), content);
  }
});

after(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('拡張子の無い相対 import の解決', () => {
  it('.ts と .tsx の両方があれば、.ts を選ぶ。', async () => {
    assert.equal((await importFixture('prefers-ts.ts')).kind, 'ts');
  });

  it('.tsx しか無ければ、.tsx を選ぶ (.ts と .tsx のどちらから読んでも)。', async () => {
    assert.equal((await importFixture('finds-tsx.ts')).kind, 'tsx');
    assert.equal((await importFixture('finds-tsx-from-tsx.tsx')).kind, 'tsx');
  });

  it('どちらも無ければ、元の ERR_MODULE_NOT_FOUND を投げる。', async () => {
    await assert.rejects(importFixture('missing.ts'), (error) => {
      assert.equal(error.code, 'ERR_MODULE_NOT_FOUND');
      assert.match(error.message, /nothing/);
      assert.doesNotMatch(error.message, /nothing\.tsx?/);
      return true;
    });
  });

  it('.ts / .tsx 以外からの import には、拡張子を補わない。', async () => {
    await assert.rejects(importFixture('plain.mjs'), {
      code: 'ERR_MODULE_NOT_FOUND',
    });
  });
});

describe('.tsx の読み込み', () => {
  it('型の注釈を除いて、ESM として読み込む。', async () => {
    assert.equal((await importFixture('only-tsx.tsx')).kind, 'tsx');
  });

  it('構文の誤りは、ファイル名と位置を含む SyntaxError にする。', async () => {
    await assert.rejects(importFixture('imports-broken.ts'), (error) => {
      assert.ok(error instanceof SyntaxError);
      assert.match(error.message, /broken\.tsx:1:\d+:/);
      return true;
    });
  });
});
