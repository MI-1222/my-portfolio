/**
 * コマンドパレットの検索 (`commandFilter.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CommandCategory, CommandItem } from './commandItems';
import { filterItems, matchItem } from './commandFilter';

/**
 * テスト用の項目を作る。指定しない欄は空にする。
 *
 * @param id 項目の ID。
 * @param fields 上書きする欄。
 * @returns コマンドの項目。
 */
function makeItem(
  id: string,
  fields: Partial<Omit<CommandItem, 'id'>> = {},
): CommandItem {
  return {
    id,
    title: id,
    category: 'projects' satisfies CommandCategory,
    categoryLabel: 'Projects',
    action: () => undefined,
    ...fields,
  };
}

/**
 * 項目の並びを ID の並びにする。
 *
 * @param items 項目の並び。
 * @returns ID の並び。
 */
function ids(items: readonly CommandItem[]): string[] {
  return items.map((item) => item.id);
}

describe('matchItem', () => {
  const item = makeItem('sample', {
    title: 'Sokuto Engine',
    subtitle: 'Rust Wasm',
    tags: ['TypeScript'],
    keywords: ['bench'],
  });

  it('題名、副題、タグ、キーワードのどれかが語を含めば一致する。', () => {
    for (const query of ['engine', 'wasm', 'typescript', 'bench']) {
      assert.equal(matchItem(item, query), true, query);
    }
  });

  it('どの欄も語を含まなければ一致しない。', () => {
    assert.equal(matchItem(item, 'lean'), false);
  });

  it('欄の側を小文字にして比べ、語は小文字済みとして扱う。', () => {
    assert.equal(matchItem(item, 'sokuto'), true);
    assert.equal(matchItem(item, 'Sokuto'), false);
  });

  it('副題、タグ、キーワードが無い項目でも例外を投げない。', () => {
    assert.equal(matchItem(makeItem('bare'), 'nothing'), false);
  });
});

