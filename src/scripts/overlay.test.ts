/**
 * オーバーレイのモジュール (`overlay.ts`) のスクロールのロックのテスト。
 *
 * 偽物の環境の上で、ID の集合による数え方、重複した呼び出しの扱い、ロック前の値への復元、スクロールバーの幅の補正を検査する。
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createScrollLock,
  type ScrollLockEnvironment,
  type ScrollLockStyle,
} from './overlay';

/** 偽物の環境の作り方。 */
interface FakeEnvironmentOptions {
  /** スクロールバーの幅 (px)。 */
  scrollbarWidth?: number;
  /** 計算済みの `padding-right` (px)。 */
  computedPaddingRight?: number;
  /** インラインのスタイルの初期値。 */
  initialStyle?: Partial<ScrollLockStyle>;
}

/** 偽物の環境と、書き換えられるスタイル。 */
interface FakeEnvironment {
  environment: ScrollLockEnvironment;
  /** 今の `<body>` のスタイル。{@link FakeEnvironment.replaceBody} の後は新しいものを返す。 */
  readonly style: ScrollLockStyle;
  /** `measureScrollbarWidth` を呼んだ回数。 */
  measureCount: () => number;
  /** ページの遷移で `<body>` が替わったことを模し、新しいスタイルへ差し替える。 */
  replaceBody: (next: ScrollLockStyle) => void;
}

/**
 * 偽物の環境を作る。
 *
 * @param options 環境の初期値。
 * @returns 偽物の環境と、書き換えられるスタイル。
 */
function createFakeEnvironment(
  options: FakeEnvironmentOptions = {},
): FakeEnvironment {
  let style: ScrollLockStyle = {
    overflow: options.initialStyle?.overflow ?? '',
    paddingRight: options.initialStyle?.paddingRight ?? '',
  };
  let measureCount = 0;
  return {
    environment: {
      getStyle: () => style,
      measureScrollbarWidth: () => {
        measureCount += 1;
        // ロック中はスクロールバーが消える。
        return style.overflow === 'hidden' ? 0 : (options.scrollbarWidth ?? 0);
      },
      readComputedPaddingRight: () => options.computedPaddingRight ?? 0,
    },
    get style() {
      return style;
    },
    measureCount: () => measureCount,
    replaceBody: (next) => {
      style = next;
    },
  };
}

describe('スクロールのロックの数え方', () => {
  test('最初のロックで overflow を hidden にすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);
  });

  test('別の ID のロックが残る間は解除せず、最後の解除で外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('archify:diagram-1');
    scrollLock.lock('palette');
    scrollLock.unlock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);

    scrollLock.unlock('archify:diagram-1');

    assert.equal(fake.style.overflow, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('同じ ID で 2 回ロックしても、1 回の解除で外すことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.lock('terminal');
    scrollLock.unlock('terminal');

    assert.equal(fake.style.overflow, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('ロックを持たない ID の解除で、他のロックを保つことに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.unlock('palette');
    scrollLock.unlock('palette');

    assert.equal(fake.style.overflow, 'hidden');
    assert.equal(scrollLock.isLocked(), true);
  });

  test('ロック中に別の ID を足しても、測り直さずに補正を保つことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('archify:diagram-1');
    scrollLock.lock('palette');

    assert.equal(fake.measureCount(), 1);
    assert.equal(fake.style.paddingRight, '15px');
  });
});

describe('ロック前の値への復元', () => {
  test('解除でロック前のインラインの値へ戻すことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { overflow: 'clip', paddingRight: '4px' },
      scrollbarWidth: 15,
      computedPaddingRight: 4,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('mermaid-modal');
    scrollLock.unlock('mermaid-modal');

    assert.equal(fake.style.overflow, 'clip');
    assert.equal(fake.style.paddingRight, '4px');
  });

  test('reset ですべてのロックを捨て、ロック前の値へ戻すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('mermaid-modal');
    scrollLock.lock('palette');
    scrollLock.reset();

    assert.equal(fake.style.overflow, '');
    assert.equal(fake.style.paddingRight, '');
    assert.equal(scrollLock.isLocked(), false);
  });

  test('reset の後に届いた解除を無視することに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.reset();
    fake.style.overflow = 'scroll';
    scrollLock.unlock('terminal');

    assert.equal(fake.style.overflow, 'scroll');
  });

  test('ロックしていない間の reset で、スタイルを保つことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { overflow: 'auto', paddingRight: '2px' },
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.reset();

    assert.equal(fake.style.overflow, 'auto');
    assert.equal(fake.style.paddingRight, '2px');
  });

  test('解除の後に再びロックすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');
    scrollLock.unlock('palette');
    scrollLock.lock('terminal');

    assert.equal(fake.style.overflow, 'hidden');
  });

  test('解除の後のロックで、元の値の記録と幅の計測をやり直すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('terminal');
    scrollLock.unlock('terminal');
    fake.style.paddingRight = '5px';
    scrollLock.lock('palette');

    assert.equal(fake.measureCount(), 2);
    assert.equal(fake.style.paddingRight, '15px');

    scrollLock.unlock('palette');

    assert.equal(fake.style.paddingRight, '5px');
  });

  test('reset の後に <body> が替わっても、新しい <body> をロックすることに成功。', () => {
    const fake = createFakeEnvironment();
    const scrollLock = createScrollLock(fake.environment);
    const previousBody = fake.style;

    scrollLock.lock('mermaid-modal');
    scrollLock.reset();
    const nextBody: ScrollLockStyle = { overflow: '', paddingRight: '' };
    fake.replaceBody(nextBody);
    scrollLock.lock('palette');

    assert.equal(nextBody.overflow, 'hidden');
    assert.equal(previousBody.overflow, '');

    scrollLock.unlock('palette');

    assert.equal(nextBody.overflow, '');
  });
});

describe('スクロールバーの幅の補正', () => {
  test('スクロールバーの幅を padding-right に足すことに成功。', () => {
    const fake = createFakeEnvironment({ scrollbarWidth: 15 });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '15px');
  });

  test('CSS で付いた padding-right に幅を足すことに成功。', () => {
    const fake = createFakeEnvironment({
      scrollbarWidth: 12,
      computedPaddingRight: 8,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '20px');
  });

  test('スクロールバーの幅が 0 の環境で、padding-right を保つことに成功。', () => {
    const fake = createFakeEnvironment({
      initialStyle: { paddingRight: '3px' },
      scrollbarWidth: 0,
    });
    const scrollLock = createScrollLock(fake.environment);

    scrollLock.lock('palette');

    assert.equal(fake.style.paddingRight, '3px');
    assert.equal(fake.style.overflow, 'hidden');
  });
});
