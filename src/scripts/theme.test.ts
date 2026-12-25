/**
 * テーマのモジュール (`theme.ts`) のテスト。
 *
 * 値の検証と、偽物の環境の上での切り替えの手順 (抑止のクラス、スタイルの確定、2 フレーム後の解除、保存、通知) を検査する。
 * 環境の各操作を `log` に記録し、呼ばれた順序を比較する。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  createThemeController,
  DEFAULT_THEME,
  getOppositeTheme,
  getThemeToggleLabel,
  isTheme,
  parseTheme,
  resolveThemeRequest,
  THEME_ATTRIBUTE,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  TRANSITION_SUPPRESSION_CLASS,
  type ThemeEnvironment,
} from './theme';

/** 偽物の環境の作り方。 */
interface FakeEnvironmentOptions {
  /** `<html>` の `data-theme` の初期値。`null` は属性なし。 */
  initialAttribute?: string | null;
  /** 保存値の初期値。 */
  storedValue?: string | null;
  /** `getStorage()` が例外を投げるか。 */
  storageUnavailable?: boolean;
  /** `setItem()` が例外を投げるか (容量超過など)。 */
  storageWriteFails?: boolean;
}

/** 操作の記録と、予約したフレームを進める手段を持つ偽物の環境。 */
interface FakeEnvironment {
  environment: ThemeEnvironment;
  log: string[];
  attribute: () => string | null;
  stored: () => string | null;
  hasSuppressionClass: () => boolean;
  /** 予約済みのフレームを 1 つ進める。 */
  advanceFrame: () => void;
  /** 未実行の予約の数。 */
  pendingFrames: () => number;
}

/** 操作を記録する偽物の環境を作る。 */
function createFakeEnvironment(
  options: FakeEnvironmentOptions = {},
): FakeEnvironment {
  const log: string[] = [];
  let attribute =
    options.initialAttribute === undefined ? 'dark' : options.initialAttribute;
  let stored = options.storedValue ?? null;
  const classes = new Set<string>();
  let nextHandle = 1;
  let frames = new Map<number, () => void>();

  const environment: ThemeEnvironment = {
    root: {
      getAttribute: (name) => (name === THEME_ATTRIBUTE ? attribute : null),
      setAttribute: (name, value) => {
        log.push(`setAttribute:${name}=${value}`);
        if (name === THEME_ATTRIBUTE) {
          attribute = value;
        }
      },
      classList: {
        add: (token) => {
          log.push(`addClass:${token}`);
          classes.add(token);
        },
        remove: (token) => {
          log.push(`removeClass:${token}`);
          classes.delete(token);
        },
      },
    },
    getStorage: () => {
      if (options.storageUnavailable) {
        throw new Error('SecurityError');
      }
      return {
        getItem: (key) => (key === THEME_STORAGE_KEY ? stored : null),
        setItem: (key, value) => {
          if (options.storageWriteFails) {
            throw new Error('QuotaExceededError');
          }
          log.push(`setItem:${key}=${value}`);
          stored = value;
        },
      };
    },
    flushStyles: () => {
      log.push('flushStyles');
    },
    requestFrame: (callback) => {
      log.push('requestFrame');
      const handle = nextHandle++;
      frames.set(handle, callback);
      return handle;
    },
    cancelFrame: (handle) => {
      log.push('cancelFrame');
      frames.delete(handle);
    },
    setThemeColor: (color) => {
      log.push(`setThemeColor:${color}`);
    },
    notify: () => {
      log.push('notify');
    },
  };

  return {
    environment,
    log,
    attribute: () => attribute,
    stored: () => stored,
    hasSuppressionClass: () => classes.has(TRANSITION_SUPPRESSION_CLASS),
    advanceFrame: () => {
      const current = frames;
      frames = new Map();
      for (const callback of current.values()) {
        callback();
      }
    },
    pendingFrames: () => frames.size,
  };
}

describe('テーマの値の検証', () => {
  const acceptedCases = [
    { name: 'dark', value: 'dark', expected: 'dark' },
    { name: 'light', value: 'light', expected: 'light' },
  ] as const;

  const rejectedCases = [
    { name: 'null (保存値なし)', value: null },
    { name: 'undefined', value: undefined },
    { name: '空文字列', value: '' },
    { name: '大文字違い', value: 'Dark' },
    { name: '前後の空白', value: ' light ' },
    { name: '未知のテーマ名', value: 'solarized' },
    { name: 'JSON 文字列', value: '"light"' },
    { name: 'CSS の注入を狙う値', value: "light'] { color: red } [x='" },
    { name: '文字列以外', value: 1 },
  ];

  for (const testCase of acceptedCases) {
    test(`${testCase.name} を受け付けることに成功。`, () => {
      assert.equal(isTheme(testCase.value), true);
      assert.equal(parseTheme(testCase.value), testCase.expected);
    });
  }

  for (const testCase of rejectedCases) {
    test(`${testCase.name} を既定のテーマに戻すことに成功。`, () => {
      assert.equal(isTheme(testCase.value), false);
      assert.equal(parseTheme(testCase.value), DEFAULT_THEME);
    });
  }

  test('既定のテーマが dark であることを確認。', () => {
    assert.equal(DEFAULT_THEME, 'dark');
  });
});

