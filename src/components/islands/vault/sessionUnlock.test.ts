/**
 * `sessionUnlock.ts` の `openAndUnlock` のテスト。
 *
 * SDK の代わりに、結果と途中の割り込みを決めた偽物のクライアントとセッションを使う。
 * 割り込み (アンマウント、自動施錠) は、偽物の操作が決着する直前に呼ぶ関数で起こす。
 * 画面との接点は、呼ばれた順に記録し、事象の順と施錠の有無を検査する。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  openAndUnlock,
  type UnlockHooks,
  type UnlockMethod,
  type UnlockableSession,
} from './sessionUnlock';
import type { EntrySummary, LockReason, OpenVaultOptions } from './vaultSdk';

/** 偽物が投げる失敗。SDK のエラーと同じく `code` を持つ。 */
class FakeSdkError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** 偽物の操作の結果と、決着の直前に呼ぶ割り込み。 */
interface FakeStep<T> {
  readonly result: T | Error;
  readonly before?: () => void;
}

/** 一覧の 1 件。 */
const SUMMARY: EntrySummary = {
  entryId: '0'.repeat(32),
  secretFields: { password: true, totp: false, notes: false },
};

/** 呼ばれた順の記録。 */
type Log = string[];

/** 結果を決めた偽物のセッション。施錠と、解錠に渡された秘密を記録する。 */
class FakeSession implements UnlockableSession {
  readonly metadata = { version: 1, suiteId: 1, epoch: 7n };
  lockCount = 0;
  /** 施錠の失敗。設定すると、`lock()` は記録した後にこれを投げる (SDK の `lockNotConfirmed` に当たる)。 */
  lockFailure: Error | undefined;
  onLocked: ((_reason: LockReason) => void) | undefined;
  readonly #log: Log;
  readonly #unlock: FakeStep<void>;
  readonly #list: FakeStep<EntrySummary[]>;

  constructor(
    log: Log,
    unlock: FakeStep<void> = { result: undefined },
    list: FakeStep<EntrySummary[]> = { result: [SUMMARY, SUMMARY] },
  ) {
    this.#log = log;
    this.#unlock = unlock;
    this.#list = list;
  }

  async #settle<T>(name: string, step: FakeStep<T>): Promise<T> {
    this.#log.push(name);
    await Promise.resolve();
    step.before?.();
    if (step.result instanceof Error) {
      throw step.result;
    }
    return step.result;
  }

  async unlockWithPassword(password: Uint8Array): Promise<void> {
    password.fill(0);
    return this.#settle('unlockWithPassword', this.#unlock);
  }

  async unlockWithRecoveryCode(code: Uint8Array): Promise<void> {
    code.fill(0);
    return this.#settle('unlockWithRecoveryCode', this.#unlock);
  }

  async listEntries(): Promise<EntrySummary[]> {
    return this.#settle('listEntries', this.#list);
  }

  async lock(): Promise<void> {
    this.lockCount += 1;
    this.#log.push('lock');
    if (this.lockFailure) {
      throw this.lockFailure;
    }
  }
}

/** セッションを 1 つだけ開く偽物のクライアント。 */
class FakeClient {
  readonly #log: Log;
  readonly #session: FakeSession;
  readonly #open: FakeStep<undefined>;

  constructor(
    log: Log,
    session: FakeSession,
    open: FakeStep<undefined> = { result: undefined },
  ) {
    this.#log = log;
    this.#session = session;
    this.#open = open;
  }

  async openVault(
    _vault: Uint8Array,
    options?: OpenVaultOptions,
  ): Promise<FakeSession> {
    this.#log.push('openVault');
    this.#session.onLocked = options?.onLocked;
    await Promise.resolve();
    this.#open.before?.();
    if (this.#open.result instanceof Error) {
      throw this.#open.result;
    }
    return this.#session;
  }
}

