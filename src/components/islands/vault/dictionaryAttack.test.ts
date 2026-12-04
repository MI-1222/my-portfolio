/**
 * `dictionaryAttack.ts` の `tryCandidates` のテスト。
 *
 * SDK のセッションの代わりに、候補ごとの結果を決めた偽物のセッションを使う。
 * 偽物は、SDK と同じく、渡された配列を読んだ後にゼロで上書きする。
 * 実物の SDK での確認は `fileAttacks.sdk.test.ts` にある。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_CANDIDATES,
  MAX_CUSTOM_CANDIDATES,
  tryCandidates,
  type CandidateTrialHooks,
  type DictionaryAttempt,
  type PasswordUnlockable,
} from './dictionaryAttack';

/** 偽物のセッションが投げる失敗。SDK のエラーと同じく `code` を持つ。 */
class FakeSessionError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/**
 * 候補ごとの結果を決めた偽物のセッション。
 * `outcomes` に無い候補は、認証の失敗 (`authenticationFailed`) にする。
 */
class FakeSession implements PasswordUnlockable {
  /** 受け取った候補 (UTF-8 で読んだ文字列)。 */
  readonly received: string[] = [];
  /** 受け取った配列。 */
  readonly buffers: Uint8Array[] = [];
  readonly #outcomes: Readonly<Record<string, 'unlocked' | Error>>;

  constructor(outcomes: Readonly<Record<string, 'unlocked' | Error>> = {}) {
    this.#outcomes = outcomes;
  }

  async unlockWithPassword(password: Uint8Array): Promise<void> {
    this.received.push(new TextDecoder().decode(password));
    this.buffers.push(password);
    const outcome =
      this.#outcomes[this.received[this.received.length - 1]] ??
      new FakeSessionError('authenticationFailed');
    password.fill(0);
    if (outcome !== 'unlocked') {
      throw outcome;
    }
  }
}

/** テストの接点。通知を記録し、時刻は呼ぶたびに 10 ミリ秒進める。 */
function recordingHooks(isCancelled: () => boolean = () => false): {
  hooks: CandidateTrialHooks;
  notified: DictionaryAttempt[];
} {
  const notified: DictionaryAttempt[] = [];
  let clock = 0;
  return {
    notified,
    hooks: {
      describe: (error) => ({
        message: error instanceof Error ? error.message : '不明',
        code: error instanceof FakeSessionError ? error.code : 'unexpected',
      }),
      isCancelled,
      onAttempt: (attempt) => notified.push(attempt),
      now: () => (clock += 10),
    },
  };
}

/** 失敗した試行。 */
const failed = (candidate: string, code: string): DictionaryAttempt => ({
  candidate,
  elapsedMs: 10,
  succeeded: false,
  code,
});

/** 成功した試行。 */
const unlocked = (candidate: string): DictionaryAttempt => ({
  candidate,
  elapsedMs: 10,
  succeeded: true,
  code: undefined,
});

test('tryCandidates: すべて認証の失敗なら、最後の候補まで試す', async () => {
  const session = new FakeSession();
  const { hooks, notified } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'b', 'c'], hooks);
  const expected = [
    failed('a', 'authenticationFailed'),
    failed('b', 'authenticationFailed'),
    failed('c', 'authenticationFailed'),
  ];
  assert.deepEqual(result, {
    attempts: expected,
    hit: undefined,
    failure: undefined,
  });
  assert.deepEqual(notified, expected);
  assert.deepEqual(session.received, ['a', 'b', 'c']);
});

test('tryCandidates: 解錠に成功したら、残りの候補を試さずに止める', async () => {
  const session = new FakeSession({ b: 'unlocked' });
  const { hooks, notified } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'b', 'c'], hooks);
  const expected = [failed('a', 'authenticationFailed'), unlocked('b')];
  assert.deepEqual(result, {
    attempts: expected,
    hit: unlocked('b'),
    failure: undefined,
  });
  assert.deepEqual(notified, expected);
  assert.deepEqual(session.received, ['a', 'b']);
});

test('tryCandidates: 先頭の候補で解錠できた場合', async () => {
  const session = new FakeSession({ a: 'unlocked' });
  const { hooks } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'b'], hooks);
  assert.deepEqual(result.attempts, [unlocked('a')]);
  assert.deepEqual(result.hit, unlocked('a'));
});

