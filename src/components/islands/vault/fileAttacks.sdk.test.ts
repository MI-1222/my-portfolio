/**
 * 攻撃者のパネル L1 の攻撃を、配布物の SDK と Wasm で実際に行うテスト。
 *
 * ページと同じ配布物 (`public/demos/`) の `index.js` と `vault.wasm` を、
 * SDK の Node の入口 (`node.js`) と Worker (`worker_threads`) で動かす。
 * ページは、ブラウザの Worker (`session-worker.js`) と、URL と SRI のハッシュで読み込むため、
 * その経路はここでは通らない。SRI のハッシュと `vault.wasm` の一致だけを、別に確かめる。
 * 画面の判定のバッジが前提にする SDK の振る舞いを確かめる。
 * 期待値は、fidelogic-vault の仕様 (フォーマット v1、SDK の組み込みの手引き、保証の範囲) と、
 * SDK の doc の記述から決める。
 * 利用者のパネルの解錠 (`tryUnlock`) は、フックを対象外としたため、同じ順の呼び出しをテストの中に書く。
 */
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ARGON2_DEFAULT_MEMORY_KIB, ARGON2_MEMORY_LABEL } from './argon2Load';
import {
  flipLowestBit,
  listTamperTargets,
  locatePlaintext,
  olderSnapshots,
  readVisibleStructure,
  type FileSnapshot,
  type TamperTargetId,
} from './fileAttacks';
import {
  BUILT_IN_CANDIDATES,
  tryCandidates,
  type CandidateTrialHooks,
  type DictionaryAttempt,
} from './dictionaryAttack';
import { describeVaultLayout } from './vaultLayout';
import {
  describeFailure,
  VAULT_SDK_BASE_PATH,
  type VaultClient,
  type VaultSdk,
  type VaultSession,
} from './vaultSdk';

/** 配布物のディレクトリ。 */
const SDK_DIRECTORY = new URL(
  `../../../../public${VAULT_SDK_BASE_PATH}`,
  import.meta.url,
);

/** Node で SDK を読み込む口。ブラウザ向けの `VaultSdk` の `load` と、引数の形が違う。 */
interface NodeClientLoader {
  load(
    _source: { readonly module: WebAssembly.Module },
    _options: { readonly createWorker: unknown },
  ): Promise<VaultClient>;
}

const PASSWORD = 'correct horse battery';
/** 保存するエントリ。値は、偶然の一致が起きないよう 12 バイト以上にする。 */
const ENTRIES = [
  {
    title: 'secret-title-xyz',
    username: 'alice-search',
    password: 'p@ss-word-123',
  },
  {
    title: 'second-entry-title',
    username: 'bob-the-user',
    password: 'another-pass-456',
  },
] as const;

const encoder = new TextEncoder();
/** 秘密を UTF-8 にする。SDK は渡した配列をゼロで上書きするため、呼び出しごとに新しく作る。 */
const secret = (text: string): Uint8Array => encoder.encode(text);

/** 1 回の解錠の結果。成功した場合は、開いたファイルの世代とエントリの件数を持つ。 */
type UnlockResult =
  | {
      readonly succeeded: true;
      readonly epoch: bigint;
      readonly entryCount: number;
    }
  | { readonly succeeded: false; readonly code: string };

let sdk: VaultSdk;
let client: VaultClient;
/** 作成時に受け取ったリカバリーコードの複製。 */
let recoveryCode: Uint8Array;
/** 作成と保存で保管したファイル。世代 1 (エントリ 0 件)、2 (1 件)、3 (2 件) の順である。 */
const files: FileSnapshot[] = [];

/** 保管したファイルを、世代で取り出す。 */
function fileOf(epoch: bigint): Uint8Array {
  const found = files.find((file) => file.epoch === epoch);
  if (!found) {
    throw new Error(`世代 ${epoch} のファイルがありません。`);
  }
  return found.bytes;
}

/**
 * ファイルを開いて解錠し、エントリの件数を数えてから施錠する。利用者のパネルの解錠と同じ順である。
 *
 * @param bytes 開くファイル。複製を渡す。
 * @param method 解錠に使う秘密の種類。
 */