/** 画面の状態を模した接点。現在のセッションとマウントの有無を持ち、呼ばれた順に記録する。 */
class FakeScreen implements UnlockHooks<FakeSession> {
  alive = true;
  current: FakeSession | undefined;
  readonly #log: Log;

  constructor(log: Log) {
    this.#log = log;
  }

  isAlive(): boolean {
    return this.alive;
  }

  advance(event: string): void {
    this.#log.push(`advance:${event}`);
  }

  adopt(session: FakeSession): void {
    this.#log.push('adopt');
    this.current = session;
  }

  isCurrent(session: FakeSession): boolean {
    return this.current === session;
  }

  release(session: FakeSession): void {
    this.#log.push('release');
    if (this.current === session) {
      this.current = undefined;
    }
  }

  onAutoLocked(reason: LockReason): void {
    this.#log.push(`autoLocked:${reason}`);
    // 画面は、自動施錠の通知を受けると、現在のセッションを外す。
    this.current = undefined;
  }

  recordOutcome(
    outcome: Parameters<UnlockHooks<FakeSession>['recordOutcome']>[0],
  ): void {
    this.#log.push(
      outcome.succeeded
        ? `outcome:success:${outcome.method}:${outcome.epoch}:${outcome.entryCount}`
        : `outcome:failure:${outcome.method}:${outcome.code}`,
    );
  }

  describe(error: unknown): { message: string; code: string } {
    return {
      message: error instanceof Error ? error.message : '不明',
      code: error instanceof FakeSdkError ? error.code : 'unexpected',
    };
  }
}

/** 偽物一式を組み立てる。 */
function setup(
  options: {
    open?: FakeStep<undefined>;
    unlock?: FakeStep<void>;
    list?: FakeStep<EntrySummary[]>;
  } = {},
): {
  log: Log;
  session: FakeSession;
  client: FakeClient;
  screen: FakeScreen;
  secret: Uint8Array;
} {
  const log: Log = [];
  const session = new FakeSession(log, options.unlock, options.list);
  const client = new FakeClient(log, session, options.open);
  const screen = new FakeScreen(log);
  return { log, session, client, screen, secret: new Uint8Array([1, 2, 3]) };
}

/** 秘密の配列がゼロで上書きされているか。 */
const isWiped = (secret: Uint8Array): boolean =>
  secret.every((byte) => byte === 0);

describe('openAndUnlock の成功', () => {
  for (const [method, call] of [
    ['password', 'unlockWithPassword'],
    ['recoveryCode', 'unlockWithRecoveryCode'],
  ] as const satisfies readonly (readonly [UnlockMethod, string])[]) {
    test(`${method}: 開いて解錠し、一覧を取得して、セッションを画面に渡す。`, async () => {
      const { log, session, client, screen, secret } = setup();
      const result = await openAndUnlock(
        client,
        new Uint8Array(4),
        secret,
        method,
        screen,
      );
      assert.deepEqual(result, {
        kind: 'unlocked',
        session,
        summaries: [SUMMARY, SUMMARY],
      });
      assert.deepEqual(log, [
        'openVault',
        'advance:opened',
        call,
        'advance:unlocked',
        'adopt',
        'listEntries',
        `outcome:success:${method}:7:2`,
      ]);
      assert.equal(screen.current, session);
      assert.equal(session.lockCount, 0);
      assert.ok(isWiped(secret));
    });
  }
});

