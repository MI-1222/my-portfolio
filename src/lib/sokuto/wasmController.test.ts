/**
 * WASM モードのコントローラー (`wasmController.ts`) のテスト。
 *
 * 実行環境、保存済みの確認、時計は、操作できる偽物に差し替える。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createWasmController,
  wasmErrorMessage,
  type WasmController,
  type WasmControllerOptions,
} from './wasmController';
import { WasmEngineError } from './wasmEngine';
import { ModelLoadError } from './wasmModelStore';
import type { JudgeRequest, JudgeResult } from './types';
import type { WasmRuntime, WasmRuntimeProgress } from './wasmRuntime';

const REQUEST: JudgeRequest = {
  tier: 'tier1',
  state: '状態。',
  questions: { a: { type: 'noul', instructions: '真か。' } },
};

const RESULT: JudgeResult = {
  response: {
    model: 'm',
    answers: { a: { type: 'noul', noul: 0.9 } },
    usage: { input_tokens: 3, output_tokens: 1 },
  },
  timing: null,
};

/** 外から解決できる Promise。 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 検査用の実行環境。`judge` の動作と、解放の回数を操作できる。 */
function fakeRuntime(judge?: WasmRuntime['engine']['judge']) {
  const record = { disposed: 0, judged: [] as JudgeRequest[] };
  const runtime: WasmRuntime = {
    engine: {
      id: 'wasm',
      judge:
        judge ??
        (async (request) => {
          record.judged.push(request);
          return RESULT;
        }),
    },
    info: {
      sokutoVersion: '1',
      onnxruntimeWebVersion: '2',
      modelRepository: 'o/r',
      modelRevision: 'x'.repeat(40),
      threads: 4,
      modelFromCache: false,
      librariesMs: 1,
      modelMs: 2,
      sessionMs: 3,
    },
    async dispose() {
      record.disposed += 1;
    },
  };
  return { runtime, record };
}

interface Harness {
  controller: WasmController;
  clock: { now: number };
  /** `createRuntime` に渡された、進捗の通知と中断の指定。 */
  calls: {
    onProgress: (progress: WasmRuntimeProgress) => void;
    signal: AbortSignal;
  }[];
  notifications: { count: number };
}

/** コントローラーと、操作用の偽物をまとめて作る。 */
function setup(
  createRuntime: (index: number) => Promise<WasmRuntime>,
  overrides: Partial<WasmControllerOptions> = {},
): Harness {
  const clock = { now: 1000 };
  const calls: Harness['calls'] = [];
  const controller = createWasmController({
    createRuntime: (options) => {
      calls.push(options);
      return createRuntime(calls.length - 1);
    },
    checkModelCached: async () => false,
    now: () => clock.now,
    ...overrides,
  });
  const notifications = { count: 0 };
  controller.subscribe(() => {
    notifications.count += 1;
  });
  return { controller, clock, calls, notifications };
}

describe('wasmErrorMessage', () => {
  const cases: readonly [string, unknown, 'prepare' | 'judge', RegExp][] = [
    [
      'ダウンロードの HTTP の失敗',
      new ModelLoadError('http', 'x'),
      'prepare',
      /ダウンロード.*失敗/,
    ],
    [
      '本文のサイズの不一致',
      new ModelLoadError('size', 'x'),
      'prepare',
      /サイズ/,
    ],
    [
      'SHA-256 の不一致',
      new ModelLoadError('integrity', 'x'),
      'prepare',
      /SHA-256|改ざん|一致/,
    ],
    [
      '準備の中断',
      new DOMException('aborted', 'AbortError'),
      'prepare',
      /中断/,
    ],
    [
      '判定中の中断 (準備の中断とは言わない)',
      new DOMException('aborted', 'AbortError'),
      'judge',
      /^判定に失敗/,
    ],
    ['準備の不明な失敗', new Error('boom'), 'prepare', /準備.*失敗/],
    ['入力が長い', new WasmEngineError('too-long', 'x'), 'judge', /長/],
    [
      'sokuto-wasm が入力を拒否 (理由を含める)',
      new WasmEngineError('pipeline', 'State 本文が空です。'),
      'judge',
      /State 本文が空です。/,
    ],
    [
      '出力の異常',
      new WasmEngineError('invalid-output', 'x'),
      'judge',
      /判定に失敗/,
    ],
    ['判定の不明な失敗', new Error('boom'), 'judge', /判定に失敗/],
    ['文字列の例外', 'oops', 'judge', /判定に失敗/],
  ];
  for (const [name, error, context, pattern] of cases) {
    test(`${name}の、日本語の文への変換に成功。`, () => {
      const message = wasmErrorMessage(error, context);
      assert.match(message, pattern);
      assert.match(message, /[。.]$/);
    });
  }

  test('不明な失敗で、例外の英語のメッセージを隠すことに成功。', () => {
    assert.ok(
      !wasmErrorMessage(new Error('secret-detail'), 'judge').includes(
        'secret-detail',
      ),
    );
  });
});

