/**
 * Playground の一覧の関数 (`playgrounds.ts`) のテスト。
 *
 * 一覧とページの対応や、パスに付くヘッダーは `dataIntegrity.test.ts` が検査する。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  playgroundPath,
  playgrounds,
  requirePlaygroundById,
  type PlaygroundItem,
} from './playgrounds';

/** 一覧を差し替えるテストのための Playground。 */
const sample: PlaygroundItem = {
  id: 'sample',
  projectId: 'sample-project',
  title: 'Sample',
  summary: '要約',
  releaseLabel: 'stable',
  tags: ['Tag'],
  accent: 'green',
};

describe('playgroundPath', () => {
  test('id から /playground/<id>/ のパスを作る。', () => {
    assert.equal(
      playgroundPath('fidelogic-vault'),
      '/playground/fidelogic-vault/',
    );
    assert.equal(playgroundPath('sample'), '/playground/sample/');
  });
});

describe('requirePlaygroundById', () => {
  test('一致する Playground を返す。', () => {
    assert.equal(requirePlaygroundById('sample', [sample]), sample);
    assert.equal(
      requirePlaygroundById('fidelogic-vault').id,
      'fidelogic-vault',
    );
    assert.equal(
      requirePlaygroundById('fidelogic-vault'),
      playgrounds.find((item) => item.id === 'fidelogic-vault'),
    );
  });

  test('一致する Playground が無ければ、id を含む例外を投げる。', () => {
    assert.throws(
      () => requirePlaygroundById('missing', [sample]),
      /Playground 'missing' が/,
    );
    assert.throws(() => requirePlaygroundById('Sample', [sample]));
  });
});
