import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CommandDefinition } from '../types';
import {
  attachAliasCompletion,
  collectAliases,
  computeCompletionForCommands,
  findCommand,
  tokenizeInput,
} from './commandResolver';

/** テスト用のダミーハンドラ。 */
const noopHandler = () => {};

/** テスト用のコマンド定義一覧。 */
const SAMPLE_COMMANDS: readonly CommandDefinition[] = [
  {
    name: 'help',
    description: 'ヘルプを表示する。',
    usage: 'help [command]',
    handler: noopHandler,
  },
  {
    name: 'neofetch',
    aliases: ['sysinfo'],
    description: 'システム情報を表示する。',
    usage: 'neofetch',
    subCommands: ['--short'],
    handler: noopHandler,
  },
  {
    name: 'fidelogic-vault',
    aliases: ['fv'],
    description: 'fidelogic-vault CLI を操作する。',
    usage: 'fidelogic-vault <subcommand>',
    subCommands: ['audit', 'scope', 'init', 'tamper'],
    subCommandArgs: {
      tamper: ['record', 'version', 'magic', 'rollback', 'restore'],
    },
    handler: noopHandler,
  },
];

describe('tokenizeInput', () => {
  const cases: readonly {
    name: string;
    input: string;
    expected: {
      commandName: string;
      args: string[];
      unclosedQuote?: '"' | "'";
    };
  }[] = [
    {
      name: '通常のコマンドと引数',
      input: 'fv set github-token ghp_1234',
      expected: {
        commandName: 'fv',
        args: ['set', 'github-token', 'ghp_1234'],
      },
    },
    {
      name: 'コマンド名を小文字へ正規化する',
      input: 'FV Audit',
      expected: { commandName: 'fv', args: ['Audit'] },
    },
    {
      name: '引用符で囲まれた空白を含む引数',
      input: 'fv set "api key" \'secret value\'',
      expected: { commandName: 'fv', args: ['set', 'api key', 'secret value'] },
    },
    {
      name: '空文字と空白のみ',
      input: '   ',
      expected: { commandName: '', args: [] },
    },
    {
      name: '日本語マルチバイト引数',
      input: 'fv set メモ "テスト値"',
      expected: { commandName: 'fv', args: ['set', 'メモ', 'テスト値'] },
    },
    {
      name: '語の途中の引用符は、前後の文字とつなげて 1 語にする',
      input: 'projects --category="systems"',
      expected: { commandName: 'projects', args: ['--category=systems'] },
    },
    {
      name: '引用符の前後に文字が続いても 1 語にする',
      input: 'echo a"b c"d',
      expected: { commandName: 'echo', args: ['ab cd'] },
    },
    {
      name: '空の引用符を挟んでも 1 語のままにする',
      input: "echo a''b",
      expected: { commandName: 'echo', args: ['ab'] },
    },
    {
      name: '単独の空の引用符は、空の語にする',
      input: 'echo "" x',
      expected: { commandName: 'echo', args: ['', 'x'] },
    },
    {
      name: '二重引用符の中の単一引用符は、文字として扱う',
      input: `echo "it's"`,
      expected: { commandName: 'echo', args: ["it's"] },
    },
    {
      name: '単一引用符の中の二重引用符は、文字として扱う',
      input: `echo 'say "hi"'`,
      expected: { commandName: 'echo', args: ['say "hi"'] },
    },
    {
      name: 'タブと連続する空白も区切りにする',
      input: 'fv\tset   a',
      expected: { commandName: 'fv', args: ['set', 'a'] },
    },
    {
      name: '引用符で囲んだコマンド名も、小文字にして引く',
      input: '"FV" audit',
      expected: { commandName: 'fv', args: ['audit'] },
    },
    {
      name: 'バックスラッシュは、エスケープにせず文字のまま残す',
      input: 'echo a\\b "c\\d"',
      expected: { commandName: 'echo', args: ['a\\b', 'c\\d'] },
    },
    {
      name: '閉じていない二重引用符は、語を返さずに知らせる',
      input: 'echo "hello world',
      expected: { commandName: '', args: [], unclosedQuote: '"' },
    },
    {
      name: '閉じていない単一引用符は、語を返さずに知らせる',
      input: "echo ok 'abc",
      expected: { commandName: '', args: [], unclosedQuote: "'" },
    },
  ];

  for (const tc of cases) {
    it(tc.name, () => {
      assert.deepEqual(tokenizeInput(tc.input), tc.expected);
    });
  }
});

describe('findCommand', () => {
  it('正規コマンド名で見つかる', () => {
    const found = findCommand('fidelogic-vault', SAMPLE_COMMANDS);
    assert.equal(found?.name, 'fidelogic-vault');
  });

  it('エイリアス名で見つかる', () => {
    const found = findCommand('fv', SAMPLE_COMMANDS);
    assert.equal(found?.name, 'fidelogic-vault');
  });

  it('大文字小文字を区別しない', () => {
    assert.equal(findCommand('FV', SAMPLE_COMMANDS)?.name, 'fidelogic-vault');
    assert.equal(findCommand('SysInfo', SAMPLE_COMMANDS)?.name, 'neofetch');
  });

  it('空文字または存在しない名前では undefined を返す', () => {
    assert.equal(findCommand('', SAMPLE_COMMANDS), undefined);
    assert.equal(findCommand('unknown', SAMPLE_COMMANDS), undefined);
  });
});

