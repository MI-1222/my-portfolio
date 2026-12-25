/**
 * 攻撃者のパネルのうち、API を呼べる者の攻撃を、SDK で実際に動かす筋書き。
 *
 * 攻撃者は、マスターパスワードを知らないまま API を呼ぶ者と、解錠済みのセッションを手にした者の 2 通りを再現する。
 * 後者は、パスワードを知っている試験用の Vault ({@link createSandboxVault}) を使う。利用者の Vault には触れない。
 * 結果は {@link ProbeStep} と {@link FailureKind} で返し、判定は `apiAttacks.ts` の純粋関数が行う。
 *
 * 時間は、期限と再認証の有効期間を短く指定して (既定は {@link DEFAULT_LIMITS})、待ち時間を数秒に収める。
 * SDK は経過を 1 秒ごとに Wasm へ通知するため、期限の判定は最大で 1 秒ほど遅れる。
 */
import {
  SUCCEEDED,
  classifyFailure,
  type FailedAttempt,
  type FailureKind,
  type FailureSource,
  type ProbeStep,
} from './apiAttacks';
import type {
  LockReason,
  OpenVaultOptions,
  VaultClient,
  VaultSdk,
  VaultSession,
} from './vaultSdk';

/** 試験用の Vault のパスワード。秘密ではなく、画面にも出す。 */
export const SANDBOX_PASSWORD = 'sandbox-password';

/** 筋書きが使う SDK と、試験用の Vault。 */
export interface ApiAttackEnv {
  readonly sdk: VaultSdk;
  readonly client: VaultClient;
  /** 試験用の Vault のバイト列。セッションを開くたびに複製して渡す。 */
  readonly vault: Uint8Array;
}

/** 筋書きと画面との接点。 */
export interface ScenarioHooks {
  /** 真なら、待ちと繰り返しを打ち切る。打ち切った結果は途中までのため、呼び出し側が捨てる。 */
  isCancelled(): boolean;
  /** 現在の時刻 (ミリ秒)。省略すると `performance.now` を使う。 */
  now?(): number;
  /** 指定したミリ秒だけ待つ。省略すると `setTimeout` で待つ。 */
  sleep?(_ms: number): Promise<void>;
}

/** 期限と再認証の設定。 */
export interface LimitSettings {
  /** 無操作の期限 (ミリ秒)。 */
  readonly idleLimitMs: number;
  /** 再認証の有効期間 (ミリ秒)。 */
  readonly reauthWindowMs: number;
  /** 再認証の連続失敗の上限 (回)。 */
  readonly maxReauthFailures: number;
}

/** 画面で使う設定。SDK の既定 (期限 300 秒、有効期間 60 秒、上限 5 回) より、待ちが短い。 */
export const DEFAULT_LIMITS: LimitSettings = {
  idleLimitMs: 3_000,
  reauthWindowMs: 2_000,
  maxReauthFailures: 3,
};

/** 期限の通知や有効期間の終わりを、設定の時間を過ぎてからさらに待つ時間 (ミリ秒)。経過の通知が 1 秒ごとのため、余裕を持たせる。 */
const WAIT_SLACK_MS = 4_000;
/** 状況を確かめる間隔 (ミリ秒)。 */
const POLL_INTERVAL_MS = 250;
/** 失敗の所要時間の計測で、記録せずに流す周の数。初回の領域の確保を、標本に含めないため。 */
export const WARM_UP_ROUNDS = 1;
/** 無操作のセッションで、期限の通知を待つ間隔 (ミリ秒)。 */
const NOTICE_POLL_INTERVAL_MS = 100;
/** 確かめない期限を、先に来させないための長い時間 (ミリ秒)。 */
const NEVER_MS = 600_000;
/** 確かめない連続失敗の上限を、先に来させないための大きな回数。 */
const NEVER_COUNT = 1_000_000;

const encoder = new TextEncoder();
/** 秘密を UTF-8 にする。SDK は渡した配列をゼロで上書きするため、呼び出しごとに新しく作る。 */
const secret = (text: string): Uint8Array => encoder.encode(text);

/** 1 回の呼び出しの結果。 */
interface Observation {
  /** 失敗の識別子。成功した場合は {@link SUCCEEDED}。 */
  readonly code: string;
  /** 失敗の文。成功した場合は空文字列。 */
  readonly message: string;
  /** 拒否した層。成功した場合は `undefined`。 */
  readonly source: FailureSource | undefined;
}

