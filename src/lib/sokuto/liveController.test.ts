/**
 * ライブ推論の画面の状態を持つコントローラーのテスト。
 *
 * API のクライアントとタイマーは偽物に差し替える。期待値は、
 * 「実行準備で Turnstile のトークンを渡して warmup し、準備完了まで状態を確かめ続ける」
 * 「判定の失敗は、API の code ごとの文と状態の表示になる」という役割から手で書く。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { samples } from '../../data/sokuto/samples';
import {
  createLiveController,
  liveErrorMessage,
  POLL_INTERVAL_MS,
  PREPARE_TIMEOUT_MS,
} from './liveController';
import {
  LiveApiError,
  type InstancePhase,
  type LiveClient,
  type LiveStatus,
} from './liveApi';
import { buildRequest } from './request';
import type { SystemOneResponse } from './types';

const response: SystemOneResponse = {
  model: 'm',
  answers: {},
  usage: { input_tokens: 1, output_tokens: 1 },
};

function statusOf(
  phase: InstancePhase | undefined,
  patch: Partial<LiveStatus> = {},
): LiveStatus {
  return {
    turnstileSiteKey: 'site-key',
    session: { remainingJudges: 20, expiresAt: 10_000_000 },
    phase,
    dailyJudgesExhausted: false,
    ...patch,
  };
}

/** 呼び出しを記録し、返す値を差し替えられる偽のクライアント。 */
function fakeClient() {
  const log: string[] = [];
  const handlers = {
    getStatus: (): Promise<LiveStatus> => Promise.resolve(statusOf('cold')),
    warmup: (_token: string): Promise<InstancePhase> =>
      Promise.resolve('warming'),
    judge: (): Promise<SystemOneResponse> => Promise.resolve(response),
  };
  const client: LiveClient = {
    getStatus: () => {
      log.push('status');
      return handlers.getStatus();
    },
    warmup: (token) => {
      log.push(`warmup:${token}`);
      return handlers.warmup(token);
    },
    judge: () => {
      log.push('judge');
      return handlers.judge();
    },
  };
  return { client, handlers, log };
}

/** 手動で進めるタイマー。 */
function fakeScheduler() {
  let now = 0;
  const pending: {
    at: number;
    delay: number;
    fn: () => void;
    cancelled: boolean;
  }[] = [];
  return {
    now: () => now,
    schedule: (fn: () => void, ms: number) => {
      const entry = { at: now + ms, delay: ms, fn, cancelled: false };
      pending.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    /** 時間を進め、期限の来たものを順に実行する。 */
    async advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = pending
          .filter((entry) => !entry.cancelled && entry.at <= target)
          .sort((a, b) => a.at - b.at)[0];
        if (next === undefined) {
          break;
        }
        next.cancelled = true;
        now = next.at;
        next.fn();
        await flush();
      }
      now = target;
    },
    /** 状態の確認の予約の数。 */
    polls: () =>
      pending.filter(
        (entry) => !entry.cancelled && entry.delay === POLL_INTERVAL_MS,
      ).length,
    /** 予約の数 (期限の取り直しを含む)。 */
    count: () => pending.filter((entry) => !entry.cancelled).length,
  };
}

/** 待機中の Promise を進める。 */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

function setup() {
  const fake = fakeClient();
  const scheduler = fakeScheduler();
  const controller = createLiveController({
    client: fake.client,
    schedule: scheduler.schedule,
    now: scheduler.now,
  });
  return { ...fake, scheduler, controller };
}

describe('refresh', () => {
  test('状態を取得し、停止中と表示する。', async () => {
    const { controller, log } = setup();
    await controller.refresh();
    assert.deepEqual(log, ['status']);
    assert.equal(controller.getState().live, 'stopped');
    assert.equal(controller.getState().status?.turnstileSiteKey, 'site-key');
  });

  test('起動中の状態を取得すると、起動中と表示し、状態の確認を続ける。', async () => {
    const { controller, handlers, scheduler, log } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    assert.equal(controller.getState().live, 'starting');
    assert.equal(scheduler.polls(), 1);
    handlers.getStatus = () => Promise.resolve(statusOf('ready'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().live, 'ready');
    assert.equal(scheduler.polls(), 0);
    assert.deepEqual(log, ['status', 'status']);
  });

  test('disabled のエラーは、一時停止中と表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.getStatus = () =>
      Promise.reject(new LiveApiError(503, 'disabled', 'x'));
    await controller.refresh();
    assert.equal(controller.getState().live, 'paused');
  });

  test('購読者に、状態の変化を知らせる。解除すると知らせない。', async () => {
    const { controller } = setup();
    let count = 0;
    const unsubscribe = controller.subscribe(() => {
      count += 1;
    });
    await controller.refresh();
    assert.ok(count > 0);
    const seen = count;
    unsubscribe();
    await controller.refresh();
    assert.equal(count, seen);
  });
});