describe('反対のテーマと切り替えボタンの文言', () => {
  test('反対のテーマを返すことに成功。', () => {
    assert.equal(getOppositeTheme('dark'), 'light');
    assert.equal(getOppositeTheme('light'), 'dark');
  });

  test('押したときの動作を表す文言を返すことに成功。', () => {
    assert.equal(getThemeToggleLabel('dark'), 'ライトテーマに切り替える');
    assert.equal(getThemeToggleLabel('light'), 'ダークテーマに切り替える');
  });
});

describe('切り替え先のテーマの指定 (resolveThemeRequest)', () => {
  const requestCases = [
    { name: 'dark', request: 'dark', current: 'light', expected: 'dark' },
    {
      name: '今と同じ dark',
      request: 'dark',
      current: 'dark',
      expected: 'dark',
    },
    { name: 'light', request: 'light', current: 'dark', expected: 'light' },
    {
      name: '大文字の DARK',
      request: 'DARK',
      current: 'light',
      expected: 'dark',
    },
    {
      name: 'toggle (dark から)',
      request: 'toggle',
      current: 'dark',
      expected: 'light',
    },
    {
      name: 'toggle (light から)',
      request: 'toggle',
      current: 'light',
      expected: 'dark',
    },
    {
      name: '大文字の TOGGLE',
      request: 'TOGGLE',
      current: 'dark',
      expected: 'light',
    },
    { name: '未指定', request: undefined, current: 'dark', expected: 'light' },
    { name: '空文字列', request: '', current: 'light', expected: 'dark' },
    {
      name: '未知のテーマ名',
      request: 'blue',
      current: 'dark',
      expected: null,
    },
    { name: '前後の空白', request: ' dark', current: 'light', expected: null },
  ] as const;

  for (const testCase of requestCases) {
    test(`${testCase.name}の指定を解釈することに成功。`, () => {
      assert.equal(
        resolveThemeRequest(testCase.request, testCase.current),
        testCase.expected,
      );
    });
  }
});

describe('テーマの読み出し', () => {
  const currentCases = [
    { name: 'dark の属性', attribute: 'dark', expected: 'dark' },
    { name: 'light の属性', attribute: 'light', expected: 'light' },
    { name: '属性なし', attribute: null, expected: 'dark' },
    { name: '不正な属性', attribute: 'blue', expected: 'dark' },
  ] as const;

  for (const testCase of currentCases) {
    test(`${testCase.name}から今のテーマを読むことに成功。`, () => {
      const fake = createFakeEnvironment({
        initialAttribute: testCase.attribute,
      });
      const controller = createThemeController(fake.environment);
      assert.equal(controller.getCurrentTheme(), testCase.expected);
    });
  }

  const storedCases = [
    { name: '保存値 light', storedValue: 'light', expected: 'light' },
    { name: '保存値 dark', storedValue: 'dark', expected: 'dark' },
    { name: '保存値なし', storedValue: null, expected: 'dark' },
    { name: '不正な保存値', storedValue: 'LIGHT', expected: 'dark' },
  ] as const;

  for (const testCase of storedCases) {
    test(`${testCase.name}から保存されたテーマを読むことに成功。`, () => {
      const fake = createFakeEnvironment({ storedValue: testCase.storedValue });
      const controller = createThemeController(fake.environment);
      assert.equal(controller.readStoredTheme(), testCase.expected);
    });
  }

  test('保存先を参照できない場合に既定のテーマを返すことに成功。', () => {
    const fake = createFakeEnvironment({
      storedValue: 'light',
      storageUnavailable: true,
    });
    const controller = createThemeController(fake.environment);
    assert.equal(controller.readStoredTheme(), 'dark');
  });
});

describe('テーマの再適用 (applyTheme)', () => {
  test('抑止のクラスと保存を伴わずに属性を当て、通知することに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.applyTheme('light');

    assert.deepEqual(fake.log, [
      `setAttribute:${THEME_ATTRIBUTE}=light`,
      `setThemeColor:${THEME_COLORS.light}`,
      'notify',
    ]);
    assert.equal(fake.pendingFrames(), 0);
  });
});