async function tryUnlock(
  bytes: Uint8Array,
  method: 'password' | 'recoveryCode' = 'password',
): Promise<UnlockResult> {
  let session: VaultSession | undefined;
  try {
    session = await client.openVault(new Uint8Array(bytes));
    if (method === 'password') {
      await session.unlockWithPassword(secret(PASSWORD));
    } else {
      await session.unlockWithRecoveryCode(recoveryCode.slice());
    }
    return {
      succeeded: true,
      epoch: session.metadata.epoch,
      entryCount: (await session.listEntries()).length,
    };
  } catch (error) {
    return { succeeded: false, code: describeFailure(sdk, error).code };
  } finally {
    await session?.lock();
  }
}

/** 呼び出しが失敗した場合の、SDK のエラーの識別子。成功した場合は `succeeded` を返す。 */
async function failureCode(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
  } catch (error) {
    return describeFailure(sdk, error).code;
  }
  return 'succeeded';
}

before(async () => {
  sdk = (await import(new URL('index.js', SDK_DIRECTORY).href)) as VaultSdk;
  const { createNodeWorker } = (await import(
    new URL('node.js', SDK_DIRECTORY).href
  )) as { createNodeWorker: unknown };
  const module = await WebAssembly.compile(
    await readFile(new URL('vault.wasm', SDK_DIRECTORY)),
  );
  const loader = sdk.VaultClient as unknown as NodeClientLoader;
  client = await loader.load({ module }, { createWorker: createNodeWorker });

  const created = await client.createVault(secret(PASSWORD), (code) => {
    recoveryCode = code.slice();
  });
  files.push({ bytes: created.vault, epoch: created.metadata.epoch });

  const session = await client.openVault(new Uint8Array(created.vault));
  try {
    await session.unlockWithPassword(secret(PASSWORD));
    let epoch = created.metadata.epoch;
    for (const entry of ENTRIES) {
      await session.upsertEntry({
        title: secret(entry.title),
        username: secret(entry.username),
        password: secret(entry.password),
      });
      const sealed = await session.seal(epoch);
      epoch = sealed.metadata.epoch;
      files.push({ bytes: sealed.vault, epoch });
    }
  } finally {
    await session.lock();
  }
});

describe('配布物', () => {
  test('integrity.json の SRI のハッシュと SHA-256 が、vault.wasm と一致する', async () => {
    const wasm = await readFile(new URL('vault.wasm', SDK_DIRECTORY));
    const manifest = JSON.parse(
      await readFile(new URL('integrity.json', SDK_DIRECTORY), 'utf8'),
    ) as { 'vault.wasm': { sha256: string; integrity: string } };
    assert.equal(
      manifest['vault.wasm'].integrity,
      `sha384-${createHash('sha384').update(wasm).digest('base64')}`,
    );
    assert.equal(
      manifest['vault.wasm'].sha256,
      createHash('sha256').update(wasm).digest('hex'),
    );
  });
});