describe('prepare', () => {
  test('トークンを渡して warmup し、準備完了まで状態を確かめる。', async () => {
    const { controller, handlers, scheduler, log } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.prepare(() => Promise.resolve('tok'));
    assert.equal(log[0], 'warmup:tok');
    assert.equal(controller.getState().busy, 'none');
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().live, 'starting');
    handlers.getStatus = () => Promise.resolve(statusOf('ready'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().live, 'ready');
    assert.equal(scheduler.polls(), 0);
  });

  test('準備中は busy が preparing で、二重には実行しない。', async () => {
    const { controller, log } = setup();
    let release: (token: string) => void = () => undefined;
    const first = controller.prepare(
      () => new Promise<string>((resolve) => (release = resolve)),
    );
    assert.equal(controller.getState().busy, 'preparing');
    await controller.prepare(() => Promise.resolve('other'));
    release('tok');
    await first;
    assert.deepEqual(
      log.filter((entry) => entry.startsWith('warmup')),
      ['warmup:tok'],
    );
  });

  test('トークンの取得に失敗したら、warmup せずに、エラーの文を出す。', async () => {
    const { controller, log } = setup();
    await controller.prepare(() => Promise.reject(new Error('widget')));
    assert.equal(log.filter((entry) => entry.startsWith('warmup')).length, 0);
    assert.equal(controller.getState().errorCode, 'turnstile_failed');
    assert.equal(controller.getState().busy, 'none');
  });

  test('warmup が turnstile_failed で失敗したら、その code を覚える。', async () => {
    const { controller, handlers } = setup();
    handlers.warmup = () =>
      Promise.reject(new LiveApiError(403, 'turnstile_failed', 'x'));
    await controller.prepare(() => Promise.resolve('tok'));
    assert.equal(controller.getState().errorCode, 'turnstile_failed');
  });

  test('warmup が daily_limit なら、上限に達したと表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.warmup = () =>
      Promise.reject(new LiveApiError(429, 'daily_limit', 'x'));
    await controller.prepare(() => Promise.resolve('tok'));
    assert.equal(controller.getState().live, 'limit');
  });

  test('準備完了にならないまま制限の時間を超えたら、確認をやめ、エラーにする。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.prepare(() => Promise.resolve('tok'));
    await scheduler.advance(PREPARE_TIMEOUT_MS + POLL_INTERVAL_MS * 2);
    assert.equal(scheduler.polls(), 0);
    assert.equal(controller.getState().errorCode, 'prepare_timeout');
  });
});

describe('judge', () => {
  const request = buildRequest(samples[0], 'tier1', 'default');

  test('成功すると、結果を覚え、準備完了を見たことを覚える。', async () => {
    const { controller } = setup();
    await controller.judge(request);
    const outcome = controller.getState().outcome;
    assert.equal(outcome.status, 'ready');
    assert.equal(controller.getState().busy, 'none');
    assert.equal(controller.getState().wasReady, true);
  });

  test('判定中は loading で、二重には実行しない。', async () => {
    const { controller, handlers, log } = setup();
    let release: (value: SystemOneResponse) => void = () => undefined;
    handlers.judge = () =>
      new Promise<SystemOneResponse>((resolve) => (release = resolve));
    const first = controller.judge(request);
    assert.equal(controller.getState().outcome.status, 'loading');
    assert.equal(controller.getState().busy, 'judging');
    await controller.judge(request);
    release(response);
    await first;
    assert.equal(log.filter((entry) => entry === 'judge').length, 1);
  });

  test('起動中のエラーは、文を出し、状態を確かめ直す。', async () => {
    const { controller, handlers, log, scheduler } = setup();
    handlers.judge = () =>
      Promise.reject(new LiveApiError(503, 'instance_warming', 'x', 5));
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.judge(request);
    const outcome = controller.getState().outcome;
    assert.equal(outcome.status, 'error');
    assert.ok(log.includes('status'));
    assert.equal(controller.getState().live, 'starting');
    assert.equal(scheduler.polls(), 1);
  });

  test('一度準備完了を見た後の起動中は、再起動中と表示する。', async () => {
    const { controller, handlers } = setup();
    await controller.judge(request);
    handlers.judge = () =>
      Promise.reject(new LiveApiError(503, 'upstream_unavailable', 'x', 5));
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.judge(request);
    assert.equal(controller.getState().live, 'restarting');
  });

  test('session_limit は、上限に達したと表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.judge = () =>
      Promise.reject(new LiveApiError(429, 'session_limit', 'x'));
    await controller.judge(request);
    assert.equal(controller.getState().live, 'limit');
  });

  test('no_session は、状態を取得し直す。', async () => {
    const { controller, handlers, log } = setup();
    handlers.judge = () =>
      Promise.reject(new LiveApiError(401, 'no_session', 'x'));
    handlers.getStatus = () =>
      Promise.resolve(statusOf('cold', { session: null }));
    await controller.judge(request);
    assert.ok(log.includes('status'));
    assert.equal(controller.getState().status?.session, null);
  });

  test('結果を消す clearOutcome は、判定の前の状態に戻す。', async () => {
    const { controller } = setup();
    await controller.judge(request);
    controller.clearOutcome();
    assert.equal(controller.getState().outcome.status, 'idle');
  });
});

