/**
 * サイトの値と、それを使う関数 (`site.ts`) のテスト。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toPageTitle } from './site';

describe('toPageTitle', () => {
  test('ページ名の後ろに、区切りとサイト名を添える。', () => {
    assert.equal(toPageTitle('Playground'), 'Playground | MI-1222');
  });
});