describe('filterItems', () => {
  const home = makeItem('home', {
    title: 'Home',
    category: 'navigation',
    keywords: ['top'],
  });
  const history = makeItem('history-page', {
    title: 'History',
    category: 'navigation',
  });
  const toggleTheme = makeItem('toggle-theme', {
    title: 'Toggle Theme',
    category: 'actions',
    keywords: ['dark'],
  });
  const openTerminal = makeItem('open-terminal', {
    title: 'Open Terminal',
    category: 'actions',
  });
  const sokuto = makeItem('sokuto', {
    title: 'sokuto',
    subtitle: 'Terminal speed test',
    tags: ['Rust', 'Wasm'],
  });
  const lean = makeItem('lean', {
    title: 'lean4-skills',
    tags: ['Lean'],
    keywords: ['theorem'],
  });
  const items = [home, history, toggleTheme, openTerminal, sokuto, lean];

  describe('空の検索語', () => {
    it('空文字と空白だけの語では、すべての項目を元の順で返す。', () => {
      for (const query of ['', '   ', '\t']) {
        assert.deepEqual(ids(filterItems(items, query)), ids(items), query);
      }
    });
  });

  describe('先頭の記号による絞り込み', () => {
    it('> だけなら操作の項目すべてを返す。', () => {
      assert.deepEqual(ids(filterItems(items, '>')), [
        'toggle-theme',
        'open-terminal',
      ]);
    });

    it('> の後の語で、操作の項目だけを絞り込む。', () => {
      assert.deepEqual(ids(filterItems(items, '> terminal')), [
        'open-terminal',
      ]);
      assert.deepEqual(ids(filterItems(items, '>DARK')), ['toggle-theme']);
    });

    it('/ だけなら移動の項目すべてを返し、語があれば移動の項目だけを絞り込む。', () => {
      assert.deepEqual(ids(filterItems(items, '/')), ['home', 'history-page']);
      assert.deepEqual(ids(filterItems(items, '/ top')), ['home']);
      assert.deepEqual(ids(filterItems(items, '/terminal')), []);
    });

    it('# だけならタグを持つ項目すべてを返す。', () => {
      const emptyTags = makeItem('empty-tags', { tags: [] });
      assert.deepEqual(ids(filterItems([...items, emptyTags], '#')), [
        'sokuto',
        'lean',
      ]);
    });

    it('# の後の語は、タグだけと比べる。', () => {
      assert.deepEqual(ids(filterItems(items, '#rust')), ['sokuto']);
      assert.deepEqual(ids(filterItems(items, '# LEAN')), ['lean']);
      assert.deepEqual(ids(filterItems(items, '#theorem')), []);
    });

    it('記号で絞ったときは、点数で並べ替えず元の順を返す。', () => {
      // 点数で並べると、題名が完全に一致する後ろの項目が先頭に来る。
      const partial = makeItem('partial', {
        title: 'Run deploy',
        category: 'actions',
      });
      const exact = makeItem('exact', { title: 'deploy', category: 'actions' });
      assert.deepEqual(ids(filterItems([partial, exact], '>deploy')), [
        'partial',
        'exact',
      ]);
      const partialPage = makeItem('partial-page', {
        title: 'Old notes',
        category: 'navigation',
      });
      const exactPage = makeItem('exact-page', {
        title: 'notes',
        category: 'navigation',
      });
      assert.deepEqual(ids(filterItems([partialPage, exactPage], '/notes')), [
        'partial-page',
        'exact-page',
      ]);
      const lowTag = makeItem('low-tag', { title: 'x', tags: ['rust-ext'] });
      const exactTag = makeItem('exact-tag', { title: 'rust', tags: ['rust'] });
      assert.deepEqual(ids(filterItems([lowTag, exactTag], '#rust')), [
        'low-tag',
        'exact-tag',
      ]);
    });

    it('記号の前後の空白を除いてから判定する。', () => {
      assert.deepEqual(ids(filterItems(items, '  >  ')), [
        'toggle-theme',
        'open-terminal',
      ]);
    });

    it('記号が先頭でなければ、通常の検索として扱う。', () => {
      const arrow = makeItem('arrow', { title: 'a>b', category: 'navigation' });
      assert.deepEqual(ids(filterItems([...items, arrow], 'a>b')), ['arrow']);
    });
  });

  describe('点数による並べ替え', () => {
    it('題名の完全一致、前方一致、部分一致の順に高い点を付ける。', () => {
      const exact = makeItem('exact', { title: 'term' });
      const prefix = makeItem('prefix', { title: 'terminal' });
      const partial = makeItem('partial', { title: 'Open term' });
      assert.deepEqual(ids(filterItems([partial, prefix, exact], 'term')), [
        'exact',
        'prefix',
        'partial',
      ]);
    });

    it('題名の点は、完全一致、前方一致、部分一致のうち 1 つだけを加える。', () => {
      // 重ねて加えると、完全一致 (100 + 60 + 30) がタグ付きの前方一致 (60 + 30 + 25 + 20 + 10) を上回る。
      const exact = makeItem('exact', { title: 'term' });
      const prefixWithAll = makeItem('prefix-with-all', {
        title: 'terms',
        subtitle: 'term',
        tags: ['term'],
        keywords: ['term'],
      });
      assert.deepEqual(ids(filterItems([exact, prefixWithAll], 'term')), [
        'prefix-with-all',
        'exact',
      ]);
    });

    it('タグ、キーワード、副題の順に高い点を付ける。', () => {
      const bySubtitle = makeItem('by-subtitle', { subtitle: 'graph' });
      const byKeyword = makeItem('by-keyword', { keywords: ['graph'] });
      const byTag = makeItem('by-tag', { tags: ['graph'] });
      assert.deepEqual(
        ids(filterItems([bySubtitle, byKeyword, byTag], 'graph')),
        ['by-tag', 'by-keyword', 'by-subtitle'],
      );
    });

    it('一致した欄の点を足し合わせる。', () => {
      // 題名の部分一致 (30) より、タグ・キーワード・副題の合計 (55) が上になる。
      const titleOnly = makeItem('title-only', { title: 'my graph' });
      const others = makeItem('others', {
        title: 'other',
        subtitle: 'graph',
        tags: ['graph'],
        keywords: ['graph'],
      });
      assert.deepEqual(ids(filterItems([titleOnly, others], 'graph')), [
        'others',
        'title-only',
      ]);
      // 題名の前方一致 (60) は、タグ (25) とキーワード (20) の合計 (45) より上になる。
      const prefix = makeItem('prefix', { title: 'graph view' });
      const tagAndKeyword = makeItem('tag-keyword', {
        tags: ['graph'],
        keywords: ['graph'],
      });
      assert.deepEqual(ids(filterItems([tagAndKeyword, prefix], 'graph')), [
        'prefix',
        'tag-keyword',
      ]);
    });

    it('同じ点の項目は、元の順を保つ。', () => {
      const first = makeItem('first', { tags: ['same'] });
      const second = makeItem('second', { tags: ['same'] });
      const third = makeItem('third', { tags: ['same'] });
      assert.deepEqual(ids(filterItems([first, second, third], 'same')), [
        'first',
        'second',
        'third',
      ]);
    });

    it('どの欄にも一致しない項目は除く。', () => {
      assert.deepEqual(ids(filterItems(items, 'terminal')), [
        'open-terminal',
        'sokuto',
      ]);
      assert.deepEqual(ids(filterItems(items, 'nothing')), []);
    });

    it('大文字と小文字を区別しない。', () => {
      assert.deepEqual(ids(filterItems(items, 'SOKUTO')), ['sokuto']);
      assert.deepEqual(ids(filterItems(items, 'Theorem')), ['lean']);
    });
  });

  it('渡した配列を書き換えない。', () => {
    const copy = [...items];
    // 'terminal' は、点数の順 (open-terminal, sokuto) と元の順が異なる 2 件を返す。
    assert.deepEqual(ids(filterItems(items, 'terminal')), [
      'open-terminal',
      'sokuto',
    ]);
    filterItems(items, '>');
    filterItems(items, '#');
    assert.deepEqual(ids(items), ids(copy));
  });
});