describe('createWasmController: 初期状態と保存済みの確認', () => {
  test('初期状態が、準備前で判定なしであることを確認。', () => {
    const { controller } = setup(async () => fakeRuntime().runtime);
    assert.deepEqual(controller.getState(), {
      phase: 'idle',
      progress: undefined,
      info: undefined,
      errorMessage: undefined,
      modelCached: undefined,
      busy: 'none',
      outcome: { status: 'idle' },
    });
  });

  test('init による、保存済みの反映と購読者への通知に成功。', async () => {
    const { controller, notifications } = setup(
      async () => fakeRuntime().runtime,
      { checkModelCached: async () => true },
    );
    await controller.init();
    assert.equal(controller.getState().modelCached, true);
    assert.ok(notifications.count >= 1);
  });

  test('init の確認が失敗した場合に、保存済みでないものとしての扱いに成功。', async () => {
    const { controller } = setup(async () => fakeRuntime().runtime, {
      checkModelCached: async () => {
        throw new Error('x');
      },
    });
    await controller.init();
    assert.equal(controller.getState().modelCached, false);
  });
});

describe('createWasmController: init と prepare の競合', () => {
  test('準備の完了後に遅れて届いた保存済みの確認で、modelCached を上書きしないことに成功。', async () => {
    const check = deferred<boolean>();
    const { controller } = setup(async () => fakeRuntime().runtime, {
      checkModelCached: () => check.promise,
    });
    const initializing = controller.init();
    await controller.prepare();
    assert.equal(controller.getState().modelCached, true);
    check.resolve(false);
    await initializing;
    assert.equal(controller.getState().modelCached, true);
  });
});

describe('createWasmController: 準備', () => {
  test('準備に成功し、準備完了と、情報と保存済みの反映を確認。', async () => {
    const { runtime } = fakeRuntime();
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    const state = controller.getState();
    assert.equal(state.phase, 'ready');
    assert.equal(state.info, runtime.info);
    assert.equal(state.modelCached, true);
    assert.equal(state.progress, undefined);
    assert.equal(state.errorMessage, undefined);
  });

  test('準備中に、phase が preparing になることを確認。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller } = setup(() => gate.promise);
    const prepared = controller.prepare();
    assert.equal(controller.getState().phase, 'preparing');
    gate.resolve(fakeRuntime().runtime);
    await prepared;
    assert.equal(controller.getState().phase, 'ready');
  });

  test('準備中と準備完了のときの prepare で、実行環境を作り直さないことを確認。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls } = setup(() => gate.promise);
    const first = controller.prepare();
    await controller.prepare();
    assert.equal(calls.length, 1);
    gate.resolve(fakeRuntime().runtime);
    await first;
    await controller.prepare();
    assert.equal(calls.length, 1);
  });

  test('準備の失敗で、failed と日本語の文を持つことを確認。', async () => {
    const { controller } = setup(async () => {
      throw new ModelLoadError('http', 'x');
    });
    await controller.prepare();
    const state = controller.getState();
    assert.equal(state.phase, 'failed');
    assert.match(state.errorMessage ?? '', /ダウンロード/);
    assert.equal(state.progress, undefined);
  });

  test('失敗の後の prepare のやり直しに成功し、失敗の文が消えることを確認。', async () => {
    let attempt = 0;
    const { controller } = setup(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('x');
      }
      return fakeRuntime().runtime;
    });
    await controller.prepare();
    assert.equal(controller.getState().phase, 'failed');
    await controller.prepare();
    assert.equal(controller.getState().phase, 'ready');
    assert.equal(controller.getState().errorMessage, undefined);
  });

  test('進捗の状態への反映に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls } = setup(() => gate.promise);
    const prepared = controller.prepare();
    calls[0].onProgress({ phase: 'libraries' });
    assert.deepEqual(controller.getState().progress, { phase: 'libraries' });
    gate.resolve(fakeRuntime().runtime);
    await prepared;
  });

  test('同じ段階の進捗の間引き (既定 100ms) と、段階が変わったときの即時の更新に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls, clock } = setup(() => gate.promise);
    const prepared = controller.prepare();
    const { onProgress } = calls[0];
    const download = (loadedBytes: number) =>
      onProgress({
        phase: 'download',
        fileName: 'm',
        loadedBytes,
        totalBytes: 1000,
      });

    download(10);
    assert.equal(controller.getState().progress?.loadedBytes, 10);
    clock.now += 50;
    download(20);
    assert.equal(controller.getState().progress?.loadedBytes, 10);
    clock.now += 50;
    download(30);
    assert.equal(controller.getState().progress?.loadedBytes, 30);
    clock.now += 1;
    onProgress({
      phase: 'verify',
      fileName: 'm',
      loadedBytes: 1000,
      totalBytes: 1000,
    });
    assert.equal(controller.getState().progress?.phase, 'verify');
    gate.resolve(fakeRuntime().runtime);
    await prepared;
  });

  test('段階の最後の通知 (全バイトの受信) の、間隔内での反映に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls, clock } = setup(() => gate.promise);
    const prepared = controller.prepare();
    const download = (loadedBytes: number) =>
      calls[0].onProgress({ phase: 'download', loadedBytes, totalBytes: 100 });
    download(10);
    clock.now += 1;
    download(100);
    assert.equal(controller.getState().progress?.loadedBytes, 100);
    gate.resolve(fakeRuntime().runtime);
    await prepared;
  });

  test('合計のバイト数が 0 の通知を、完了として扱わず間引くことを確認。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls, clock } = setup(() => gate.promise);
    const prepared = controller.prepare();
    const download = (loadedBytes: number) =>
      calls[0].onProgress({ phase: 'download', loadedBytes, totalBytes: 0 });
    download(0);
    clock.now += 1;
    download(1);
    assert.equal(controller.getState().progress?.loadedBytes, 0);
    gate.resolve(fakeRuntime().runtime);
    await prepared;
  });

  test('間隔の指定による、既定の間隔の置き換えに成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls, clock } = setup(() => gate.promise, {
      progressIntervalMs: 1000,
    });
    const prepared = controller.prepare();
    const download = (loadedBytes: number) =>
      calls[0].onProgress({ phase: 'download', loadedBytes, totalBytes: 9 });
    download(1);
    clock.now += 500;
    download(2);
    assert.equal(controller.getState().progress?.loadedBytes, 1);
    clock.now += 500;
    download(3);
    assert.equal(controller.getState().progress?.loadedBytes, 3);
    gate.resolve(fakeRuntime().runtime);
    await prepared;
  });
});

