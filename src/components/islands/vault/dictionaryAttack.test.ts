/**
 * `dictionaryAttack.ts` のテスト。候補の試行 (`tryCandidates`)、複製を開いて試し施錠する手順 (`attackStoredCopy`)、
 * 実行の制御 (`DictionaryRunControl`) を検査する。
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
  DictionaryRunControl,
  attackStoredCopy,
  tryCandidates,
  type CandidateTrialHooks,
  type DictionaryAttempt,
  type DictionaryRunHooks,
  type DictionarySession,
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

/** 一覧と施錠も持つ偽物のセッション。呼ばれた順を、共有の記録に残す。 */
class FakeDictionarySession extends FakeSession implements DictionarySession {
  readonly #log: string[];
  readonly #entries: readonly unknown[] | Error;
  readonly #lockFailure: Error | undefined;

  constructor(
    log: string[],
    outcomes: Readonly<Record<string, 'unlocked' | Error>> = {},
    entries: readonly unknown[] | Error = [{}, {}, {}],
    lockFailure?: Error,
  ) {
    super(outcomes);
    this.#log = log;
    this.#entries = entries;
    this.#lockFailure = lockFailure;
  }

  override async unlockWithPassword(password: Uint8Array): Promise<void> {
    this.#log.push('unlock');
    return super.unlockWithPassword(password);
  }

  async listEntries(): Promise<readonly unknown[]> {
    this.#log.push('listEntries');
    if (this.#entries instanceof Error) {
      throw this.#entries;
    }
    return this.#entries;
  }

  async lock(): Promise<void> {
    this.#log.push('lock');
    if (this.#lockFailure) {
      throw this.#lockFailure;
    }
  }
}

/**
 * セッションを 1 つ開く偽物のクライアント。受け取った配列を、SDK に渡したものとして消す。
 * `beforeSettle` は、開くのが決着する直前に呼ぶ (開く途中の中止の再現に使う)。
 */
class FakeDictionaryClient {
  /** 受け取った配列の、受け取った時点の中身。 */
  readonly received: Uint8Array[] = [];
  readonly #log: string[];
  readonly #session: FakeDictionarySession | Error;
  readonly #beforeSettle: (() => void) | undefined;

  constructor(
    log: string[],
    session: FakeDictionarySession | Error,
    beforeSettle?: () => void,
  ) {
    this.#log = log;
    this.#session = session;
    this.#beforeSettle = beforeSettle;
  }

  async openVault(vault: Uint8Array): Promise<FakeDictionarySession> {
    this.#log.push('openVault');
    this.received.push(new Uint8Array(vault));
    vault.fill(0);
    await Promise.resolve();
    this.#beforeSettle?.();
    if (this.#session instanceof Error) {
      throw this.#session;
    }
    return this.#session;
  }
}

/** 登録の変化も記録する接点。 */
function runHooks(
  log: string[],
  isCancelled: () => boolean = () => false,
): DictionaryRunHooks<FakeDictionarySession> {
  const { hooks } = recordingHooks(isCancelled);
  return {
    ...hooks,
    track: (session) => log.push(session ? 'track' : 'untrack'),
  };
}

test('attackStoredCopy: 保管先の複製を開き、保管先の配列は書き換えない', async () => {
  const log: string[] = [];
  const stored = new Uint8Array([5, 6, 7]);
  const client = new FakeDictionaryClient(log, new FakeDictionarySession(log));
  await attackStoredCopy(client, stored, ['a'], runHooks(log));
  assert.deepEqual(client.received, [new Uint8Array([5, 6, 7])]);
  assert.deepEqual(stored, new Uint8Array([5, 6, 7]));
});

test('attackStoredCopy: 解錠に成功したら件数を数え、登録を外してから施錠する', async () => {
  const log: string[] = [];
  const session = new FakeDictionarySession(log, { b: 'unlocked' });
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, session),
    new Uint8Array(4),
    ['a', 'b', 'c'],
    runHooks(log),
  );
  assert.deepEqual(result, { entryCount: 3, failure: undefined });
  assert.deepEqual(log, [
    'openVault',
    'track',
    'unlock',
    'unlock',
    'listEntries',
    'untrack',
    'lock',
  ]);
  assert.deepEqual(session.received, ['a', 'b']);
});

test('attackStoredCopy: 解錠できなければ件数を数えずに施錠する', async () => {
  const log: string[] = [];
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, new FakeDictionarySession(log)),
    new Uint8Array(4),
    ['a', 'b'],
    runHooks(log),
  );
  assert.deepEqual(result, { entryCount: undefined, failure: undefined });
  assert.deepEqual(log, [
    'openVault',
    'track',
    'unlock',
    'unlock',
    'untrack',
    'lock',
  ]);
});