const stoppingCodes = ['crashed', 'executionFailed', 'invalidState', 'closed'];
for (const code of stoppingCodes) {
  test(`tryCandidates: 認証の失敗以外 (${code}) では、その失敗を記録して止める`, async () => {
    const session = new FakeSession({ b: new FakeSessionError(code) });
    const { hooks, notified } = recordingHooks();
    const result = await tryCandidates(session, ['a', 'b', 'c'], hooks);
    const expected = [failed('a', 'authenticationFailed'), failed('b', code)];
    assert.deepEqual(result, {
      attempts: expected,
      hit: undefined,
      failure: { message: code, code },
    });
    assert.deepEqual(notified, expected);
    assert.deepEqual(session.received, ['a', 'b']);
  });
}

test('tryCandidates: SDK のエラーでない例外も、攻撃を続けられない失敗として止める', async () => {
  const session = new FakeSession({ a: new TypeError('壊れた') });
  const { hooks } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'b'], hooks);
  assert.deepEqual(result, {
    attempts: [failed('a', 'unexpected')],
    hit: undefined,
    failure: { message: '壊れた', code: 'unexpected' },
  });
});

test('tryCandidates: 中止されたら、次の候補を試さずに止める', async () => {
  const session = new FakeSession();
  let notifiedCount = 0;
  const { hooks } = recordingHooks(() => notifiedCount >= 2);
  const counting: CandidateTrialHooks = {
    ...hooks,
    onAttempt: (attempt) => {
      notifiedCount += 1;
      hooks.onAttempt(attempt);
    },
  };
  const result = await tryCandidates(session, ['a', 'b', 'c', 'd'], counting);
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(session.received, ['a', 'b']);
  assert.equal(result.hit, undefined);
  assert.equal(result.failure, undefined);
});

test('tryCandidates: 始める前に中止されていたら、1 つも試さない', async () => {
  const session = new FakeSession();
  const { hooks, notified } = recordingHooks(() => true);
  const result = await tryCandidates(session, ['a', 'b'], hooks);
  assert.deepEqual(result, {
    attempts: [],
    hit: undefined,
    failure: undefined,
  });
  assert.deepEqual(notified, []);
  assert.deepEqual(session.received, []);
});

test('tryCandidates: 候補が空なら、1 つも試さない', async () => {
  const session = new FakeSession();
  const { hooks } = recordingHooks();
  const result = await tryCandidates(session, [], hooks);
  assert.deepEqual(result, {
    attempts: [],
    hit: undefined,
    failure: undefined,
  });
  assert.deepEqual(session.received, []);
});

test('tryCandidates: 重複した候補も、そのまま試す', async () => {
  const session = new FakeSession();
  const { hooks } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'a'], hooks);
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(session.received, ['a', 'a']);
});

test('tryCandidates: 候補は UTF-8 にして、呼び出しごとに新しい配列で渡す', async () => {
  // 偽物のセッションは、SDK と同じく、受け取った配列をゼロで上書きする。
  const session = new FakeSession();
  const { hooks } = recordingHooks();
  await tryCandidates(session, ['パスワード', 'パスワード', ' sp ace '], hooks);
  assert.deepEqual(session.received, ['パスワード', 'パスワード', ' sp ace ']);
  assert.notEqual(session.buffers[0], session.buffers[1]);
  assert.equal(
    session.buffers[0].length,
    new TextEncoder().encode('パスワード').length,
  );
});

test('tryCandidates: 所要時間は、呼び出しの前後の時刻の差である', async () => {
  const session = new FakeSession({ b: 'unlocked' });
  const { hooks } = recordingHooks();
  const result = await tryCandidates(session, ['a', 'b'], hooks);
  assert.deepEqual(
    result.attempts.map((attempt) => attempt.elapsedMs),
    [10, 10],
  );
});

test('tryCandidates: 時刻の関数を省くと、performance.now で測る', async () => {
  const session = new FakeSession();
  const { hooks } = recordingHooks();
  const withoutClock: CandidateTrialHooks = {
    describe: hooks.describe,
    isCancelled: hooks.isCancelled,
    onAttempt: hooks.onAttempt,
  };
  const result = await tryCandidates(session, ['a'], withoutClock);
  const [attempt] = result.attempts;
  assert.ok(Number.isFinite(attempt.elapsedMs) && attempt.elapsedMs >= 0);
});

test('既定の候補は空でなく、重複が無い。追加の候補の上限は正の整数である', () => {
  assert.ok(BUILT_IN_CANDIDATES.length > 0);
  assert.equal(new Set(BUILT_IN_CANDIDATES).size, BUILT_IN_CANDIDATES.length);
  assert.ok(BUILT_IN_CANDIDATES.every((candidate) => candidate !== ''));
  assert.ok(
    Number.isInteger(MAX_CUSTOM_CANDIDATES) && MAX_CUSTOM_CANDIDATES > 0,
  );
});
