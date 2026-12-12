/**
 * Wasm を実行するパスの判定 (`wasmPaths.ts`) のテスト。
 *
 * Worker の応答のヘッダーの検査は `worker/index.test.ts` にある。
 * ここでは、ページ遷移で文書を読み込み直すかの判定を、遷移元と遷移先の組で検査する。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { isTurnstilePath, isWasmPath, requiresDocumentLoad } from './wasmPaths';

/** サイトのオリジン。判定はパスだけを見るため、値は何でもよい。 */
const ORIGIN = 'https://example.test';

/** パスから URL を作る。 */
const at = (path: string): URL => new URL(path, ORIGIN);

describe('isWasmPath', () => {
  for (const path of [
    '/playground',
    '/playground/',
    '/playground/fidelogic-vault/',
    '/demos',
    '/demos/fidelogic-vault/0.2.0-beta.1/worker.js',
  ]) {
    test(`${path} は対象である。`, () => {
      assert.equal(isWasmPath(path), true);
    });
  }

  for (const path of [
    '/',
    '/history',
    '/projects/fidelogic-vault/',
    '/playground-foo',
    '/playgrounds/',
    '/demos-old/worker.js',
    '/projects/playground/',
    '/Playground/',
  ]) {
    test(`${JSON.stringify(path)} は対象でない。`, () => {
      assert.equal(isWasmPath(path), false);
    });
  }
});

describe('isTurnstilePath', () => {
  for (const path of [
    '/playground/sokuto',
    '/playground/sokuto/',
    '/playground/sokuto/extra',
  ]) {
    test(`${path} は対象である。`, () => {
      assert.equal(isTurnstilePath(path), true);
    });
  }

  for (const path of [
    '/',
    '/playground',
    '/playground/',
    '/playground/fidelogic-vault/',
    '/playground/sokuto-foo',
    '/playground/Sokuto/',
    '/projects/playground/sokuto/',
    '/api/sokuto/status',
  ]) {
    test(`${JSON.stringify(path)} は対象でない。`, () => {
      assert.equal(isTurnstilePath(path), false);
    });
  }
});

describe('requiresDocumentLoad', () => {
  /** 遷移元、遷移先、期待する判定。 */
  const cases: readonly (readonly [string, string, boolean])[] = [
    // 境界をまたぐ遷移は、読み込み直す。
    ['/', '/playground/fidelogic-vault/', true],
    ['/projects/fidelogic-vault/', '/playground/fidelogic-vault/', true],
    ['/playground/fidelogic-vault/', '/', true],
    ['/playground/fidelogic-vault/', '/history', true],
    ['/playground/fidelogic-vault/', '/projects/fidelogic-vault/#demo', true],
    ['/playground/', '/playground-foo', true],
    // 境界の同じ側の遷移は、クライアントルーターに任せる。
    ['/', '/history', false],
    ['/history', '/projects/fidelogic-vault/', false],
    ['/playground/', '/playground/fidelogic-vault/', false],
    ['/playground/fidelogic-vault/', '/playground/', false],
    ['/playground/fidelogic-vault/', '/demos/', false],
    ['/playground-foo', '/', false],
    // sokuto のページだけに Turnstile 用の CSP が付くため、Playground の中でも境界になる。
    ['/playground/', '/playground/sokuto/', true],
    ['/playground/sokuto/', '/playground/', true],
    ['/playground/fidelogic-vault/', '/playground/sokuto/', true],
    ['/playground/sokuto/', '/playground/fidelogic-vault/', true],
    ['/', '/playground/sokuto/', true],
    ['/playground/sokuto/', '/history', true],
    ['/playground/sokuto/', '/playground/sokuto/#results', false],
    // クエリと断片は判定に使わない。
    ['/?next=/playground/', '/history', false],
    ['/playground/?from=top', '/playground/#top', false],
  ];

  for (const [from, to, expected] of cases) {
    test(`${from} から ${to} への遷移は、${expected ? '読み込み直す' : '読み込み直さない'}。`, () => {
      assert.equal(requiresDocumentLoad(at(from), at(to)), expected);
    });
  }
});
