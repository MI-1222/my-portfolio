/**
 * ターミナルの基本コマンド (`systemCommands.tsx`) のテスト。
 * `executeCommand` を通して、登録された実物のコマンドを動かす。
 * `theme` は今のテーマを `document` から読むため、DOM の無い Node では検査しない。
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { allCommands, executeCommand } from './registry';
import {
  createTestContext,
  findElements,
  vnodeText,
  type TestContextRecord,
} from './terminalTestContext';

/** 入力を実行し、記録を返す。 */
async function run(input: string): Promise<TestContextRecord> {
  const record = createTestContext();
  await executeCommand(input, record.context);
  return record;
}

/** `help` の一覧に載せるコマンド。隠しコマンド (`curl` など) は載せない。 */
const LISTED_IN_HELP = [
  'help',
  'whoami',
  'projects',
  'history',
  'skills',
  'ls',
  'cat',
  'neofetch',
  'sokuto',
  'fidelogic-vault',
  'alias',
  'lean',
  'theme',
  'clear',
  'exit',
];

describe('help', () => {
  it('引数が無ければ、主なコマンドの一覧を 1 行で出す。', async () => {
    const record = await run('help');
    assert.equal(record.lines.length, 1);
    assert.equal(record.lines[0].type, 'output');
    const labels = findElements(
      record.lines[0].raw.node,
      (type, props) => type === 'span' && String(props.class).includes('w-40'),
    ).map((props) => vnodeText(props.children));
    const listed = labels.flatMap((label) =>
      label.replace(/\s*\(.*\)$/, '').split(' / '),
    );
    assert.deepEqual([...listed].sort(), [...LISTED_IN_HELP].sort());
    for (const name of listed) {
      assert.ok(
        allCommands.some((command) => command.name === name),
        `${name} は登録されていない。`,
      );
    }
  });

  it('コマンド名を渡すと、名前、説明、使い方を出す。', async () => {
    const record = await run('help cat');
    const cat = allCommands.find((command) => command.name === 'cat');
    assert.ok(cat?.usage);
    assert.equal(record.lines.length, 1);
    const text = record.lines[0].text;
    assert.ok(text.includes(cat.name));
    assert.ok(text.includes(cat.description));
    assert.ok(text.includes(cat.usage));
  });

  it('エイリアスや大文字の名前でも、正規のコマンドの詳細を出す。', async () => {
    const viaAlias = await run('help fv');
    const viaUpper = await run('help FIDELOGIC-VAULT');
    assert.match(viaAlias.lines[0].text, /^fidelogic-vault/);
    assert.match(viaAlias.lines[0].text, /alias: fv/);
    assert.equal(viaAlias.lines[0].text, viaUpper.lines[0].text);
  });

  it('未知のコマンド名では、その名前を含むエラーを出す。', async () => {
    const record = await run('help nosuch');
    assert.equal(record.lines.length, 1);
    assert.equal(record.lines[0].type, 'error');
    assert.match(record.lines[0].text, /'nosuch'/);
  });
});

describe('alias', () => {
  it('引数が無ければ、登録されたエイリアスをすべて出す。', async () => {
    const record = await run('alias');
    const text = record.lines[0].text;
    for (const command of allCommands) {
      for (const alias of command.aliases ?? []) {
        assert.ok(text.includes(`alias ${alias}='${command.name}'`), alias);
      }
    }
  });

  it('名前を渡すと、そのエイリアスだけを出す (大文字小文字を区別しない)。', async () => {
    const record = await run('alias FV');
    const text = record.lines[0].text;
    assert.ok(text.includes("alias fv='fidelogic-vault'"));
    assert.ok(!text.includes('sysinfo'));
  });

  it('未定義の名前では、エラーを出す。', async () => {
    const record = await run('alias nosuch');
    assert.equal(record.lines.length, 1);
    assert.equal(record.lines[0].type, 'error');
    assert.match(record.lines[0].text, /nosuch/);
  });
});

describe('clear', () => {
  it('出力をすべて消し、何も出力しない。', async () => {
    const record = createTestContext();
    record.context.addLine({ type: 'output', text: 'before' });
    await executeCommand('clear', record.context);
    assert.equal(record.clearCount, 1);
    assert.deepEqual(record.lines, []);
  });
});

describe('exit', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  afterEach(() => {
    mock.timers.reset();
  });

  it('終了の挨拶を出し、待ちの後にターミナルを閉じる。', async () => {
    const record = createTestContext();
    const pending = executeCommand('exit', record.context);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(record.lines[0].text, /Goodbye/);
    assert.equal(record.closeCount, 0);
    mock.timers.tick(149);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(record.closeCount, 0, '150ms より前には閉じない。');
    mock.timers.tick(1);
    await pending;
    assert.equal(record.closeCount, 1);
    assert.deepEqual(record.busyChanges, [true, false]);
  });
});

describe('echo', () => {
  const cases = [
    { name: '引数を空白 1 つで連結する', input: 'echo a   b', expected: 'a b' },
    {
      name: '引用符の中の空白は保つ',
      input: 'echo "a   b" c',
      expected: 'a   b c',
    },
    { name: '引数が無ければ空の行を出す', input: 'echo', expected: '' },
    {
      name: '日本語をそのまま出す',
      input: 'echo こんにちは 世界',
      expected: 'こんにちは 世界',
    },
  ];
  for (const { name, input, expected } of cases) {
    it(`${name}。`, async () => {
      const record = await run(input);
      assert.deepEqual(
        record.lines.map(({ type, text }) => ({ type, text })),
        [{ type: 'output', text: expected }],
      );
    });
  }
});