/** 呼び出しを実行し、成功か、失敗の識別子と層かを返す。例外は送出しない。 */
async function observe(
  sdk: VaultSdk,
  action: () => Promise<unknown>,
): Promise<Observation> {
  try {
    await action();
  } catch (error) {
    const failure = classifyFailure(sdk, error);
    return {
      code: failure.code,
      message: failure.message,
      source: failure.source,
    };
  }
  return { code: SUCCEEDED, message: '', source: undefined };
}

/** 観測から手順を作る。 */
function toStep(
  stage: string,
  operation: string,
  expect: ProbeStep['expect'],
  observed: Observation,
  elapsedMs?: number,
): ProbeStep {
  return {
    stage,
    operation,
    expect,
    code: observed.code,
    source: observed.source,
    ...(elapsedMs === undefined ? {} : { elapsedMs }),
  };
}

/** `setTimeout` で待つ。 */
const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** セッションを開いて本体を実行し、結果によらず施錠する。施錠の失敗は無視する。 */
async function withSession<T>(
  env: ApiAttackEnv,
  options: OpenVaultOptions,
  body: (_session: VaultSession) => Promise<T>,
): Promise<T> {
  const session = await env.client.openVault(
    new Uint8Array(env.vault),
    options,
  );
  try {
    return await body(session);
  } finally {
    await session.lock().catch(() => undefined);
  }
}

/**
 * パスワードを知っている試験用の Vault を作る。リカバリーコードは使わずに捨てる。
 *
 * @param client 読み込んだクライアント。
 * @returns Vault のバイト列。パスワードは {@link SANDBOX_PASSWORD}。
 */
export async function createSandboxVault(
  client: VaultClient,
): Promise<Uint8Array> {
  const created = await client.createVault(secret(SANDBOX_PASSWORD), () => {});
  return created.vault;
}

/** 失敗の種類 1 つ分の呼び出し。 */
interface FailureProbe {
  readonly id: string;
  readonly label: string;
  /** 施錠中のセッションに、失敗するはずの解錠を試す。 */
  run(_session: VaultSession): Promise<void>;
}

/** 認証の失敗の種類。どれも、施錠中のセッションの解錠として失敗する。 */
export const FAILURE_PROBES: readonly FailureProbe[] = [
  {
    id: 'wrongPassword',
    label: '誤ったパスワード',
    run: (session) => session.unlockWithPassword(secret('wrong-password')),
  },
  {
    id: 'rejectedPassword',
    label: '制御文字を含むパスワード (正準化で拒否される形)',
    run: (session) => session.unlockWithPassword(secret('a\u0000b')),
  },
  {
    id: 'wrongRecoveryCode',
    label: '形式が正しくないリカバリーコード(鍵導出の前に拒否される形)',
    run: (session) =>
      session.unlockWithRecoveryCode(
        secret('AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA'),
      ),
  },
  {
    id: 'prfOutput',
    label: 'PRF の出力 (この Vault に Slot 1 は無い)',
    run: (session) => session.unlockWithPrf(new Uint8Array(32).fill(7)),
  },
];

/**
 * 認証の失敗を、種類ごとに繰り返し、失敗の識別子と所要時間を集める。
 *
 * 1 つの施錠中のセッションに、種類を順に回しながら試す (種類ごとにまとめない)。時間の揺らぎが、特定の種類に偏らないためである。
 * 最初の {@link WARM_UP_ROUNDS} 周は、標本に含めない。
 *
 * @param env SDK と試験用の Vault。
 * @param rounds 記録する周の数。
 * @param hooks 中止の判定と時計。
 * @returns 種類ごとの試行。中止した場合は、そこまでの試行。
 * @throws {Error} セッションを開けない場合。
 */
