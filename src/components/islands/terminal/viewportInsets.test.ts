/**
 * 画面キーボードで隠れる領域の余白の判定 (`viewportInsets.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewportInsets } from './viewportInsets';

const NONE = { top: 0, bottom: 0 };

describe('resolveViewportInsets', () => {
  it('キーボードが無いとき (見える範囲と画面が同じ) は、余白が無い。', () => {
    assert.deepEqual(resolveViewportInsets(844, 844, 0, 1), NONE);
  });

  it('キーボードが下から出ているときは、その高さを下の余白にする。', () => {
    assert.deepEqual(resolveViewportInsets(844, 500, 0, 1), {
      top: 0,
      bottom: 344,
    });
  });

  it('画面が上へずれているとき (iOS) は、上の余白に加え、下の余白からずれを引く。', () => {
    // 画面 844、見える範囲 500、上へ 120 ずれている: 下の余白は 844 - 500 - 120。
    assert.deepEqual(resolveViewportInsets(844, 500, 120, 1), {
      top: 120,
      bottom: 224,
    });
  });

  it('小数の丸めによる 1px 以下の差は、余白と見なさない。', () => {
    assert.deepEqual(resolveViewportInsets(844, 843.4, 0.4, 1), NONE);
    assert.deepEqual(resolveViewportInsets(844, 843, 0, 1), NONE);
  });

  it('1px を超える差は余白にし、小数は四捨五入する。', () => {
    assert.deepEqual(resolveViewportInsets(844, 841.6, 0, 1), {
      top: 0,
      bottom: 2,
    });
  });

  it('見える範囲が画面より大きいときは、負の余白にせず 0 にする。', () => {
    assert.deepEqual(resolveViewportInsets(800, 844, 0, 1), NONE);
    assert.deepEqual(resolveViewportInsets(800, 800, -20, 1), NONE);
  });

  it('ピンチで拡大しているときは、キーボードと区別できないため、余白にしない。', () => {
    assert.deepEqual(resolveViewportInsets(844, 400, 0, 2), NONE);
    assert.deepEqual(resolveViewportInsets(844, 400, 0, 1.05), NONE);
  });

  it('拡大率の誤差 (1.0001 など) は、拡大と見なさない。', () => {
    assert.deepEqual(resolveViewportInsets(844, 500, 0, 1.0001), {
      top: 0,
      bottom: 344,
    });
  });

  it('数値が不正 (NaN、無限大) なときは、余白にしない。', () => {
    assert.deepEqual(resolveViewportInsets(Number.NaN, 500, 0, 1), NONE);
    assert.deepEqual(resolveViewportInsets(844, Number.NaN, 0, 1), NONE);
    assert.deepEqual(resolveViewportInsets(844, 500, Number.NaN, 1), NONE);
    assert.deepEqual(resolveViewportInsets(844, 500, 0, Number.NaN), NONE);
    assert.deepEqual(resolveViewportInsets(Infinity, 500, 0, 1), NONE);
  });
});
