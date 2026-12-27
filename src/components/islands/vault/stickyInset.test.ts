import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { STICKY_HEADER_HEIGHT } from '../../../lib/stickyHeader';
import { stickyTopInset, type BandElement } from './stickyInset';

/** 帯を 1 つ持つ範囲の代わり。 */
function rootWith(band: BandElement | null): {
  querySelector(selector: string): BandElement | null;
} {
  return { querySelector: () => band };
}

describe('stickyTopInset', () => {
  test('帯が無ければ、ヘッダーの高さだけを返す。', () => {
    assert.equal(
      stickyTopInset(
        rootWith(null),
        () => 'static',
        () => STICKY_HEADER_HEIGHT,
      ),
      STICKY_HEADER_HEIGHT,
    );
  });

  test('帯が表示されていなければ、ヘッダーの高さだけを返す。', () => {
    const hidden = { offsetParent: null, offsetHeight: 50 };
    assert.equal(
      stickyTopInset(
        rootWith(hidden),
        () => 'sticky',
        () => STICKY_HEADER_HEIGHT,
      ),
      STICKY_HEADER_HEIGHT,
    );
  });

  test('帯が貼り付かない設定なら、ヘッダーの高さだけを返す。', () => {
    const band = { offsetParent: {}, offsetHeight: 50 };
    assert.equal(
      stickyTopInset(
        rootWith(band),
        () => 'static',
        () => STICKY_HEADER_HEIGHT,
      ),
      STICKY_HEADER_HEIGHT,
    );
  });

  test('帯が貼り付いていれば、ヘッダーと帯の高さの和を返す。', () => {
    const band = { offsetParent: {}, offsetHeight: 50 };
    assert.equal(
      stickyTopInset(
        rootWith(band),
        () => 'sticky',
        () => STICKY_HEADER_HEIGHT,
      ),
      STICKY_HEADER_HEIGHT + 50,
    );
  });

  test('ヘッダーの高さが変わっていれば、測った高さを使う。', () => {
    const band = { offsetParent: {}, offsetHeight: 50 };
    assert.equal(
      stickyTopInset(
        rootWith(band),
        () => 'sticky',
        () => 90,
      ),
      140,
    );
    assert.equal(
      stickyTopInset(
        rootWith(null),
        () => 'sticky',
        () => 90,
      ),
      90,
    );
  });
});