describe('createWasmController: 中断', () => {
  test('cancel による、準備の中断と idle への復帰に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls } = setup(() => gate.promise);
    const prepared = controller.prepare();
    controller.cancel();
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(controller.getState().phase, 'idle');
    gate.reject(new DOMException('aborted', 'AbortError'));
    await prepared;
    assert.equal(controller.getState().phase, 'idle');
    assert.equal(controller.getState().errorMessage, undefined);
  });

  test('中断の後に作られた実行環境の解放と、idle の維持に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller } = setup(() => gate.promise);
    const prepared = controller.prepare();
    controller.cancel();
    const { runtime, record } = fakeRuntime();
    gate.resolve(runtime);
    await prepared;
    assert.equal(record.disposed, 1);
    assert.equal(controller.getState().phase, 'idle');
  });

  test('中断の後の、prepare のやり直しに成功。', async () => {
    const gate = deferred<WasmRuntime>();
    let second = false;
    const { controller, calls } = setup((index) => {
      if (index === 0) {
        return gate.promise;
      }
      second = true;
      return Promise.resolve(fakeRuntime().runtime);
    });
    const first = controller.prepare();
    controller.cancel();
    await controller.prepare();
    assert.equal(second, true);
    assert.equal(controller.getState().phase, 'ready');
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(calls[1].signal.aborted, false);
    gate.reject(new DOMException('aborted', 'AbortError'));
    await first;
    assert.equal(controller.getState().phase, 'ready');
  });

  test('準備中でないときの cancel が、何もしないことを確認。', async () => {
    const { controller, notifications } = setup(
      async () => fakeRuntime().runtime,
    );
    controller.cancel();
    assert.equal(notifications.count, 0);
    await controller.prepare();
    const before = notifications.count;
    controller.cancel();
    assert.equal(controller.getState().phase, 'ready');
    assert.equal(notifications.count, before);
  });
});