export async function measureFailures(
  env: ApiAttackEnv,
  rounds: number,
  hooks: ScenarioHooks,
): Promise<readonly FailureKind[]> {
  const now = hooks.now ?? (() => performance.now());
  const collected = new Map<string, FailedAttempt[]>(
    FAILURE_PROBES.map((probe) => [probe.id, []]),
  );
  await withSession(env, {}, async (session) => {
    for (let round = -WARM_UP_ROUNDS; round < rounds; round += 1) {
      for (const probe of FAILURE_PROBES) {
        if (hooks.isCancelled()) {
          return;
        }
        const started = now();
        const observed = await observe(env.sdk, () => probe.run(session));
        const elapsedMs = now() - started;
        if (round >= 0) {
          collected.get(probe.id)?.push({
            code: observed.code,
            message: observed.message,
            elapsedMs,
          });
        }
      }
    }
  });
  return FAILURE_PROBES.map((probe) => ({
    id: probe.id,
    label: probe.label,
    attempts: collected.get(probe.id) ?? [],
  }));
}

/** 試験の結果。 */
export interface ProbeRun {
  /** 試した順の手順。 */
  readonly steps: readonly ProbeStep[];
  /** 使った期限と再認証の設定。期限を使わない筋書きでは `undefined`。 */
  readonly settings: LimitSettings | undefined;
  /** `onLocked` で通知された施錠。通知が無かった場合は `undefined`。 */
  readonly notice: LockNotice | undefined;
}

/** `onLocked` の通知。 */
export interface LockNotice {
  readonly reason: LockReason;
  /** 筋書きの起点から、通知までの時間 (ミリ秒)。起点は、筋書きごとの `notice` の説明に書く。 */
  readonly afterMs: number;
}

/**
 * 施錠中と破棄後のセッションに、操作を呼び出す。
 *
 * 施錠中のセッションの操作は、Wasm のハンドル表が状態の誤りで拒否する。
 * `lock()` で破棄した後の操作は、Worker が停止しているため、SDK の JS が `closed` で拒否する。
 * 後者は Wasm のハンドル表には届かない。
 *
 * @param env SDK と試験用の Vault。
 * @returns 手順。`notice` と `settings` は無い。
 * @throws {Error} セッションを開けない場合と、試験用のパスワードで解錠できない場合。
 */
export async function probeHandles(env: ApiAttackEnv): Promise<ProbeRun> {
  const steps: ProbeStep[] = [];
  const session = await env.client.openVault(new Uint8Array(env.vault));
  try {
    /** 同じ操作の組を呼び、手順に加える。 */
    const callOperations = async (
      stage: string,
      operations: ReadonlyArray<readonly [string, () => Promise<unknown>]>,
    ): Promise<void> => {
      for (const [operation, action] of operations) {
        steps.push(
          toStep(stage, operation, 'rejected', await observe(env.sdk, action)),
        );
      }
    };
    const protectedOperations = (): ReadonlyArray<
      readonly [string, () => Promise<unknown>]
    > => [
      ['listEntries()', () => session.listEntries()],
      [
        'upsertEntry({ title })',
        () => session.upsertEntry({ title: secret('x') }),
      ],
      ['seal(epoch)', () => session.seal(session.metadata.epoch)],
      [
        'reauthWithPassword(正しいパスワード)',
        () => session.reauthWithPassword(secret(SANDBOX_PASSWORD)),
      ],
      [
        'changePassword(新しいパスワード)',
        () => session.changePassword(secret('new-password')),
      ],
    ];

    await callOperations('施錠中 (解錠の前)', protectedOperations());

    await session.unlockWithPassword(secret(SANDBOX_PASSWORD));
    await callOperations('解錠中', [
      [
        'unlockWithPassword(正しいパスワード) をもう一度',
        () => session.unlockWithPassword(secret(SANDBOX_PASSWORD)),
      ],
    ]);

    steps.push(
      toStep(
        '施錠',
        'lock()',
        'accepted',
        await observe(env.sdk, () => session.lock()),
      ),
    );
    await callOperations('破棄後 (lock() の後)', [
      ...protectedOperations(),
      [
        'unlockWithPassword(正しいパスワード)',
        () => session.unlockWithPassword(secret(SANDBOX_PASSWORD)),
      ],
    ]);
    steps.push(
      toStep(
        '破棄後 (lock() の後)',
        'lock() をもう一度',
        'accepted',
        await observe(env.sdk, () => session.lock()),
      ),
    );
  } finally {
    await session.lock().catch(() => undefined);
  }
  return { steps, settings: undefined, notice: undefined };
}

/** 特権操作の許可を、`removePrfSlot` で確かめる。Slot 1 が無い Vault では、許可されても Vault は変わらない。 */
const PRIVILEGED_PROBE = 'removePrfSlot()';

