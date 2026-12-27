/**
 * hex 表示の説明の欄へ画面を移す条件 (`hexReveal.ts`) のテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { needsRevealExplanation } from './hexReveal';
import { STICKY_HEADER_HEIGHT } from '../../../lib/stickyHeader';

const VIEWPORT = 342;

describe('needsRevealExplanation', () => {
  test('全体が画面の中にあれば、移さない。', () => {
    assert.equal(needsRevealExplanation(200, 300, VIEWPORT), false);
  });

  test('下端がちょうど画面の下端なら、移さない。', () => {
    assert.equal(needsRevealExplanation(250, VIEWPORT, VIEWPORT), false);
  });

  test('下端が画面の下端を 1px 越えていれば、移す。', () => {
    assert.equal(needsRevealExplanation(250, VIEWPORT + 1, VIEWPORT), true);
  });

  test('全体が画面の下にあれば、移す。', () => {
    assert.equal(needsRevealExplanation(500, 600, VIEWPORT), true);
  });

  test('上端が固定ヘッダーの直下なら、移さない。', () => {
    assert.equal(
      needsRevealExplanation(STICKY_HEADER_HEIGHT, 200, VIEWPORT),
      false,
    );
  });

  test('上端が固定ヘッダーに 1px でも隠れていれば、移す。', () => {
    assert.equal(
      needsRevealExplanation(STICKY_HEADER_HEIGHT - 1, 200, VIEWPORT),
      true,
    );
  });

  test('上端が状態の帯の直下なら、移さない。', () => {
    assert.equal(needsRevealExplanation(115, 250, VIEWPORT, 115), false);
  });

  test('上端が状態の帯に 1px でも隠れていれば、移す。', () => {
    assert.equal(needsRevealExplanation(114, 250, VIEWPORT, 115), true);
  });
});