describe('作成と保存', () => {
  test('作成した Vault のヘッダーは、version 1、suite_id 1、世代 1 である', () => {
    const metadata = sdk.readVaultMetadata(fileOf(1n));
    assert.equal(metadata.version, 1);
    assert.equal(metadata.suiteId, 1);
    assert.equal(metadata.epoch, 1n);
  });

  test('保存のたびに、世代が 1 つ進む', () => {
    assert.deepEqual(
      files.map((file) => file.epoch),
      [1n, 2n, 3n],
    );
    for (const file of files) {
      assert.equal(sdk.readVaultMetadata(file.bytes).epoch, file.epoch);
    }
  });

  test('パスワードとリカバリーコードのどちらでも解錠でき、エントリの件数が保存した数と一致する', async () => {
    const expected = { succeeded: true, epoch: 3n, entryCount: 2 };
    assert.deepEqual(await tryUnlock(fileOf(3n), 'password'), expected);
    assert.deepEqual(await tryUnlock(fileOf(3n), 'recoveryCode'), expected);
  });

  test('解錠すると、保存したエントリのタイトルとユーザー名を読め、パスワードを持つことが分かる', async () => {
    const decoder = new TextDecoder();
    const session = await client.openVault(new Uint8Array(fileOf(3n)));
    try {
      await session.unlockWithPassword(secret(PASSWORD));
      const read = (await session.listEntries()).map((summary) => ({
        title: summary.title && decoder.decode(summary.title),
        username: summary.username && decoder.decode(summary.username),
        hasPassword: summary.secretFields.password,
      }));
      const byTitle = (
        left: { title?: string },
        right: { title?: string },
      ): number => (left.title ?? '').localeCompare(right.title ?? '');
      assert.deepEqual(
        read.sort(byTitle),
        ENTRIES.map((entry) => ({
          title: entry.title,
          username: entry.username,
          hasPassword: true,
        })).sort(byTitle),
      );
    } finally {
      await session.lock();
    }
  });

  test('誤ったパスワードの解錠は authenticationFailed で失敗する', async () => {
    const session = await client.openVault(new Uint8Array(fileOf(3n)));
    try {
      const code = await failureCode(() =>
        session.unlockWithPassword(secret('wrong password')),
      );
      assert.equal(code, 'authenticationFailed');
    } finally {
      await session.lock();
    }
  });

  test('1 文字違うリカバリーコードの解錠は authenticationFailed で失敗する', async () => {
    const wrongCode = recoveryCode.slice();
    // 先頭の文字を、コードの中にある別の英数字に替え、使われる文字の範囲に収める。
    const isAlphanumeric = (byte: number): boolean =>
      /^[0-9A-Za-z]$/.test(String.fromCharCode(byte));
    const replacement = wrongCode.find(
      (byte) => byte !== wrongCode[0] && isAlphanumeric(byte),
    );
    assert.ok(replacement !== undefined);
    wrongCode[0] = replacement;
    const session = await client.openVault(new Uint8Array(fileOf(3n)));
    try {
      assert.equal(
        await failureCode(() => session.unlockWithRecoveryCode(wrongCode)),
        'authenticationFailed',
      );
    } finally {
      await session.lock();
    }
  });
});

describe('平文の探索', () => {
  test('ヘッダーの magic は、平文でファイルの先頭のヘッダーの区間にある', () => {
    for (const file of files) {
      assert.deepEqual(locatePlaintext(file.bytes, secret('FVAU'))[0], {
        offset: 0,
        region: 'ヘッダー',
      });
    }
  });

  test('エントリの値とパスワードは、どの世代のファイルにも平文で現れない', () => {
    const values = [
      PASSWORD,
      ...ENTRIES.flatMap((entry) => [
        entry.title,
        entry.username,
        entry.password,
      ]),
    ];
    for (const file of files) {
      for (const value of values) {
        assert.deepEqual(
          locatePlaintext(file.bytes, secret(value)),
          [],
          `世代 ${file.epoch} の ${value}`,
        );
      }
    }
  });
});

describe('メタデータの読み取り', () => {
  test('秘密なしで、スロットと Argon2id のパラメータを読める (Wasm の既定値)', () => {
    const structure = readVisibleStructure(fileOf(3n));
    assert.equal(structure.complete, true);
    assert.deepEqual(
      structure.slots.map((slot) => slot.slotId),
      [0, 2],
    );
    assert.deepEqual(structure.argon2, {
      mCost: 47104,
      tCost: 1,
      pCost: 1,
    });
  });

  test('負荷の注記の Argon2id のメモリの量が、実物のファイルの m_cost と一致する', () => {
    const structure = readVisibleStructure(fileOf(3n));
    assert.equal(structure.argon2?.mCost, ARGON2_DEFAULT_MEMORY_KIB);
    assert.equal(ARGON2_MEMORY_LABEL, '約 46 MiB');
  });

  test('実物のファイルを区間に分けると、先頭の tag 1 がマニフェスト、残りがエントリのチャンクになる', () => {
    const layout = describeVaultLayout(fileOf(3n));
    assert.equal(layout.error, undefined);
    assert.deepEqual(
      layout.segments
        .filter((segment) => segment.role === 'frame')
        .map((segment) => segment.kind),
      [
        'header',
        'slotCount',
        'slot0',
        'slot2',
        'recordCount',
        'manifest',
        'entry',
        'entry',
      ],
    );
  });

  test('エントリを足すと、レコードの数とファイルの長さが増える。各レコードの長さは 255 のまま', () => {
    const structures = files.map((file) => readVisibleStructure(file.bytes));
    for (let index = 1; index < structures.length; index += 1) {
      const previous = structures[index - 1];
      const current = structures[index];
      assert.ok(
        current.recordLengths.length > previous.recordLengths.length,
        `世代 ${index + 1} のレコードの数`,
      );
      assert.ok(
        current.fileLength > previous.fileLength,
        `世代 ${index + 1} のファイルの長さ`,
      );
    }
    for (const structure of structures) {
      assert.ok(structure.recordLengths.every((length) => length === 255));
    }
  });
});

