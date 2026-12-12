/**
 * WASM モードの実行環境の判定 (`wasmEnvironment.ts`) のテスト。
 *
 * 期待値は、仕様 (スレッドの上限、端末の判定の規則) から手で決める。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseThreadCount,
  classifyDevice,
  MAX_WASM_THREADS,
  type DeviceEnvironment,
} from './wasmEnvironment';

describe('chooseThreadCount', () => {
  const cases: readonly {
    name: string;
    isolated: boolean;
    cores: number | undefined;
    expected: number;
  }[] = [
    { name: '分離されていなければ 1', isolated: false, cores: 16, expected: 1 },
    {
      name: '分離されていなければ、コア数が不明でも 1',
      isolated: false,
      cores: undefined,
      expected: 1,
    },
    {
      name: 'コア数が不明なら 1',
      isolated: true,
      cores: undefined,
      expected: 1,
    },
    { name: 'コア数が 0 なら 1', isolated: true, cores: 0, expected: 1 },
    { name: 'コア数が負なら 1', isolated: true, cores: -4, expected: 1 },
    {
      name: 'コア数が NaN なら 1',
      isolated: true,
      cores: Number.NaN,
      expected: 1,
    },
    {
      name: 'コア数が無限大なら 1',
      isolated: true,
      cores: Number.POSITIVE_INFINITY,
      expected: 1,
    },
    { name: 'コア数 1 なら 1', isolated: true, cores: 1, expected: 1 },
    {
      name: 'コア数 2 なら 1 (1 コアを画面に残す)',
      isolated: true,
      cores: 2,
      expected: 1,
    },
    { name: 'コア数 3 なら 2', isolated: true, cores: 3, expected: 2 },
    { name: 'コア数 4 なら 3', isolated: true, cores: 4, expected: 3 },
    { name: 'コア数 5 なら上限の 4', isolated: true, cores: 5, expected: 4 },
    { name: 'コア数 64 でも上限の 4', isolated: true, cores: 64, expected: 4 },
    {
      name: 'コア数が小数なら切り捨てて数える (4.9 は 3)',
      isolated: true,
      cores: 4.9,
      expected: 3,
    },
  ];
  for (const { name, isolated, cores, expected } of cases) {
    test(`${name}。`, () => {
      assert.equal(
        chooseThreadCount({
          crossOriginIsolated: isolated,
          hardwareConcurrency: cores,
        }),
        expected,
      );
    });
  }

  test('上限は 4。', () => {
    assert.equal(MAX_WASM_THREADS, 4);
  });
});

/** 検査用の端末の値。指定しない項目は、タッチの無いデスクトップの値にする。 */
function device(overrides: Partial<DeviceEnvironment>): DeviceEnvironment {
  return {
    userAgent: '',
    platform: '',
    maxTouchPoints: 0,
    userAgentDataMobile: undefined,
    ...overrides,
  };
}

describe('classifyDevice', () => {
  const mobileCases: readonly [string, Partial<DeviceEnvironment>][] = [
    [
      'iPhone',
      {
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      },
    ],
    [
      'iPad (iPadOS 12 以前の名乗り)',
      {
        userAgent:
          'Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.0 Mobile/15E148 Safari/604.1',
        platform: 'iPad',
        maxTouchPoints: 5,
      },
    ],
    [
      'iPad (Mac として名乗る)',
      {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      },
    ],
    [
      'Android のスマートフォン',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
        userAgentDataMobile: true,
      },
    ],
    [
      'Android のタブレット (User-Agent に Mobile が無い)',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; SM-X900) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
      },
    ],
    [
      'Android の「PC 版サイトを表示」(User-Agent は Linux の PC を名乗る)',
      {
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
        userAgentDataMobile: false,
      },
    ],
    [
      'Mac を名乗り、タッチ入力の点が 2 (iPad と区別しない)',
      {
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 2,
      },
    ],
    [
      'userAgentData.mobile が真 (User-Agent は PC を名乗る)',
      {
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0',
        userAgentDataMobile: true,
      },
    ],
  ];
  for (const [name, overrides] of mobileCases) {
    test(`${name} を mobile と判定。`, () => {
      assert.equal(classifyDevice(device(overrides)).kind, 'mobile');
    });
  }

  const desktopCases: readonly [string, Partial<DeviceEnvironment>][] = [
    [
      'Mac (タッチ入力なし)',
      {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      },
    ],
    [
      'Mac (タッチ入力の点が 1)',
      {
        userAgent: 'Mozilla/5.0 (Macintosh)',
        platform: 'MacIntel',
        maxTouchPoints: 1,
      },
    ],
    [
      'タッチ対応の Windows のノート PC',
      {
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Win32',
        maxTouchPoints: 10,
        userAgentDataMobile: false,
      },
    ],
    [
      'Linux のデスクトップ',
      {
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
        platform: 'Linux x86_64',
      },
    ],
    [
      'Chromebook (ARM、タッチ対応)',
      {
        userAgent:
          'Mozilla/5.0 (X11; CrOS aarch64 15917.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Linux aarch64',
        maxTouchPoints: 10,
        userAgentDataMobile: false,
      },
    ],
    [
      'Linux の ARM のデスクトップ (タッチなし)',
      {
        userAgent:
          'Mozilla/5.0 (X11; Linux aarch64; rv:130.0) Gecko/20100101 Firefox/130.0',
        platform: 'Linux aarch64',
        maxTouchPoints: 0,
      },
    ],
    ['値がすべて空 (取得できない環境)', {}],
  ];
  for (const [name, overrides] of desktopCases) {
    test(`${name} を desktop と判定。`, () => {
      assert.equal(classifyDevice(device(overrides)).kind, 'desktop');
    });
  }

  test('userAgentData.mobile が偽でも、User-Agent が iPhone なら mobile と判定。', () => {
    const result = classifyDevice(
      device({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        userAgentDataMobile: false,
      }),
    );
    assert.equal(result.kind, 'mobile');
  });

  test('判断の根拠を返す。', () => {
    assert.notEqual(
      classifyDevice(device({ userAgentDataMobile: true })).reason,
      '',
    );
    assert.notEqual(classifyDevice(device({})).reason, '');
  });

  test('User-Agent の大文字と小文字を区別しない。', () => {
    assert.equal(
      classifyDevice(device({ userAgent: 'mozilla/5.0 (linux; android 14)' }))
        .kind,
      'mobile',
    );
  });
});