describe('openAndUnlock の失敗', () => {
  test('開くのに失敗すると、秘密を消して結果を残し、同じ例外を投げる。', async () => {
    const failure = new FakeSdkError('invalidFormat');
    const { log, client, screen, secret } = setup({
      open: { result: failure },
    });
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    assert.deepEqual(log, [
      'openVault',
      'outcome:failure:password:invalidFormat',
    ]);
    assert.ok(isWiped(secret));
  });

  test('解錠に失敗すると、施錠してから unlockFailed を伝え、同じ例外を投げる。', async () => {
    const failure = new FakeSdkError('authenticationFailed');
    const { log, session, client, screen, secret } = setup({
      unlock: { result: failure },
    });
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    assert.deepEqual(log, [
      'openVault',
      'advance:opened',
      'unlockWithPassword',
      'release',
      'outcome:failure:password:authenticationFailed',
      'lock',
      'advance:unlockFailed',
    ]);
    assert.equal(screen.current, undefined);
    assert.equal(session.lockCount, 1);
    assert.ok(isWiped(secret));
  });

  test('解錠の後の一覧の取得に失敗すると、セッションを外して施錠し、locked を伝える。', async () => {
    const failure = new FakeSdkError('closed');
    const { log, session, client, screen, secret } = setup({
      list: { result: failure },
    });
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'recoveryCode', screen),
      (error) => error === failure,
    );
    assert.deepEqual(log, [
      'openVault',
      'advance:opened',
      'unlockWithRecoveryCode',
      'advance:unlocked',
      'adopt',
      'listEntries',
      'release',
      'outcome:failure:recoveryCode:closed',
      'lock',
      'advance:locked',
    ]);
    assert.equal(screen.current, undefined);
    assert.equal(session.lockCount, 1);
  });
});

describe('openAndUnlock の自動施錠の通知', () => {
  for (const [reason, event] of [
    ['expired', 'expired'],
    ['hidden', 'pageLocked'],
    ['pagehide', 'pageLocked'],
  ] as const) {
    test(`一覧の取得中に ${reason} で施錠されると、${event} を伝えて autoLocked を返す。`, async () => {
      const box: { session?: FakeSession } = {};
      const { log, session, client, screen, secret } = setup({
        list: {
          result: [SUMMARY],
          before: () => box.session?.onLocked?.(reason),
        },
      });
      box.session = session;
      const result = await openAndUnlock(
        client,
        new Uint8Array(4),
        secret,
        'password',
        screen,
      );
      assert.deepEqual(result, { kind: 'autoLocked' });
      assert.deepEqual(log, [
        'openVault',
        'advance:opened',
        'unlockWithPassword',
        'advance:unlocked',
        'adopt',
        'listEntries',
        `advance:${event}`,
        `autoLocked:${reason}`,
      ]);
      assert.equal(session.lockCount, 0);
    });
  }

  test('解錠の失敗で外した後に遅れて届く通知は、無視する。', async () => {
    const failure = new FakeSdkError('authenticationFailed');
    const { log, session, client, screen, secret } = setup({
      unlock: { result: failure },
    });
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    const settled = [...log];
    session.onLocked?.('expired');
    assert.deepEqual(log, settled);
  });

  test('アンマウントで施錠した後に遅れて届く通知は、無視する。', async () => {
    const box: { screen?: FakeScreen } = {};
    const { log, session, client, screen, secret } = setup({
      list: {
        result: [SUMMARY],
        before: () => {
          if (box.screen) box.screen.alive = false;
        },
      },
    });
    box.screen = screen;
    await openAndUnlock(client, new Uint8Array(4), secret, 'password', screen);
    const settled = [...log];
    session.onLocked?.('pagehide');
    assert.deepEqual(log, settled);
  });
});

