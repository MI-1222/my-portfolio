/**
 * 動きを減らす設定のモジュール (`reducedMotion.ts`) のテスト。
 *
 * 偽物の `matchMedia` を渡し、問い合わせるメディアクエリと、設定に応じたスクロールの挙動を検査する。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  getScrollBehavior,
  prefersReducedMotion,
  REDUCED_MOTION_QUERY,
  type MatchMedia,
} from './reducedMotion';

/** 問い合わせたクエリを記録し、`reduce` のときだけ一致を返す偽物の `matchMedia`。 */
function createFakeMatchMedia(reduce: boolean): {
  matchMedia: MatchMedia;
  queries: string[];
} {
  const queries: string[] = [];
  const matchMedia: MatchMedia = (query) => {
    queries.push(query);
    return { matches: reduce && query === '(prefers-reduced-motion: reduce)' };
  };
  return { matchMedia, queries };
}

describe('REDUCED_MOTION_QUERY', () => {
  test('動きを減らす設定のメディアクエリである。', () => {
    assert.equal(REDUCED_MOTION_QUERY, '(prefers-reduced-motion: reduce)');
  });
});

describe('prefersReducedMotion', () => {
  test('設定が reduce のとき true を返す。', () => {
    const { matchMedia, queries } = createFakeMatchMedia(true);
    assert.equal(prefersReducedMotion(matchMedia), true);
    assert.deepEqual(queries, ['(prefers-reduced-motion: reduce)']);
  });

  test('設定が reduce でないとき false を返す。', () => {
    const { matchMedia, queries } = createFakeMatchMedia(false);
    assert.equal(prefersReducedMotion(matchMedia), false);
    assert.deepEqual(queries, ['(prefers-reduced-motion: reduce)']);
  });

  test('呼び出すたびに問い合わせ直し、途中の設定の変更に従う。', () => {
    let reduce = false;
    const queries: string[] = [];
    const matchMedia: MatchMedia = (query) => {
      queries.push(query);
      return {
        matches: reduce && query === '(prefers-reduced-motion: reduce)',
      };
    };
    assert.equal(prefersReducedMotion(matchMedia), false);
    reduce = true;
    assert.equal(prefersReducedMotion(matchMedia), true);
    assert.deepEqual(queries, [
      '(prefers-reduced-motion: reduce)',
      '(prefers-reduced-motion: reduce)',
    ]);
  });

  test('引数を省略すると window.matchMedia に問い合わせる。', () => {
    const globals = globalThis as { window?: unknown };
    const previousWindow = globals.window;
    const { matchMedia, queries } = createFakeMatchMedia(true);
    globals.window = { matchMedia };
    try {
      assert.equal(prefersReducedMotion(), true);
      assert.equal(getScrollBehavior(), 'auto');
      assert.deepEqual(queries, [
        '(prefers-reduced-motion: reduce)',
        '(prefers-reduced-motion: reduce)',
      ]);
    } finally {
      if (previousWindow === undefined) {
        delete globals.window;
      } else {
        globals.window = previousWindow;
      }
    }
  });
});

describe('getScrollBehavior', () => {
  test('設定が reduce のとき auto を返す (スムーズにしない)。', () => {
    const { matchMedia } = createFakeMatchMedia(true);
    assert.equal(getScrollBehavior(matchMedia), 'auto');
  });

  test('設定が reduce でないとき smooth を返す。', () => {
    const { matchMedia } = createFakeMatchMedia(false);
    assert.equal(getScrollBehavior(matchMedia), 'smooth');
  });
});