describe('1 バイトの改ざん', () => {
  /** 区間ごとの、パスワードでの解錠の失敗の識別子。 */
  const EXPECTED_CODES: Record<TamperTargetId, string> = {
    magic: 'executionFailed',
    version: 'unsupportedVersion',
    epoch: 'authenticationFailed',
    slot0Tag: 'authenticationFailed',
    slot2Tag: 'authenticationFailed',
    manifestTag: 'authenticationFailed',
    entryTag: 'authenticationFailed',
  };

  test('エントリのあるファイルでは、7 つの区間すべてが候補になる', () => {
    assert.deepEqual(
      listTamperTargets(fileOf(3n)).map((target) => target.id),
      Object.keys(EXPECTED_CODES),
    );
  });

  test('どの区間を改ざんしても、正しいパスワードの解錠は失敗する', async () => {
    const bytes = fileOf(3n);
    for (const target of listTamperTargets(bytes)) {
      const result = await tryUnlock(flipLowestBit(bytes, target.offset));
      assert.deepEqual(
        result,
        { succeeded: false, code: EXPECTED_CODES[target.id] },
        target.id,
      );
    }
  });

  test('スロットの認証タグの改ざんは、リカバリーコードの解錠でも拒否される', async () => {
    const bytes = fileOf(3n);
    for (const target of listTamperTargets(bytes)) {
      if (target.id !== 'slot0Tag' && target.id !== 'slot2Tag') {
        continue;
      }
      const result = await tryUnlock(
        flipLowestBit(bytes, target.offset),
        'recoveryCode',
      );
      assert.deepEqual(
        result,
        { succeeded: false, code: 'authenticationFailed' },
        target.id,
      );
    }
  });

  test('magic を壊したファイルは、ヘッダーを読めず RangeError になる。version は調べない', () => {
    const bytes = fileOf(3n);
    const offsetOf = (id: TamperTargetId): number => {
      const found = listTamperTargets(bytes).find((target) => target.id === id);
      if (!found) {
        throw new Error(`改ざんの候補に ${id} がありません。`);
      }
      return found.offset;
    };
    assert.throws(
      () => sdk.readVaultMetadata(flipLowestBit(bytes, offsetOf('magic'))),
      RangeError,
    );
    assert.equal(
      sdk.readVaultMetadata(flipLowestBit(bytes, offsetOf('version'))).epoch,
      3n,
    );
  });
});