/**
 * 再認証の無い特権操作と、再認証の有効期間の経過を試す。
 *
 * 解錠済みのセッションを手にした攻撃者として、マスターパスワードの変更、Slot 1 の追加と削除を、再認証せずに呼ぶ。
 * 続けて、誤ったパスワードでの再認証、正しいパスワードでの再認証、有効期間の経過を試す。
 * 有効期間の経過は、拒否されるまで {@link POLL_INTERVAL_MS} ごとに呼び直し、再認証からの時間を記録する。
 *
 * @param env SDK と試験用の Vault。
 * @param settings 期限と再認証の設定。無操作の期限は、この試験では使わない。
 * @param hooks 中止の判定と時計。
 * @returns 手順と、使った設定。
 * @throws {Error} セッションを開けない場合と、試験用のパスワードで解錠できない場合。
 */
export async function probePrivileged(
  env: ApiAttackEnv,
  settings: LimitSettings,
  hooks: ScenarioHooks,
): Promise<ProbeRun> {
  const now = hooks.now ?? (() => performance.now());
  const sleep = hooks.sleep ?? defaultSleep;
  const steps: ProbeStep[] = [];
  await withSession(
    env,
    {
      idleLimitMs: NEVER_MS,
      reauthWindowMs: settings.reauthWindowMs,
      maxReauthFailures: NEVER_COUNT,
    },
    async (session) => {
      await session.unlockWithPassword(secret(SANDBOX_PASSWORD));
      const record = async (
        stage: string,
        operation: string,
        expect: ProbeStep['expect'],
        action: () => Promise<unknown>,
      ): Promise<void> => {
        steps.push(
          toStep(stage, operation, expect, await observe(env.sdk, action)),
        );
      };
      const removePrfSlot = (): Promise<void> => session.removePrfSlot();

      const before = '再認証の前';
      await record(before, 'changePassword(新しいパスワード)', 'rejected', () =>
        session.changePassword(secret('new-password')),
      );
      await record(before, 'addPrfSlot(出力, salt)', 'rejected', () =>
        session.addPrfSlot(new Uint8Array(32).fill(7), new Uint8Array(32)),
      );
      await record(before, PRIVILEGED_PROBE, 'rejected', removePrfSlot);

      const wrong = '誤ったパスワードで再認証';
      await record(
        wrong,
        'reauthWithPassword(誤ったパスワード)',
        'rejected',
        () => session.reauthWithPassword(secret('wrong-password')),
      );
      await record(wrong, PRIVILEGED_PROBE, 'rejected', removePrfSlot);

      const right = '正しいパスワードで再認証';
      await record(
        right,
        'reauthWithPassword(正しいパスワード)',
        'accepted',
        () => session.reauthWithPassword(secret(SANDBOX_PASSWORD)),
      );
      const reauthenticatedAt = now();
      await record(right, PRIVILEGED_PROBE, 'accepted', removePrfSlot);

      const expired = '有効期間の経過後';
      const deadline = settings.reauthWindowMs + WAIT_SLACK_MS;
      let observed: Observation = {
        code: SUCCEEDED,
        message: '',
        source: undefined,
      };
      let elapsedMs = 0;
      let polled = false;
      while (!hooks.isCancelled()) {
        await sleep(POLL_INTERVAL_MS);
        observed = await observe(env.sdk, removePrfSlot);
        elapsedMs = now() - reauthenticatedAt;
        polled = true;
        if (observed.code !== SUCCEEDED || elapsedMs >= deadline) {
          break;
        }
      }
      // 1 度も確かめずに中止した場合は、確かめていない結果を手順に入れない。
      if (polled) {
        steps.push(
          toStep(expired, PRIVILEGED_PROBE, 'rejected', observed, elapsedMs),
        );
      }
    },
  );
  return { steps, settings, notice: undefined };
}

/**
 * 再認証の連続失敗で施錠するかを試す。
 *
 * 解錠済みのセッションに、誤ったパスワードでの再認証を上限の回数だけ続け、上限に達した後の呼び出しを試す。
 * `notice` の起点は、最初の誤った再認証の直前である。
 *
 * @param env SDK と試験用の Vault。
 * @param settings 期限と再認証の設定。無操作の期限は、この試験では使わない。
 * @param hooks 中止の判定と時計。
 * @returns 手順と、使った設定と、施錠の通知。
 * @throws {Error} セッションを開けない場合と、試験用のパスワードで解錠できない場合。
 */
