/**
 * セッションの生涯の状態機械 (`sessionLifecycle.ts`) のテスト。
 *
 * 遷移表の 5 段階 × 6 事象の全セルを、1 セル 1 ケースで検査する。
 * 期待値は、実装の表を読まずに、doc の段階と事象の定義と、無視の理由から決めた。
 * 遷移のセルは次の段階と原因・遷移元を、無視のセルは渡した状態がそのまま返ることを検査する。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_LIFECYCLE,
  transitionLifecycle,
  type LifecycleEvent,
  type LifecycleSnapshot,
  type SessionLifecycle,
} from './sessionLifecycle';

/**
 * 各段階の状態。その段階に入る代表的な経路で決まる原因と遷移元を持つ。
 * `none` 以外は `undefined` でない原因と遷移元を持ち、無視のセルでそれらが書き換わらないことを確かめられる。
 */
const SNAPSHOTS: Readonly<Record<SessionLifecycle, LifecycleSnapshot>> = {
  none: INITIAL_LIFECYCLE,
  locked: { lifecycle: 'locked', cause: 'opened', previous: 'none' },
  unlocked: { lifecycle: 'unlocked', cause: 'unlocked', previous: 'locked' },
  destroyed: { lifecycle: 'destroyed', cause: 'locked', previous: 'unlocked' },
  expired: { lifecycle: 'expired', cause: 'expired', previous: 'unlocked' },
};

/** 無視のセル。 */
const IGNORED = 'ignored';

/**
 * 遷移表。行が段階、列が事象で、セルが次の段階か無視である。
 * 段階か事象を足すと、行か列の欠けが型の誤りになる。
 */
const TABLE: Readonly<
  Record<
    SessionLifecycle,
    Readonly<Record<LifecycleEvent, SessionLifecycle | typeof IGNORED>>
  >
> = {
  // セッションが無い。開く以外の通知は、届く相手が無い。
  none: {
    opened: 'locked',
    unlocked: IGNORED,
    unlockFailed: IGNORED,
    locked: IGNORED,
    expired: IGNORED,
    pageLocked: IGNORED,
  },
  // 開いたが解錠していない。見張りは解錠の後に始まるため、自動施錠の通知は来ない。
  locked: {
    opened: IGNORED,
    unlocked: 'unlocked',
    unlockFailed: 'destroyed',
    locked: 'destroyed',
    expired: IGNORED,
    pageLocked: IGNORED,
  },
  // 解錠中。解錠の結果は施錠中のセッションにしか届かない。
  unlocked: {
    opened: IGNORED,
    unlocked: IGNORED,
    unlockFailed: IGNORED,
    locked: 'destroyed',
    expired: 'expired',
    pageLocked: 'destroyed',
  },
  // 破棄済み。開き直しだけを受け付け、遅れて届く通知は段階を変えない。
  destroyed: {
    opened: 'locked',
    unlocked: IGNORED,
    unlockFailed: IGNORED,
    locked: IGNORED,
    expired: IGNORED,
    pageLocked: IGNORED,
  },
  // 期限切れ。破棄済みと同じく、開き直しだけを受け付ける。
  expired: {
    opened: 'locked',
    unlocked: IGNORED,
    unlockFailed: IGNORED,
    locked: IGNORED,
    expired: IGNORED,
    pageLocked: IGNORED,
  },
};

/** 遷移表のセルの一覧。 */
const CELLS = Object.entries(TABLE).flatMap(([from, row]) =>
  Object.entries(row).map(([event, next]) => ({
    from: from as SessionLifecycle,
    event: event as LifecycleEvent,
    next,
  })),
);

/** 事象を順に適用した状態を返す。 */
function replay(events: readonly LifecycleEvent[]): LifecycleSnapshot {
  return events.reduce(transitionLifecycle, INITIAL_LIFECYCLE);
}

describe('transitionLifecycle の遷移表', () => {
  test('遷移表は 5 段階 × 6 事象の 30 セルを含む。', () => {
    assert.equal(CELLS.length, 30);
  });

  for (const cell of CELLS) {
    const name = `${cell.from}-${cell.event}`;
    const snapshot = Object.freeze({ ...SNAPSHOTS[cell.from] });
    if (cell.next === IGNORED) {
      test(`${name}: 無視し、渡した状態をそのまま返す。`, () => {
        const result = transitionLifecycle(snapshot, cell.event);
        assert.equal(result, snapshot);
        assert.deepEqual(result, SNAPSHOTS[cell.from]);
      });
    } else {
      const next = cell.next;
      test(`${name}: ${next} へ遷移し、原因と遷移元を記録する。`, () => {
        const result = transitionLifecycle(snapshot, cell.event);
        assert.deepEqual(result, {
          lifecycle: next,
          cause: cell.event,
          previous: cell.from,
        });
        assert.notEqual(result, snapshot);
        assert.deepEqual(snapshot, SNAPSHOTS[cell.from]);
      });
    }
  }
});

describe('transitionLifecycle の履歴', () => {
  test('初期の状態は、段階が none で、原因と遷移元を持たない。', () => {
    assert.deepEqual(INITIAL_LIFECYCLE, {
      lifecycle: 'none',
      cause: undefined,
      previous: undefined,
    });
  });

  test('施錠による破棄は、遷移元で解錠の前と後を区別できる。', () => {
    const beforeUnlock = replay(['opened', 'locked']);
    const afterUnlock = replay(['opened', 'unlocked', 'locked']);
    assert.deepEqual(beforeUnlock, {
      lifecycle: 'destroyed',
      cause: 'locked',
      previous: 'locked',
    });
    assert.deepEqual(afterUnlock, {
      lifecycle: 'destroyed',
      cause: 'locked',
      previous: 'unlocked',
    });
  });

  test('解錠の失敗と、ページの離脱による破棄は、原因で区別できる。', () => {
    assert.deepEqual(replay(['opened', 'unlockFailed']), {
      lifecycle: 'destroyed',
      cause: 'unlockFailed',
      previous: 'locked',
    });
    assert.deepEqual(replay(['opened', 'unlocked', 'pageLocked']), {
      lifecycle: 'destroyed',
      cause: 'pageLocked',
      previous: 'unlocked',
    });
  });

  test('無視した事象は、直前の遷移の原因と遷移元を残す。', () => {
    assert.deepEqual(
      replay(['opened', 'unlocked', 'expired', 'locked', 'pageLocked']),
      { lifecycle: 'expired', cause: 'expired', previous: 'unlocked' },
    );
  });

  test('期限切れの後に開き直すと、遷移元に expired を記録し、次の生涯を始める。', () => {
    const reopened = replay(['opened', 'unlocked', 'expired', 'opened']);
    assert.deepEqual(reopened, {
      lifecycle: 'locked',
      cause: 'opened',
      previous: 'expired',
    });
    assert.deepEqual(transitionLifecycle(reopened, 'unlocked'), {
      lifecycle: 'unlocked',
      cause: 'unlocked',
      previous: 'locked',
    });
  });
});