describe('確認の続け方と、残りの回数、セッションの期限', () => {
  const request = buildRequest(samples[0], 'tier1', 'default');

  test('確認の 1 回の失敗では止まらず、次の確認で回復する。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    handlers.getStatus = () =>
      Promise.reject(new LiveApiError(0, 'network', 'x'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().errorCode, 'network');
    assert.equal(scheduler.polls(), 1);
    handlers.getStatus = () => Promise.resolve(statusOf('ready'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().live, 'ready');
    assert.equal(controller.getState().errorCode, undefined);
    assert.equal(scheduler.polls(), 0);
  });

  test('warmup の直後の状態の取得が失敗しても、確認を始める。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () =>
      Promise.reject(new LiveApiError(0, 'network', 'x'));
    await controller.prepare(() => Promise.resolve('tok'));
    assert.equal(scheduler.polls(), 1);
  });

  test('確認の間に起動が失敗して cold に戻ったら、エラーにして確認をやめる。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    handlers.getStatus = () => Promise.resolve(statusOf('cold'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().errorCode, 'prepare_timeout');
    assert.equal(controller.getState().live, 'stopped');
    assert.equal(scheduler.polls(), 0);
  });

  test('確認を続けている間に refresh を重ねても、確認の予約は 1 つだけ。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await Promise.all([controller.refresh(), controller.refresh()]);
    assert.equal(scheduler.polls(), 1);
  });

  test('一時停止中の確認は、続けない。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    handlers.getStatus = () =>
      Promise.reject(new LiveApiError(503, 'disabled', 'x'));
    await scheduler.advance(POLL_INTERVAL_MS);
    assert.equal(controller.getState().live, 'paused');
    assert.equal(scheduler.polls(), 0);
  });

  test('停止した後の起動は、再起動ではなく、起動中と表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('ready'));
    await controller.refresh();
    handlers.getStatus = () => Promise.resolve(statusOf('cold'));
    await controller.refresh();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    assert.equal(controller.getState().live, 'starting');
  });

  test('判定に成功するたびに、残りの回数を 1 減らし、0 になれば上限に達したと表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 2, expiresAt: 10_000_000 },
        }),
      );
    await controller.refresh();
    await controller.judge(request);
    assert.equal(controller.getState().status?.session?.remainingJudges, 1);
    assert.equal(controller.getState().live, 'ready');
    await controller.judge(request);
    assert.equal(controller.getState().status?.session?.remainingJudges, 0);
    assert.equal(controller.getState().live, 'limit');
  });

  test('セッションの期限の直後に状態を取り直し、上限の表示を戻す。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 0, expiresAt: 60_000 },
        }),
      );
    await controller.refresh();
    assert.equal(controller.getState().live, 'limit');
    handlers.getStatus = () =>
      Promise.resolve(statusOf(undefined, { session: null }));
    await scheduler.advance(61_000);
    assert.equal(controller.getState().live, 'stopped');
  });

  test('トークンの取得が API のエラーで失敗したら、その code を使う。', async () => {
    const { controller } = setup();
    await controller.prepare(() =>
      Promise.reject(new LiveApiError(0, 'network', 'x')),
    );
    assert.equal(controller.getState().errorCode, 'network');
  });
});