describe('collectAliases', () => {
  it('エイリアス定義だけを順番通りに収集する', () => {
    assert.deepEqual(collectAliases(SAMPLE_COMMANDS), [
      {
        alias: 'sysinfo',
        target: 'neofetch',
        description: 'システム情報を表示する。',
      },
      {
        alias: 'fv',
        target: 'fidelogic-vault',
        description: 'fidelogic-vault CLI を操作する。',
      },
    ]);
  });

  it('コマンドが空配列なら空配列を返す', () => {
    assert.deepEqual(collectAliases([]), []);
  });
});

describe('attachAliasCompletion', () => {
  const aliasCommand: CommandDefinition = {
    name: 'alias',
    description: 'エイリアスを表示する。',
    subCommands: ['stale'],
    handler: noopHandler,
  };

  it('alias の補完候補を、ほかの定義のエイリアスから作り直す。', () => {
    const result = attachAliasCompletion([aliasCommand, ...SAMPLE_COMMANDS]);
    assert.deepEqual(result[0].subCommands, ['sysinfo', 'fv']);
  });

  it('alias 以外の定義は、同じオブジェクトのまま返す。', () => {
    const result = attachAliasCompletion([aliasCommand, ...SAMPLE_COMMANDS]);
    SAMPLE_COMMANDS.forEach((command, index) => {
      assert.equal(result[index + 1], command);
    });
  });

  it('元の alias の定義は書き換えない。', () => {
    attachAliasCompletion([aliasCommand, ...SAMPLE_COMMANDS]);
    assert.deepEqual(aliasCommand.subCommands, ['stale']);
  });
});

describe('computeCompletionForCommands', () => {
  const cases: readonly {
    name: string;
    input: string;
    expected: { completedInput?: string; candidates: string[] };
  }[] = [
    {
      name: '1単語目でコマンド名とエイリアスの複数が一致する',
      input: 'f',
      expected: { candidates: ['fidelogic-vault', 'fv'] },
    },
    {
      name: '1単語目でエイリアスが一意に一致する',
      input: 'fv',
      expected: { completedInput: 'fv ', candidates: ['fv'] },
    },
    {
      name: '1単語目で一致なし',
      input: 'zzz',
      expected: { candidates: [] },
    },
    {
      name: '空白のみでは全コマンドとエイリアスが候補になる',
      input: '   ',
      expected: {
        candidates: ['help', 'neofetch', 'sysinfo', 'fidelogic-vault', 'fv'],
      },
    },
    {
      name: 'エイリアス経由で2単語目のサブコマンドを一意補完する',
      input: 'fv au',
      expected: { completedInput: 'fv audit ', candidates: ['audit'] },
    },
    {
      name: 'エイリアスと末尾スペースで全サブコマンド候補を返す',
      input: 'fv ',
      expected: { candidates: ['audit', 'scope', 'init', 'tamper'] },
    },
    {
      name: '3単語目でサブコマンド固有の引数を補完する',
      input: 'fv tamper ro',
      expected: {
        completedInput: 'fv tamper rollback ',
        candidates: ['rollback'],
      },
    },
    {
      name: '3単語目で候補が複数ある場合は絞り込む',
      input: 'fv tamper re',
      expected: { candidates: ['record', 'restore'] },
    },
    {
      name: '3単語目で固有引数の定義が無いサブコマンドでは空を返す',
      input: 'fv init my',
      expected: { candidates: [] },
    },
    {
      name: '3単語目が空なら、3単語目の候補をすべて返す',
      input: 'fv tamper ',
      expected: {
        candidates: ['record', 'version', 'magic', 'rollback', 'restore'],
      },
    },
    {
      name: '4単語目が空でも、3単語目の候補を出さない',
      input: 'fv tamper record ',
      expected: { candidates: [] },
    },
    {
      name: '4単語目では、3単語目の候補を出さない',
      input: 'fv tamper record r',
      expected: { candidates: [] },
    },
    {
      name: '大文字で打ったエイリアスは、定義の表記に直して補完する',
      input: 'FV au',
      expected: { completedInput: 'fv audit ', candidates: ['audit'] },
    },
    {
      name: '大文字で打ったコマンド名も、定義の表記に直して補完する',
      input: 'FIDELOGIC-VAULT sc',
      expected: {
        completedInput: 'fidelogic-vault scope ',
        candidates: ['scope'],
      },
    },
    {
      name: '大文字で打ったサブコマンドも、定義の表記に直して3単語目を補完する',
      input: 'Fv TAMPER ro',
      expected: {
        completedInput: 'fv tamper rollback ',
        candidates: ['rollback'],
      },
    },
    {
      name: '存在しないコマンドの2単語目は空を返す',
      input: 'unknown foo',
      expected: { candidates: [] },
    },
  ];

  for (const tc of cases) {
    it(tc.name, () => {
      assert.deepEqual(
        computeCompletionForCommands(tc.input, SAMPLE_COMMANDS),
        tc.expected,
      );
    });
  }
});