describe('createWasmController: 判定', () => {
  test('準備完了のときの判定に成功し、結果を持つことを確認。', async () => {
    const { runtime, record } = fakeRuntime();
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    await controller.judge(REQUEST);
    const state = controller.getState();
    assert.deepEqual(state.outcome, { status: 'ready', result: RESULT });
    assert.equal(state.busy, 'none');
    assert.deepEqual(record.judged, [REQUEST]);
  });

  test('判定中に、busy が judging、outcome が loading になることを確認。', async () => {
    const gate = deferred<JudgeResult>();
    const { runtime } = fakeRuntime(() => gate.promise);
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    const judging = controller.judge(REQUEST);
    assert.equal(controller.getState().busy, 'judging');
    assert.equal(controller.getState().outcome.status, 'loading');
    gate.resolve(RESULT);
    await judging;
    assert.equal(controller.getState().busy, 'none');
  });

  test('判定の失敗で、outcome が error と日本語の文を持ち、次の判定に成功することを確認。', async () => {
    let attempt = 0;
    const { runtime } = fakeRuntime(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new WasmEngineError('too-long', 'x');
      }
      return RESULT;
    });
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    await controller.judge(REQUEST);
    const failed = controller.getState().outcome;
    assert.equal(failed.status, 'error');
    assert.match(failed.status === 'error' ? failed.message : '', /長/);
    assert.equal(controller.getState().busy, 'none');
    await controller.judge(REQUEST);
    assert.equal(controller.getState().outcome.status, 'ready');
  });

  test('準備完了でないときの判定が、何もしないことを確認。', async () => {
    const { controller, notifications } = setup(
      async () => fakeRuntime().runtime,
    );
    await controller.judge(REQUEST);
    assert.equal(controller.getState().outcome.status, 'idle');
    assert.equal(notifications.count, 0);
  });

  test('判定中の判定の、無視に成功。', async () => {
    const gate = deferred<JudgeResult>();
    const { runtime, record } = fakeRuntime(async (request) => {
      record.judged.push(request);
      return gate.promise;
    });
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    const first = controller.judge(REQUEST);
    await controller.judge({ ...REQUEST, state: '別の状態。' });
    assert.equal(record.judged.length, 1);
    gate.resolve(RESULT);
    await first;
  });

  test('clearOutcome による、結果の消去に成功。', async () => {
    const { controller } = setup(async () => fakeRuntime().runtime);
    await controller.prepare();
    await controller.judge(REQUEST);
    controller.clearOutcome();
    assert.equal(controller.getState().outcome.status, 'idle');
  });
});

describe('createWasmController: 購読者の例外と判定中の消去', () => {
  test('判定中の clearOutcome が、何もしないことを確認。', async () => {
    const gate = deferred<JudgeResult>();
    const { runtime } = fakeRuntime(() => gate.promise);
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    const judging = controller.judge(REQUEST);
    controller.clearOutcome();
    assert.equal(controller.getState().outcome.status, 'loading');
    gate.resolve(RESULT);
    await judging;
    assert.equal(controller.getState().outcome.status, 'ready');
  });

  test('購読者の例外が起きても、残りの購読者への通知と判定の結果の保持に成功。', async () => {
    const { controller } = setup(async () => fakeRuntime().runtime);
    let reached = 0;
    controller.subscribe(() => {
      throw new Error('描画の失敗');
    });
    controller.subscribe(() => {
      reached += 1;
    });
    await controller.prepare();
    await controller.judge(REQUEST);
    assert.equal(controller.getState().outcome.status, 'ready');
    assert.ok(reached >= 2);
  });
});

describe('createWasmController: 後始末', () => {
  test('dispose による、準備完了の実行環境の解放に成功。', async () => {
    const { runtime, record } = fakeRuntime();
    const { controller } = setup(async () => runtime);
    await controller.prepare();
    await controller.dispose();
    assert.equal(record.disposed, 1);
  });

  test('dispose による、準備中の処理の中断と、後から作られた実行環境の解放に成功。', async () => {
    const gate = deferred<WasmRuntime>();
    const { controller, calls } = setup(() => gate.promise);
    const prepared = controller.prepare();
    await controller.dispose();
    assert.equal(calls[0].signal.aborted, true);
    const { runtime, record } = fakeRuntime();
    gate.resolve(runtime);
    await prepared;
    assert.equal(record.disposed, 1);
  });

  test('dispose の後に、状態の更新と購読者への通知をしないことを確認。', async () => {
    const gate = deferred<JudgeResult>();
    const { runtime } = fakeRuntime(() => gate.promise);
    const { controller, notifications } = setup(async () => runtime);
    await controller.prepare();
    const judging = controller.judge(REQUEST);
    await controller.dispose();
    const before = notifications.count;
    gate.resolve(RESULT);
    await judging;
    assert.equal(notifications.count, before);
    assert.equal(controller.getState().outcome.status, 'loading');
  });

  test('dispose の後の prepare と judge が、何もしないことを確認。', async () => {
    const { controller, calls } = setup(async () => fakeRuntime().runtime);
    await controller.dispose();
    await controller.prepare();
    await controller.judge(REQUEST);
    assert.equal(calls.length, 0);
  });

  test('購読の解除に成功し、解除後は通知しない。', async () => {
    const { controller } = setup(async () => fakeRuntime().runtime);
    let count = 0;
    const unsubscribe = controller.subscribe(() => {
      count += 1;
    });
    unsubscribe();
    await controller.prepare();
    assert.equal(count, 0);
  });
});
