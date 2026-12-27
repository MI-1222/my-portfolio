/**
 * 開閉のイベントを発行するモジュール (`overlayEvents.ts`) のテスト。
 *
 * 偽物の `window` の上で、発行するイベントの名前と `detail` を検査する。
 * 名前は、実ブラウザのテストが文字列で直接発行する値と一致している必要がある。
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  dispatchCloseCommandPalette,
  dispatchCloseTerminal,
  dispatchOpenCommandPalette,
  dispatchOpenTerminal,
} from './overlayEvents';

describe('開閉のイベントの発行', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const target = new EventTarget();
  const received: Array<{ type: string; detail: unknown }> = [];

  before(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: target,
    });
    for (const type of [
      'open-terminal',
      'close-terminal',
      'open-cmdk',
      'close-cmdk',
    ]) {
      target.addEventListener(type, (event) => {
        received.push({ type, detail: (event as CustomEvent).detail });
      });
    }
  });

  after(() => {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  });

  it('コマンドを省いて開く場合は、command が undefined。', () => {
    received.length = 0;
    dispatchOpenTerminal();

    assert.deepEqual(received, [
      { type: 'open-terminal', detail: { command: undefined } },
    ]);
  });

  it('各関数が、対応する名前のイベントを 1 回ずつ発行する。', () => {
    received.length = 0;
    dispatchOpenTerminal('whoami');
    dispatchCloseTerminal();
    dispatchOpenCommandPalette();
    dispatchCloseCommandPalette();

    assert.deepEqual(received, [
      { type: 'open-terminal', detail: { command: 'whoami' } },
      { type: 'close-terminal', detail: null },
      { type: 'open-cmdk', detail: null },
      { type: 'close-cmdk', detail: null },
    ]);
  });
});