test('attackStoredCopy: 続けられない失敗は failure で返し、施錠する', async () => {
  const log: string[] = [];
  const session = new FakeDictionarySession(log, {
    a: new FakeSessionError('crashed'),
  });
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, session),
    new Uint8Array(4),
    ['a', 'b'],
    runHooks(log),
  );
  assert.deepEqual(result, {
    entryCount: undefined,
    failure: { message: 'crashed', code: 'crashed' },
  });
  assert.deepEqual(log.slice(-2), ['untrack', 'lock']);
});

test('attackStoredCopy: 開くのに失敗したら failure で返し、施錠するセッションは無い', async () => {
  const log: string[] = [];
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, new FakeSessionError('invalidFormat')),
    new Uint8Array(4),
    ['a'],
    runHooks(log),
  );
  assert.deepEqual(result, {
    entryCount: undefined,
    failure: { message: 'invalidFormat', code: 'invalidFormat' },
  });
  assert.deepEqual(log, ['openVault', 'untrack']);
});

test('attackStoredCopy: 件数の確認に失敗したら failure で返し、施錠する', async () => {
  const log: string[] = [];
  const session = new FakeDictionarySession(
    log,
    { a: 'unlocked' },
    new FakeSessionError('closed'),
  );
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, session),
    new Uint8Array(4),
    ['a'],
    runHooks(log),
  );
  assert.deepEqual(result, {
    entryCount: undefined,
    failure: { message: 'closed', code: 'closed' },
  });
  assert.deepEqual(log.slice(-2), ['untrack', 'lock']);
});

test('attackStoredCopy: 開いた直後に中止されていれば、候補を試さずに施錠する', async () => {
  const log: string[] = [];
  const session = new FakeDictionarySession(log, { a: 'unlocked' });
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, session),
    new Uint8Array(4),
    ['a'],
    runHooks(log, () => true),
  );
  assert.deepEqual(result, { entryCount: undefined, failure: undefined });
  assert.deepEqual(session.received, []);
  assert.deepEqual(log, ['openVault', 'track', 'untrack', 'lock']);
});

test('attackStoredCopy: 施錠に失敗しても、結果を返す', async () => {
  const log: string[] = [];
  const session = new FakeDictionarySession(
    log,
    { a: 'unlocked' },
    [{}],
    new FakeSessionError('lockNotConfirmed'),
  );
  const result = await attackStoredCopy(
    new FakeDictionaryClient(log, session),
    new Uint8Array(4),
    ['a'],
    runHooks(log),
  );
  assert.deepEqual(result, { entryCount: 1, failure: undefined });
  assert.equal(log.at(-1), 'lock');
});

test('attackStoredCopy: 開く途中で中止されると、候補を試さずに施錠する', async () => {
  const log: string[] = [];
  let cancelled = false;
  const session = new FakeDictionarySession(log, { a: 'unlocked' });
  const client = new FakeDictionaryClient(log, session, () => {
    cancelled = true;
  });
  const result = await attackStoredCopy(
    client,
    new Uint8Array(4),
    ['a'],
    runHooks(log, () => cancelled),
  );
  assert.deepEqual(result, { entryCount: undefined, failure: undefined });
  assert.deepEqual(log, ['openVault', 'track', 'untrack', 'lock']);
});

test('DictionaryRunControl: 実行中は次の実行を始めない', () => {
  const control = new DictionaryRunControl();
  const first = control.begin();
  assert.equal(first, 1);
  assert.equal(control.running, true);
  assert.equal(control.begin(), undefined);
  control.finish();
  assert.equal(control.running, false);
  assert.equal(control.begin(), 2);
});

test('DictionaryRunControl: 中止の印は、次の実行を始めると下りる', () => {
  const control = new DictionaryRunControl();
  control.begin();
  control.cancel();
  assert.equal(control.isCancelled(), true);
  control.finish();
  assert.equal(control.isCancelled(), true);
  control.begin();
  assert.equal(control.isCancelled(), false);
});

test('DictionaryRunControl: 中止しても、その実行の結果は表示に反映する', () => {
  const control = new DictionaryRunControl();
  const runId = control.begin() ?? -1;
  control.cancel();
  assert.equal(control.isCurrent(runId), true);
});

test('DictionaryRunControl: 結果を捨てると止まり、その実行は以後の表示に反映しない', () => {
  const control = new DictionaryRunControl();
  const runId = control.begin() ?? -1;
  control.abandon();
  assert.equal(control.isCancelled(), true);
  assert.equal(control.isCurrent(runId), false);
  assert.equal(control.running, true);
  assert.equal(control.begin(), undefined);
  control.finish();
  const next = control.begin() ?? -1;
  assert.equal(control.isCurrent(next), true);
  assert.equal(control.isCurrent(runId), false);
});

test('DictionaryRunControl: 実行していないときに結果を捨てても、次の実行は始められる', () => {
  const control = new DictionaryRunControl();
  control.abandon();
  const runId = control.begin() ?? -1;
  assert.equal(control.isCurrent(runId), true);
  assert.equal(control.isCancelled(), false);
});