describe('openAndUnlock の途中のアンマウント', () => {
  test('開く間にアンマウントされると、セッションを画面に渡さずに施錠し、秘密を消す。', async () => {
    const box: { screen?: FakeScreen } = {};
    const { log, session, client, screen, secret } = setup({
      open: {
        result: undefined,
        before: () => {
          if (box.screen) box.screen.alive = false;
        },
      },
    });
    box.screen = screen;
    const result = await openAndUnlock(
      client,
      new Uint8Array(4),
      secret,
      'password',
      screen,
    );
    assert.deepEqual(result, { kind: 'abandoned' });
    assert.deepEqual(log, ['openVault', 'lock']);
    assert.equal(session.lockCount, 1);
    assert.ok(isWiped(secret));
  });

  for (const [method, call] of [
    ['password', 'unlockWithPassword'],
    ['recoveryCode', 'unlockWithRecoveryCode'],
  ] as const) {
    test(`${method}: 解錠の間にアンマウントされると、解錠したセッションを画面に渡さずに施錠する。`, async () => {
      const box: { screen?: FakeScreen } = {};
      const { log, session, client, screen, secret } = setup({
        unlock: {
          result: undefined,
          before: () => {
            if (box.screen) box.screen.alive = false;
          },
        },
      });
      box.screen = screen;
      const result = await openAndUnlock(
        client,
        new Uint8Array(4),
        secret,
        method,
        screen,
      );
      assert.deepEqual(result, { kind: 'abandoned' });
      assert.deepEqual(log, ['openVault', 'advance:opened', call, 'lock']);
      assert.equal(screen.current, undefined);
      assert.equal(session.lockCount, 1);
    });
  }

  test('一覧の取得の間にアンマウントされると、セッションを外して施錠する。', async () => {
    const box: { screen?: FakeScreen } = {};
    const { log, session, client, screen, secret } = setup({
      list: {
        result: [SUMMARY],
        before: () => {
          if (box.screen) box.screen.alive = false;
        },
      },
    });
    box.screen = screen;
    const result = await openAndUnlock(
      client,
      new Uint8Array(4),
      secret,
      'password',
      screen,
    );
    assert.deepEqual(result, { kind: 'abandoned' });
    assert.deepEqual(log.slice(-3), ['listEntries', 'release', 'lock']);
    assert.equal(screen.current, undefined);
    assert.equal(session.lockCount, 1);
  });

  test('解錠に失敗した後のアンマウントでも、施錠は 1 回である。', async () => {
    const box: { screen?: FakeScreen } = {};
    const failure = new FakeSdkError('authenticationFailed');
    const { session, client, screen, secret } = setup({
      unlock: {
        result: failure,
        before: () => {
          if (box.screen) box.screen.alive = false;
        },
      },
    });
    box.screen = screen;
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    assert.equal(session.lockCount, 1);
  });

  test('アンマウントの後に一覧の取得が失敗しても、セッションを外して施錠し、同じ例外を投げる。', async () => {
    const box: { screen?: FakeScreen } = {};
    const failure = new FakeSdkError('closed');
    const { session, client, screen, secret } = setup({
      list: {
        result: failure,
        before: () => {
          if (box.screen) box.screen.alive = false;
        },
      },
    });
    box.screen = screen;
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    assert.equal(screen.current, undefined);
    assert.equal(session.lockCount, 1);
  });

  for (const stage of ['open', 'unlock', 'list'] as const) {
    test(`${stage}: アンマウントの後の施錠が失敗しても、abandoned を返す。`, async () => {
      const box: { screen?: FakeScreen } = {};
      const unmount = (): void => {
        if (box.screen) box.screen.alive = false;
      };
      const { session, client, screen, secret } = setup({
        [stage]: {
          result: stage === 'list' ? [SUMMARY] : undefined,
          before: unmount,
        },
      });
      box.screen = screen;
      session.lockFailure = new FakeSdkError('lockNotConfirmed');
      const result = await openAndUnlock(
        client,
        new Uint8Array(4),
        secret,
        'password',
        screen,
      );
      assert.deepEqual(result, { kind: 'abandoned' });
      assert.equal(session.lockCount, 1);
    });
  }

  test('解錠の失敗の後の施錠が失敗しても、解錠の失敗を投げる。', async () => {
    const failure = new FakeSdkError('authenticationFailed');
    const { log, session, client, screen, secret } = setup({
      unlock: { result: failure },
    });
    session.lockFailure = new FakeSdkError('lockNotConfirmed');
    await assert.rejects(
      openAndUnlock(client, new Uint8Array(4), secret, 'password', screen),
      (error) => error === failure,
    );
    assert.deepEqual(log.slice(-2), ['lock', 'advance:unlockFailed']);
  });
});
