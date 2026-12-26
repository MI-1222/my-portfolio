/**
 * Archify の図の HTML から `viewBox` の寸法を読む処理 (`diagramViewBox.ts`) のテスト。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDiagramViewBox } from './diagramViewBox';

describe('図の viewBox の読み取り', () => {
  it('図の枠の中の最初の SVG の寸法を返す。', () => {
    const html = [
      '<svg viewBox="0 0 24 24"></svg>',
      '<div class="diagram-container">',
      '  <svg\n    id="diagram"\n    viewBox="0 0 1184 836"\n  ></svg>',
      '  <svg viewBox="0 0 10 10"></svg>',
      '</div>',
    ].join('\n');

    assert.deepEqual(parseDiagramViewBox(html), { width: 1184, height: 836 });
  });

  it('図の枠が無い場合は例外になる。', () => {
    assert.throws(
      () => parseDiagramViewBox('<svg viewBox="0 0 24 24"></svg>'),
      /viewBox/u,
    );
  });

  it('寸法が 0 の場合は例外になる。', () => {
    assert.throws(
      () =>
        parseDiagramViewBox(
          '<div class="diagram-container"><svg viewBox="0 0 0 10"></svg></div>',
        ),
      /viewBox/u,
    );
  });

  it('図の SVG の viewBox が原点から始まらない場合は、後ろの SVG を読まずに例外になる。', () => {
    assert.throws(
      () =>
        parseDiagramViewBox(
          '<div class="diagram-container"><svg viewBox="-8 0 100 50"></svg></div><svg viewBox="0 0 24 24"></svg>',
        ),
      /viewBox/u,
    );
  });
});
