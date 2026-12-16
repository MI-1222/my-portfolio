/**
 * 横にスクロールする帯の、続きがある端の判定 (`scrollEdges.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveScrollEdges } from './scrollEdges';

describe('resolveScrollEdges', () => {
  it('内容が枠に収まるときは、どちらの端にも続きが無い。', () => {
    assert.deepEqual(resolveScrollEdges(0, 400, 400), {
      hasStart: false,
      hasEnd: false,
    });
    assert.deepEqual(resolveScrollEdges(0, 400, 300), {
      hasStart: false,
      hasEnd: false,
    });
  });

  it('先頭にいて内容が枠より広いときは、右に続きがある。', () => {
    assert.deepEqual(resolveScrollEdges(0, 364, 627), {
      hasStart: false,
      hasEnd: true,
    });
  });

  it('途中にいるときは、両側に続きがある。', () => {
    assert.deepEqual(resolveScrollEdges(100, 364, 627), {
      hasStart: true,
      hasEnd: true,
    });
  });

  it('末尾にいるときは、左だけに続きがある。', () => {
    assert.deepEqual(resolveScrollEdges(263, 364, 627), {
      hasStart: true,
      hasEnd: false,
    });
  });

  it('小数の丸めによる 1px 未満の差は、続きと見なさない。', () => {
    // 末尾までスクロールしても、`scrollLeft` が小数で 0.5px 足りない場合。
    assert.deepEqual(resolveScrollEdges(262.5, 364, 627), {
      hasStart: true,
      hasEnd: false,
    });
    // 先頭の 0.5px のずれ。
    assert.deepEqual(resolveScrollEdges(0.5, 364, 627), {
      hasStart: false,
      hasEnd: true,
    });
  });

  it('許容と同じ 1px の差は、続きと見なさない。', () => {
    assert.deepEqual(resolveScrollEdges(1, 364, 627), {
      hasStart: false,
      hasEnd: true,
    });
    // 末尾まで 1px 足りない (scrollLeft + clientWidth が scrollWidth - 1)。
    assert.deepEqual(resolveScrollEdges(262, 364, 627), {
      hasStart: true,
      hasEnd: false,
    });
  });

  it('許容を超える 1px より大きい差は、続きと見なす。', () => {
    assert.deepEqual(resolveScrollEdges(2, 364, 627), {
      hasStart: true,
      hasEnd: true,
    });
    assert.deepEqual(resolveScrollEdges(261, 364, 627), {
      hasStart: true,
      hasEnd: true,
    });
  });
});
