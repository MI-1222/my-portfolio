/**
 * ターミナルの仮想ファイルシステムのコマンド (`fsCommands.tsx`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allCommands, collectAliases, executeCommand } from './registry';
import { readVirtualFile, VIRTUAL_FILES } from '../virtualFs';
import {
  createTestContext,
  type TestContextRecord,
} from './terminalTestContext';

/** 入力を実行し、記録を返す。 */
async function run(input: string): Promise<TestContextRecord> {
  const record = createTestContext();
  await executeCommand(input, record.context);
  return record;
}

/** 仮想ファイルの名前。隠しファイル (`.` で始まる) とそれ以外に分ける。 */
const fileNames = Object.keys(VIRTUAL_FILES);
const hiddenNames = fileNames.filter((name) => name.startsWith('.'));
const visibleNames = fileNames.filter((name) => !name.startsWith('.'));

describe('ls', () => {
  it('前提: 仮想ファイルに、隠しファイルとそれ以外の両方がある。', () => {
    assert.ok(hiddenNames.length > 0);
    assert.ok(visibleNames.length > 0);
  });

  it('引数が無ければ、隠しファイルを除いて並べる。', async () => {
    const { lines } = await run('ls');
    const text = lines[0].text;
    for (const name of visibleNames) {
      assert.ok(text.includes(name), name);
    }
    for (const name of hiddenNames) {
      assert.ok(!text.includes(name), name);
    }
    assert.ok(text.includes(`合計: ${visibleNames.length} 件`));
  });

  for (const flag of ['-a', '-la']) {
    it(`${flag} では、隠しファイルも並べる。`, async () => {
      const { lines } = await run(`ls ${flag}`);
      const text = lines[0].text;
      for (const name of fileNames) {
        assert.ok(text.includes(name), name);
      }
      assert.ok(text.includes(`合計: ${fileNames.length} 件`));
    });
  }
});

describe('cat', () => {
  for (const name of fileNames) {
    it(`${name} の本文を出す。`, async () => {
      const { lines } = await run(`cat ${name}`);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].type, 'output');
      assert.equal(
        lines[0].text,
        readVirtualFile(VIRTUAL_FILES[name], allCommands),
      );
    });
  }

  it('.mishrc のエイリアスの行は、登録済みのエイリアスと一致する。', async () => {
    const { lines } = await run('cat .mishrc');
    const aliasLines = lines[0].text
      .split('\n')
      .filter((line) => line.startsWith('alias '));

    assert.deepEqual(
      aliasLines,
      collectAliases(allCommands).map(
        ({ alias, target }) => `alias ${alias}='${target}'`,
      ),
    );
    assert.ok(aliasLines.includes("alias fv='fidelogic-vault'"));
  });

  it('.mishrc のエイリアスの行は、渡したコマンド一覧から作る。', () => {
    const content = readVirtualFile(VIRTUAL_FILES['.mishrc'], [
      {
        name: 'sample',
        aliases: ['s1', 's2'],
        description: '',
        usage: 'sample',
        handler: () => {},
      },
    ]);

    assert.ok(
      content.includes("alias s1='sample'\nalias s2='sample'\n"),
      content,
    );
    assert.ok(!content.includes('alias fv='), content);
  });

  it('引数が無ければ、使い方のエラーを出す。', async () => {
    const { lines } = await run('cat');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /cat <filename>/);
  });

  it('無いファイルでは、その名前を含むエラーを出す。', async () => {
    const { lines } = await run('cat nosuch.txt');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /^cat: nosuch\.txt:/);
  });

  it('Object.prototype の名前 (constructor など) も、無いファイルとして扱う。', async () => {
    for (const name of [
      'constructor',
      'toString',
      '__proto__',
      'hasOwnProperty',
    ]) {
      const { lines } = await run(`cat ${name}`);
      assert.equal(lines.length, 1, name);
      assert.equal(lines[0].type, 'error', name);
      assert.ok(lines[0].text.startsWith(`cat: ${name}:`), name);
    }
  });

  it('ファイル名の大文字小文字を区別する。', async () => {
    const { lines } = await run(`cat ${visibleNames[0].toUpperCase()}`);
    assert.equal(lines[0].type, 'error');
  });
});

describe('pwd', () => {
  it('ホームのディレクトリを出す。', async () => {
    const { lines } = await run('pwd');
    assert.deepEqual(
      lines.map(({ type, text }) => ({ type, text })),
      [{ type: 'output', text: '/home/guest' }],
    );
  });
});
