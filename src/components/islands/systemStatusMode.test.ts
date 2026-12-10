/**
 * システムステータスのバッジの表示モード (`systemStatusMode.ts`) のテスト。
 *
 * クリックによるモードの循環と、モードごとのバッジの文字を検査する。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  getNextStatusMode,
  getStatusText,
  INITIAL_STATUS_MODE,
  STATUS_MODES,
  type StatusMode,
} from './systemStatusMode';

describe('STATUS_MODES', () => {
  test('nominal、active、latency の 3 つをこの順に持つ。', () => {
    assert.deepEqual(STATUS_MODES, ['nominal', 'active', 'latency']);
  });

  test('最初のモードは nominal。', () => {
    assert.equal(INITIAL_STATUS_MODE, 'nominal');
  });
});

describe('getNextStatusMode', () => {
  test('nominal → active → latency → nominal の順に進む。', () => {
    assert.equal(getNextStatusMode('nominal'), 'active');
    assert.equal(getNextStatusMode('active'), 'latency');
    assert.equal(getNextStatusMode('latency'), 'nominal');
  });

  for (const start of STATUS_MODES) {
    test(`${start} から 3 回進めると ${start} に戻り、途中で 3 つのモードをすべて通る。`, () => {
      const visited: StatusMode[] = [];
      let mode = start;
      for (let step = 0; step < STATUS_MODES.length; step += 1) {
        visited.push(mode);
        mode = getNextStatusMode(mode);
      }
      assert.equal(mode, start);
      assert.deepEqual([...visited].sort(), [...STATUS_MODES].sort());
    });
  }
});

describe('getStatusText', () => {
  test('ハイドレーション後は、モードごとの文字を返す。', () => {
    assert.equal(getStatusText('nominal', 12, true), 'SYS: NOMINAL');
    assert.equal(getStatusText('active', 12, true), 'SYS: ACTIVE');
    assert.equal(getStatusText('latency', 12, true), 'LATENCY: 12ms');
  });

  test('latency では、渡した応答時間をそのまま表示する (8ms と 16ms)。', () => {
    assert.equal(getStatusText('latency', 8, true), 'LATENCY: 8ms');
    assert.equal(getStatusText('latency', 16, true), 'LATENCY: 16ms');
  });

  test('ハイドレーション前は、モードによらず SYS: NOMINAL を返す。', () => {
    for (const mode of STATUS_MODES) {
      assert.equal(getStatusText(mode, 12, false), 'SYS: NOMINAL');
    }
  });
});