describe('巻き戻し', () => {
  test('古い世代のファイルに置き換えると、正しいパスワードで解錠でき、検知されない', async () => {
    assert.deepEqual(
      olderSnapshots(files, 3n).map((file) => file.epoch),
      [1n, 2n],
    );
    assert.deepEqual(await tryUnlock(fileOf(1n)), {
      succeeded: true,
      epoch: 1n,
      entryCount: 0,
    });
  });

  // 画面からは起こせない経路である (書き換えは施錠中に限り、保存は保管先から読んだ世代を渡す)。
  // 解錠の後に保管先が巻き戻された場合に、SDK が保存を拒否するという保証を確かめる。
  test('SDK は、セッションの世代と違う世代を渡された保存を rollbackDetected で拒否する', async () => {
    const session = await client.openVault(new Uint8Array(fileOf(1n)));
    try {
      await session.unlockWithPassword(secret(PASSWORD));
      assert.equal(
        await failureCode(() => session.seal(3n)),
        'rollbackDetected',
      );
    } finally {
      await session.lock();
    }
  });

  test('巻き戻したファイルを保存すると、同じ世代で内容の違うファイルができる', async () => {
    const session = await client.openVault(new Uint8Array(fileOf(1n)));
    try {
      await session.unlockWithPassword(secret(PASSWORD));
      const sealed = await session.seal(1n);
      assert.equal(sealed.metadata.epoch, 2n);
      // 暗号文は nonce で毎回変わるため、バイト列の比較ではなく、解錠して読めるエントリの数で比べる。
      assert.deepEqual(await tryUnlock(sealed.vault), {
        succeeded: true,
        epoch: 2n,
        entryCount: 0,
      });
      assert.deepEqual(await tryUnlock(fileOf(2n)), {
        succeeded: true,
        epoch: 2n,
        entryCount: 1,
      });
    } finally {
      await session.lock();
    }
  });
});

describe('辞書攻撃', () => {
  /** 画面の辞書攻撃と同じく、SDK の失敗を識別して、中止せずに試す。 */
  const trialHooks = (): CandidateTrialHooks => ({
    describe: (error) => describeFailure(sdk, error),
    isCancelled: () => false,
    onAttempt: () => undefined,
  });

  /** 試行を、成功なら `succeeded`、失敗なら識別子の並びにする。 */
  const outcomesOf = (attempts: readonly DictionaryAttempt[]): string[] =>
    attempts.map((attempt) =>
      attempt.succeeded ? 'succeeded' : (attempt.code ?? ''),
    );

  test('既定の候補にあるパスワードで作った Vault は、その候補の順番で解錠される', async () => {
    const weakIndex = BUILT_IN_CANDIDATES.indexOf('letmein');
    assert.ok(weakIndex > 0);
    const weak = await client.createVault(secret('letmein'), () => undefined);
    const session = await client.openVault(new Uint8Array(weak.vault));
    try {
      const result = await tryCandidates(
        session,
        BUILT_IN_CANDIDATES,
        trialHooks(),
      );
      assert.deepEqual(outcomesOf(result.attempts), [
        ...new Array<string>(weakIndex).fill('authenticationFailed'),
        'succeeded',
      ]);
      assert.equal(result.hit?.candidate, 'letmein');
      assert.equal(result.failure, undefined);
      assert.equal((await session.listEntries()).length, 0);
    } finally {
      await session.lock();
    }
  });

  test('既定の候補に、テストのパスワードは含まれない', () => {
    assert.ok(!BUILT_IN_CANDIDATES.includes(PASSWORD));
  });

  test('1 つのセッションで誤った候補が続けて失敗しても、正しい候補で解錠できる', async () => {
    const session = await client.openVault(new Uint8Array(fileOf(3n)));
    try {
      const result = await tryCandidates(
        session,
        [...BUILT_IN_CANDIDATES, PASSWORD, 'never-tried'],
        trialHooks(),
      );
      assert.deepEqual(outcomesOf(result.attempts), [
        ...new Array<string>(BUILT_IN_CANDIDATES.length).fill(
          'authenticationFailed',
        ),
        'succeeded',
      ]);
      assert.equal(result.hit?.candidate, PASSWORD);
      assert.equal((await session.listEntries()).length, 2);
    } finally {
      await session.lock();
    }
  });

  test('既定の候補をすべて試しても解錠できなければ、攻撃を続けられる状態のまま終わる', async () => {
    const session = await client.openVault(new Uint8Array(fileOf(3n)));
    try {
      const result = await tryCandidates(
        session,
        BUILT_IN_CANDIDATES,
        trialHooks(),
      );
      assert.equal(result.attempts.length, BUILT_IN_CANDIDATES.length);
      assert.equal(result.hit, undefined);
      assert.equal(result.failure, undefined);
    } finally {
      await session.lock();
    }
  });
});