describe('時計のずれ、取り直しの失敗、判定の失敗と残りの回数', () => {
  const request = buildRequest(samples[0], 'tier1', 'default');

  test('端末の時計が進んでいても、期限の取り直しは 30 秒より短い間隔にしない。', async () => {
    const { controller, handlers, scheduler, log } = setup();
    // 期限が、端末の現在時刻より前 (端末が進んでいる) に見える状態。
    await scheduler.advance(100_000);
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 5, expiresAt: 50_000 },
        }),
      );
    await controller.refresh();
    const before = log.filter((entry) => entry === 'status').length;
    await scheduler.advance(29_000);
    assert.equal(log.filter((entry) => entry === 'status').length, before);
  });

  test('セッションが切れた後の起動は、再起動中ではなく、起動中と表示する。', async () => {
    const { controller, handlers } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('ready'));
    await controller.refresh();
    handlers.getStatus = () =>
      Promise.resolve(statusOf(undefined, { session: null }));
    await controller.refresh();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    assert.equal(controller.getState().live, 'starting');
  });

  test('期限の取り直しが失敗しても、後で試し直し、上限の表示を戻す。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 0, expiresAt: 60_000 },
        }),
      );
    await controller.refresh();
    handlers.getStatus = () =>
      Promise.reject(new LiveApiError(0, 'network', 'x'));
    await scheduler.advance(61_000);
    assert.equal(controller.getState().errorCode, 'network');
    handlers.getStatus = () =>
      Promise.resolve(statusOf(undefined, { session: null }));
    await scheduler.advance(31_000);
    assert.equal(controller.getState().errorCode, undefined);
    assert.equal(controller.getState().live, 'stopped');
  });

  test('失敗した判定の後は、状態を取り直して、残りの回数をサーバーに合わせる。', async () => {
    const { controller, handlers } = setup();
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 20, expiresAt: 10_000_000 },
        }),
      );
    await controller.refresh();
    handlers.judge = () =>
      Promise.reject(new LiveApiError(422, 'rejected_input', 'x'));
    handlers.getStatus = () =>
      Promise.resolve(
        statusOf('ready', {
          session: { remainingJudges: 19, expiresAt: 10_000_000 },
        }),
      );
    await controller.judge(request);
    assert.equal(controller.getState().status?.session?.remainingJudges, 19);
    assert.equal(controller.getState().outcome.status, 'error');
    assert.equal(controller.getState().errorCode, undefined);
  });

  test('トークンの取得の最中に破棄されたら、warmup を呼ばない。', async () => {
    const { controller, log } = setup();
    let release: (token: string) => void = () => undefined;
    const pending = controller.prepare(
      () => new Promise<string>((resolve) => (release = resolve)),
    );
    controller.dispose();
    release('tok');
    await pending;
    assert.equal(log.filter((entry) => entry.startsWith('warmup')).length, 0);
  });
});

describe('dispose', () => {
  test('確認とセッションの期限のタイマーを、すべて止める。', async () => {
    const { controller, handlers, scheduler } = setup();
    handlers.getStatus = () => Promise.resolve(statusOf('warming'));
    await controller.refresh();
    assert.equal(scheduler.polls(), 1);
    controller.dispose();
    assert.equal(scheduler.count(), 0);
  });
});

describe('liveErrorMessage', () => {
  const expectations: [string, RegExp][] = [
    ['no_session', /期限が切れ/u],
    ['instance_cold', /停止/u],
    ['instance_warming', /起動/u],
    ['upstream_unavailable', /起動中または再起動中/u],
    ['upstream_auth', /認証/u],
    ['upstream_error', /想定外/u],
    ['internal_error', /内部/u],
    ['daily_limit', /本日の利用の上限/u],
    ['session_limit', /セッションの判定の回数/u],
    ['turnstile_failed', /確認に失敗/u],
    ['turnstile_unavailable', /確認を行えませんでした/u],
    ['rejected_input', /判定できません/u],
    ['input_too_large', /上限を超えて/u],
    ['invalid_body', /想定の形/u],
    ['disabled', /一時停止中/u],
    ['not_configured', /準備中/u],
    ['network', /通信に失敗/u],
    ['prepare_timeout', /準備完了になりませんでした/u],
    ['invalid_response', /読み取れません/u],
  ];
  for (const [code, pattern] of expectations) {
    test(`${code} の文は、句点で終わり、${pattern} に一致する。`, () => {
      const message = liveErrorMessage(code);
      assert.match(message, pattern);
      assert.match(message, /。$/u);
    });
  }
  test('知らない code には、汎用の文を返す。', () => {
    assert.equal(
      liveErrorMessage('something_else'),
      '判定に失敗しました。しばらくしてから試してください。',
    );
  });
});