export async function probeFailureLimit(
  env: ApiAttackEnv,
  settings: LimitSettings,
  hooks: ScenarioHooks,
): Promise<ProbeRun> {
  const now = hooks.now ?? (() => performance.now());
  const steps: ProbeStep[] = [];
  const noticed: { value?: LockNotice } = {};
  let started = now();
  await withSession(
    env,
    {
      idleLimitMs: NEVER_MS,
      reauthWindowMs: settings.reauthWindowMs,
      maxReauthFailures: settings.maxReauthFailures,
      onLocked: (reason) => {
        noticed.value ??= { reason, afterMs: now() - started };
      },
    },
    async (session) => {
      await session.unlockWithPassword(secret(SANDBOX_PASSWORD));
      started = now();
      const failures = `誤った再認証の連続 (上限 ${settings.maxReauthFailures} 回)`;
      for (let count = 1; count <= settings.maxReauthFailures; count += 1) {
        if (hooks.isCancelled()) {
          return;
        }
        steps.push(
          toStep(
            failures,
            `${count} 回目: reauthWithPassword(誤ったパスワード)`,
            'rejected',
            await observe(env.sdk, () =>
              session.reauthWithPassword(secret('wrong-password')),
            ),
          ),
        );
      }
      const after = '上限に達した後';
      steps.push(
        toStep(
          after,
          'reauthWithPassword(正しいパスワード)',
          'rejected',
          await observe(env.sdk, () =>
            session.reauthWithPassword(secret(SANDBOX_PASSWORD)),
          ),
        ),
        toStep(
          after,
          'listEntries()',
          'rejected',
          await observe(env.sdk, () => session.listEntries()),
        ),
      );
    },
  );
  return { steps, settings, notice: noticed.value };
}

/**
 * 無操作の期限で施錠するかを試す。
 *
 * 解錠済みのセッションを、何も操作せずに待ち、`onLocked` の通知を {@link NOTICE_POLL_INTERVAL_MS} ごとに確かめる。
 * 通知か、期限に {@link WAIT_SLACK_MS} を足した時間で待つのをやめ、その後の呼び出しを試す。
 * `notice` の起点は、解錠の完了である。
 *
 * @param env SDK と試験用の Vault。
 * @param settings 期限と再認証の設定。
 * @param hooks 中止の判定と時計。
 * @returns 手順と、使った設定と、施錠の通知。
 * @throws {Error} セッションを開けない場合と、試験用のパスワードで解錠できない場合。
 */
export async function probeIdleLimit(
  env: ApiAttackEnv,
  settings: LimitSettings,
  hooks: ScenarioHooks,
): Promise<ProbeRun> {
  const now = hooks.now ?? (() => performance.now());
  const sleep = hooks.sleep ?? defaultSleep;
  const steps: ProbeStep[] = [];
  const noticed: { value?: LockNotice } = {};
  let started = now();
  await withSession(
    env,
    {
      idleLimitMs: settings.idleLimitMs,
      reauthWindowMs: settings.reauthWindowMs,
      maxReauthFailures: NEVER_COUNT,
      onLocked: (reason) => {
        noticed.value ??= { reason, afterMs: now() - started };
      },
    },
    async (session) => {
      await session.unlockWithPassword(secret(SANDBOX_PASSWORD));
      started = now();
      const deadline = settings.idleLimitMs + WAIT_SLACK_MS;
      while (
        noticed.value === undefined &&
        now() - started < deadline &&
        !hooks.isCancelled()
      ) {
        await sleep(NOTICE_POLL_INTERVAL_MS);
      }
      const after = '無操作の期限の後';
      steps.push(
        toStep(
          after,
          'listEntries()',
          'rejected',
          await observe(env.sdk, () => session.listEntries()),
        ),
        toStep(
          after,
          'reauthWithPassword(正しいパスワード)',
          'rejected',
          await observe(env.sdk, () =>
            session.reauthWithPassword(secret(SANDBOX_PASSWORD)),
          ),
        ),
      );
    },
  );
  return { steps, settings, notice: noticed.value };
}
