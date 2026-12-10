/**
 * ターミナルの応答の前の間 (`responseDelay.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResponseDelay,
  computeResponseDelayForInput,
  REDUCED_MOTION_DELAY_RANGE,
  RESPONSE_DELAY_RANGE,
  waitForResponse,
} from './responseDelay';
import { CommandCancelledError } from './commandWait';
import { allCommands } from './commands/registry';
import { createTestContext } from './commands/terminalTestContext';

/** 乱数の両端と中ほど。 */
const RANDOM_SAMPLES = [0, 0.25, 0.5, 0.75, 0.999999];

describe('computeResponseDelay', () => {
  it('通常は、乱数に応じて範囲の中の時間を返し、両端にも届く。', () => {
    const delays = RANDOM_SAMPLES.map((value) =>
      computeResponseDelay({}, { reducedMotion: false, random: () => value }),
    );
    for (const delay of delays) {
      assert.ok(Number.isInteger(delay), String(delay));
      assert.ok(delay >= RESPONSE_DELAY_RANGE.min, String(delay));
      assert.ok(delay <= RESPONSE_DELAY_RANGE.max, String(delay));
    }
    assert.equal(delays[0], RESPONSE_DELAY_RANGE.min);
    assert.equal(delays.at(-1), RESPONSE_DELAY_RANGE.max);
    assert.deepEqual(
      [...delays].sort((a, b) => a - b),
      delays,
    );
  });

  it('範囲は、通常が 80〜400ms、動きを減らす設定が 40〜80ms である。', () => {
    const ends = (reducedMotion: boolean): number[] =>
      [0, 0.999999].map((value) =>
        computeResponseDelay({}, { reducedMotion, random: () => value }),
      );
    assert.deepEqual(ends(false), [80, 400]);
    assert.deepEqual(ends(true), [40, 80]);
  });

  it('乱数が 1 を返しても、最長を超えない。', () => {
    for (const reducedMotion of [false, true]) {
      const delay = computeResponseDelay(
        {},
        { reducedMotion, random: () => 1 },
      );
      assert.equal(delay, reducedMotion ? 80 : 400);
    }
  });

  it('動きを減らす設定では、短い範囲の時間を返す。', () => {
    for (const value of RANDOM_SAMPLES) {
      const delay = computeResponseDelay(
        {},
        { reducedMotion: true, random: () => value },
      );
      assert.ok(delay >= REDUCED_MOTION_DELAY_RANGE.min, String(delay));
      assert.ok(delay <= REDUCED_MOTION_DELAY_RANGE.max, String(delay));
    }
    assert.ok(REDUCED_MOTION_DELAY_RANGE.max < RESPONSE_DELAY_RANGE.max);
  });

  it('instant のコマンドでは、設定によらず待たない。', () => {
    for (const reducedMotion of [false, true]) {
      assert.equal(
        computeResponseDelay(
          { instant: true },
          { reducedMotion, random: () => 0.5 },
        ),
        0,
      );
    }
  });

  it('見つからないコマンドでも、通常の間を置く。', () => {
    const delay = computeResponseDelay(undefined, {
      reducedMotion: false,
      random: () => 0,
    });
    assert.equal(delay, RESPONSE_DELAY_RANGE.min);
  });

  it('登録されたコマンドのうち、待たないのは clear と exit だけである。', () => {
    assert.deepEqual(
      allCommands
        .filter((command) => command.instant)
        .map((command) => command.name)
        .sort(),
      ['clear', 'exit'],
    );
  });
});

describe('computeResponseDelayForInput', () => {
  const options = { reducedMotion: false, random: () => 0 };

  it('入力からコマンドを引き、大文字や前後の空白があっても instant を見分ける。', () => {
    for (const input of ['clear', 'CLEAR', '  exit  ', 'Exit now']) {
      assert.equal(
        computeResponseDelayForInput(input, allCommands, options),
        0,
        input,
      );
    }
  });

  it('エイリアスで打ったコマンドと、見つからないコマンドには、通常の間を置く。', () => {
    for (const input of ['fv', 'sysinfo', 'nosuch', 'echo "unclosed']) {
      assert.equal(
        computeResponseDelayForInput(input, allCommands, options),
        80,
        input,
      );
    }
  });
});

describe('waitForResponse', () => {
  it('0 以下では、待たずに処理中の印も立てない。', async () => {
    for (const delay of [0, -10]) {
      const waits: number[] = [];
      const record = createTestContext({
        wait: async (ms) => {
          waits.push(ms);
        },
      });
      assert.equal(await waitForResponse(delay, record.context), true);
      assert.deepEqual(waits, []);
      assert.deepEqual(record.busyChanges, []);
    }
  });

  it('待つ間は処理中の印を立て、待ち終えたら下ろして true を返す。', async () => {
    const waits: number[] = [];
    const busyDuringWait: boolean[] = [];
    const record = createTestContext({
      wait: async (ms) => {
        waits.push(ms);
        busyDuringWait.push(record.context.isBusy());
      },
    });
    assert.equal(await waitForResponse(120, record.context), true);
    assert.deepEqual(waits, [120]);
    assert.deepEqual(busyDuringWait, [true]);
    assert.deepEqual(record.busyChanges, [true, false]);
  });

  it('待ちが取り消されたら、印を下ろして false を返す。', async () => {
    const record = createTestContext({
      wait: () => Promise.reject(new CommandCancelledError()),
    });
    assert.equal(await waitForResponse(120, record.context), false);
    assert.deepEqual(record.busyChanges, [true, false]);
  });

  it('取り消し以外の例外は投げ直し、印は下ろす。', async () => {
    const record = createTestContext({
      wait: () => Promise.reject(new Error('boom')),
    });
    await assert.rejects(waitForResponse(120, record.context), /boom/);
    assert.deepEqual(record.busyChanges, [true, false]);
  });
});
