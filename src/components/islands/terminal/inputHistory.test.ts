/**
 * ターミナルの入力履歴の操作 (`inputHistory.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendHistory,
  INITIAL_HISTORY_CURSOR,
  stepHistory,
  type HistoryCursor,
} from './inputHistory';

/** テスト用の履歴 (古い順)。 */
const ENTRIES = ['help', 'ls -a', 'cat about.md'] as const;

describe('stepHistory', () => {
  const cases: readonly {
    name: string;
    entries: readonly string[];
    cursor: HistoryCursor;
    currentInput: string;
    direction: 'previous' | 'next';
    expected: ReturnType<typeof stepHistory>;
  }[] = [
    {
      name: '履歴が空なら、↑ では動かない',
      entries: [],
      cursor: INITIAL_HISTORY_CURSOR,
      currentInput: 'abc',
      direction: 'previous',
      expected: null,
    },
    {
      name: '履歴が空なら、↓ でも動かない',
      entries: [],
      cursor: INITIAL_HISTORY_CURSOR,
      currentInput: 'abc',
      direction: 'next',
      expected: null,
    },
    {
      name: '編集中の ↑ は、入力を退避して最も新しい履歴へ移る',
      entries: ENTRIES,
      cursor: INITIAL_HISTORY_CURSOR,
      currentInput: 'ec',
      direction: 'previous',
      expected: { cursor: { index: 2, draft: 'ec' }, input: 'cat about.md' },
    },
    {
      name: '呼び出し中の ↑ は、1 つ古い履歴へ移り、退避した入力を保つ',
      entries: ENTRIES,
      cursor: { index: 2, draft: 'ec' },
      currentInput: 'cat about.md (書き換え)',
      direction: 'previous',
      expected: { cursor: { index: 1, draft: 'ec' }, input: 'ls -a' },
    },
    {
      name: '最も古い履歴での ↑ では動かない',
      entries: ENTRIES,
      cursor: { index: 0, draft: 'ec' },
      currentInput: 'help',
      direction: 'previous',
      expected: null,
    },
    {
      name: '編集中の ↓ では動かない',
      entries: ENTRIES,
      cursor: INITIAL_HISTORY_CURSOR,
      currentInput: 'ec',
      direction: 'next',
      expected: null,
    },
    {
      name: '呼び出し中の ↓ は、1 つ新しい履歴へ移る',
      entries: ENTRIES,
      cursor: { index: 0, draft: 'ec' },
      currentInput: 'help',
      direction: 'next',
      expected: { cursor: { index: 1, draft: 'ec' }, input: 'ls -a' },
    },
    {
      name: '最も新しい履歴での ↓ は、編集中へ戻り、退避した入力を戻す',
      entries: ENTRIES,
      cursor: { index: 2, draft: 'ec' },
      currentInput: 'cat about.md',
      direction: 'next',
      expected: { cursor: { index: -1, draft: 'ec' }, input: 'ec' },
    },
    {
      name: '履歴が 1 件で、それを呼び出し中の ↓ は、編集中へ戻る',
      entries: ['only'],
      cursor: { index: 0, draft: '' },
      currentInput: 'only',
      direction: 'next',
      expected: { cursor: { index: -1, draft: '' }, input: '' },
    },
  ];

  for (const tc of cases) {
    it(`${tc.name}。`, () => {
      assert.deepEqual(
        stepHistory(tc.entries, tc.cursor, tc.currentInput, tc.direction),
        tc.expected,
      );
    });
  }

  it('↑ と ↓ を往復すると、日本語を含む編集中の入力が元に戻る。', () => {
    let cursor = INITIAL_HISTORY_CURSOR;
    let input = 'echo 日本語 🍣';
    const press = (direction: 'previous' | 'next'): void => {
      const step = stepHistory(ENTRIES, cursor, input, direction);
      if (step) {
        cursor = step.cursor;
        input = step.input;
      }
    };
    const visited: string[] = [];
    for (const direction of [
      'previous',
      'previous',
      'previous',
      'previous',
    ] as const) {
      press(direction);
      visited.push(input);
    }
    assert.deepEqual(visited, ['cat about.md', 'ls -a', 'help', 'help']);
    for (const direction of ['next', 'next', 'next', 'next'] as const) {
      press(direction);
    }
    assert.equal(input, 'echo 日本語 🍣');
    assert.deepEqual(cursor, { index: -1, draft: 'echo 日本語 🍣' });
  });

  it('入力の配列と状態を書き換えない。', () => {
    const entries = [...ENTRIES];
    const cursor = { index: 1, draft: 'x' };
    stepHistory(entries, cursor, 'y', 'previous');
    stepHistory(entries, cursor, 'y', 'next');
    assert.deepEqual(entries, [...ENTRIES]);
    assert.deepEqual(cursor, { index: 1, draft: 'x' });
  });
});

describe('appendHistory', () => {
  it('前後の空白を除いて末尾に足す。', () => {
    assert.deepEqual(appendHistory(['help'], '  ls -a  '), ['help', 'ls -a']);
  });

  it('直前と同じコマンドも重ねて足す。', () => {
    assert.deepEqual(appendHistory(['help'], 'help'), ['help', 'help']);
  });

  it('空の入力と空白だけの入力は足さず、同じ配列を返す。', () => {
    const entries = ['help'];
    for (const command of ['', '   ', '\t']) {
      assert.equal(appendHistory(entries, command), entries);
    }
  });

  it('元の配列を書き換えない。', () => {
    const entries = ['help'];
    appendHistory(entries, 'ls');
    assert.deepEqual(entries, ['help']);
  });
});