describe('テーマの切り替え (setTheme)', () => {
  test('抑止 → 属性 → スタイルの確定の順で行い、保存して通知することに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.setTheme('light');

    assert.deepEqual(fake.log, [
      `addClass:${TRANSITION_SUPPRESSION_CLASS}`,
      `setAttribute:${THEME_ATTRIBUTE}=light`,
      'flushStyles',
      'requestFrame',
      `setItem:${THEME_STORAGE_KEY}=light`,
      `setThemeColor:${THEME_COLORS.light}`,
      'notify',
    ]);
    assert.equal(fake.attribute(), 'light');
    assert.equal(fake.stored(), 'light');
  });

  test('抑止のクラスを 2 フレーム後に外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.setTheme('light');
    assert.equal(fake.hasSuppressionClass(), true);

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), true, '1 フレーム後も残る。');

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), false, '2 フレーム後に外れる。');
    assert.equal(fake.pendingFrames(), 0);
  });

  test('2 フレームの間に再び切り替えた場合、最後の切り替えから 2 フレーム後に外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.setTheme('light');
    fake.advanceFrame();
    controller.setTheme('dark');

    fake.advanceFrame();
    assert.equal(
      fake.hasSuppressionClass(),
      true,
      '最初の切り替えの解除の予約は取り消される。',
    );

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), false);
    assert.equal(fake.pendingFrames(), 0);
    assert.equal(fake.attribute(), 'dark');
  });

  test('フレームが進む前に再び切り替えた場合も、最後の切り替えから 2 フレーム後に外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.setTheme('light');
    controller.setTheme('dark');
    assert.equal(
      fake.log.includes('cancelFrame'),
      true,
      '外側の予約を取り消す。',
    );
    assert.equal(fake.pendingFrames(), 1);

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), true);

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), false);
    assert.equal(fake.pendingFrames(), 0);
  });

  test('解除の予約中に applyTheme を呼んでも、予約どおりに外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const controller = createThemeController(fake.environment);

    controller.setTheme('light');
    fake.advanceFrame();
    controller.applyTheme('dark');

    fake.advanceFrame();
    assert.equal(fake.hasSuppressionClass(), false);
    assert.equal(fake.pendingFrames(), 0);
    assert.equal(fake.attribute(), 'dark');
  });

  const storageFailureCases = [
    { name: '保存先を参照できない', storageUnavailable: true },
    { name: '保存に失敗する', storageWriteFails: true },
  ];

  for (const testCase of storageFailureCases) {
    test(`${testCase.name}場合も、表示を切り替えて通知することに成功。`, () => {
      const fake = createFakeEnvironment(testCase);
      const controller = createThemeController(fake.environment);

      assert.doesNotThrow(() => controller.setTheme('light'));
      assert.equal(fake.attribute(), 'light');
      assert.equal(
        fake.log.includes(`setThemeColor:${THEME_COLORS.light}`),
        true,
      );
      assert.equal(fake.log.includes('notify'), true);

      fake.advanceFrame();
      fake.advanceFrame();
      assert.equal(fake.hasSuppressionClass(), false);
    });
  }
});

describe('テーマの反転 (toggleTheme)', () => {
  const toggleCases = [
    { name: 'dark から', attribute: 'dark', expected: 'light' },
    { name: 'light から', attribute: 'light', expected: 'dark' },
    {
      name: '不正な属性 (dark 扱い) から',
      attribute: 'blue',
      expected: 'light',
    },
  ] as const;

  for (const testCase of toggleCases) {
    test(`${testCase.name}反対のテーマへ切り替えることに成功。`, () => {
      const fake = createFakeEnvironment({
        initialAttribute: testCase.attribute,
      });
      const controller = createThemeController(fake.environment);

      assert.equal(controller.toggleTheme(), testCase.expected);
      assert.equal(fake.attribute(), testCase.expected);
      assert.equal(fake.stored(), testCase.expected);
    });
  }
});

describe('ブラウザの UI の色 (THEME_COLORS)', () => {
  test('テーマごとの値が、global.css の --color-canvas と一致することを確認。', () => {
    const css = readFileSync(
      new URL('../styles/global.css', import.meta.url),
      'utf8',
    );
    const selectors = {
      dark: ":root,\n[data-theme='dark'] {",
      light: "[data-theme='light'] {",
    } as const;
    for (const theme of ['dark', 'light'] as const) {
      const start = css.indexOf(selectors[theme]);
      assert.notEqual(start, -1, `${theme} のブロックが無い。`);
      const block = css.slice(start, css.indexOf('}', start));
      const canvas = /--color-canvas:\s*(#[0-9a-f]{6});/.exec(block)?.[1];
      assert.equal(canvas, THEME_COLORS[theme], theme);
    }
  });
});
