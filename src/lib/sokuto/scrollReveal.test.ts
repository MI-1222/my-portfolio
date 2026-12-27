/**
 * 判定の完了後に結果へ画面を移す条件 (`scrollReveal.ts`) のテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_VISIBLE_BELOW_HEADING, shouldRevealResults } from './scrollReveal';
import { STICKY_HEADER_HEIGHT } from '../stickyHeader';

const VIEWPORT = 664;

describe('shouldRevealResults', () => {
  test('見出しが画面の中ほどにあれば、移さない。', () => {
    assert.equal(shouldRevealResults(300, VIEWPORT), false);
  });

  test('見出しが固定ヘッダーの直下にあれば、移さない。', () => {
    assert.equal(shouldRevealResults(STICKY_HEADER_HEIGHT, VIEWPORT), false);
  });

  test('見出しが固定ヘッダーに 1px でも隠れていれば、移す。', () => {
    assert.equal(shouldRevealResults(STICKY_HEADER_HEIGHT - 1, VIEWPORT), true);
  });

  test('見出しが画面の上に出ていれば、移す。', () => {
    assert.equal(shouldRevealResults(-500, VIEWPORT), true);
  });

  test('見出しの下に必要な高さがちょうど見えていれば、移さない。', () => {
    assert.equal(
      shouldRevealResults(VIEWPORT - MIN_VISIBLE_BELOW_HEADING, VIEWPORT),
      false,
    );
  });

  test('見出しの下に見える高さが必要な高さに 1px 足りなければ、移す。', () => {
    assert.equal(
      shouldRevealResults(VIEWPORT - MIN_VISIBLE_BELOW_HEADING + 1, VIEWPORT),
      true,
    );
  });

  test('見出しが画面の下にあれば、移す。', () => {
    assert.equal(shouldRevealResults(VIEWPORT + 400, VIEWPORT), true);
  });

  test('画面が低くて、固定ヘッダーと必要な高さが収まらなければ、常に移す。', () => {
    const tiny = STICKY_HEADER_HEIGHT + MIN_VISIBLE_BELOW_HEADING - 1;
    assert.equal(shouldRevealResults(STICKY_HEADER_HEIGHT, tiny), true);
    assert.equal(shouldRevealResults(0, tiny), true);
  });
});
