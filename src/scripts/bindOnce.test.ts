/**
 * 二重登録の防止 (`bindOnce.ts`) のテスト。
 */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { bindOnce } from './bindOnce';

/** テストで使う、`dataset` だけを持つ要素。 */
function createElement(): { dataset: Record<string, string> } {
  return { dataset: {} };
}

/**
 * `querySelectorAll` が指定の要素を返す `document` を置く。
 *
 * @param elements 返す要素。呼び出し側が後から足せる。
 * @returns 渡されたセレクタの記録。
 */
function stubDocument(elements: readonly unknown[]): string[] {
  const selectors: string[] = [];
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelectorAll: (selector: string) => {
        selectors.push(selector);
        return elements;
      },
    },
  });
  return selectors;
}

describe('bindOnce', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });

  test('何度呼んでも、同じ要素の登録は 1 回だけ。', () => {
    const first = createElement();
    const elements = [first];
    const selectors = stubDocument(elements);
    const bound: unknown[] = [];
    const bind = (): void => {
      bindOnce('.target', (element) => bound.push(element));
    };

    bind();
    const second = createElement();
    elements.push(second);
    bind();

    assert.equal(bound.length, 2);
    assert.equal(bound[0], first);
    assert.equal(bound[1], second);
    assert.deepEqual(selectors, ['.target', '.target']);
    assert.equal(first.dataset.initialized, 'true');
  });

  test('登録の途中で例外が出た要素は、登録し直さない。', () => {
    // 途中まで登録した要素をもう一度処理すると、先に足したリスナーが重なる。
    stubDocument([createElement()]);
    let calls = 0;
    const bind = (): void => {
      bindOnce('.target', () => {
        calls += 1;
        throw new Error('setup failed');
      });
    };

    assert.throws(bind, /setup failed/);
    bind();

    assert.equal(calls, 1);
  });
});
