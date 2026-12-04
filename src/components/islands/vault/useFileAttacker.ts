import { useEffect, useRef, useState } from 'preact/hooks';
import {
  findBytes,
  flipLowestBit,
  readVisibleStructure,
  type FileSnapshot,
  type TamperTarget,
  type VisibleStructure,
} from './fileAttacks';
import { describeVaultLayout } from './vaultLayout';
import type { UnlockOutcome, VaultPlayground } from './useVaultPlayground';
import {
  describeFailure,
  type VaultMetadata,
  type VaultSession,
} from './vaultSdk';

/** 辞書攻撃で、利用者が足せる候補の上限。 */
export const MAX_CUSTOM_CANDIDATES = 20;

/** 辞書攻撃の既定の候補。よく使われる弱いパスワードの例である。 */
export const BUILT_IN_CANDIDATES: readonly string[] = [
  '123456',
  'password',
  '123456789',
  'qwerty',
  '111111',
  'abc123',
  'password1',
  'iloveyou',
  'admin',
  'letmein',
  'welcome',
  'monkey',
];

/** 平文の探索の結果。 */
export interface SearchResult {
  /** 探した文字列。 */
  readonly query: string;
  /** 探した文字列の UTF-8 のバイト長。 */
  readonly queryLength: number;
  /** 一致した位置と、その位置を含む区間の名前。 */
  readonly matches: readonly {
    readonly offset: number;
    readonly region: string;
  }[];
  /** 探したファイルのバイト長。 */
  readonly fileLength: number;
}

/** メタデータの読み取りの結果。 */
export interface MetadataResult {
  /** SDK の `readVaultMetadata` の戻り値。失敗した場合は `undefined`。 */
  readonly sdkOutput: VaultMetadata | undefined;
  /** `readVaultMetadata` が投げた例外の名前とメッセージ。成功した場合は `undefined`。 */
  readonly sdkError: string | undefined;
  /** ファイルの構造から読める値。 */
  readonly structure: VisibleStructure;
}

/** 保管先の書き換え (改ざんか巻き戻し)。 */
export interface StoredOverwrite {
  readonly kind: 'tamper' | 'rollback';
  /** 書き換えの説明。 */
  readonly label: string;
  /** 書き換える前のファイル。 */
  readonly original: Uint8Array;
  /** 書き込んだファイル。 */
  readonly written: Uint8Array;
  /**
   * 書き換えが保管先に残っている間の、利用者の直近の解錠の結果。解錠していない場合は `undefined`。
   * 利用者の保存で書き換えが外れた後の解錠は、含めない。
   */
  readonly outcome: UnlockOutcome | undefined;
}

/** 辞書攻撃の 1 回の試行。 */
export interface DictionaryAttempt {
  /** 試した候補。 */
  readonly candidate: string;
  /** `unlockWithPassword` の呼び出しから決着までの時間 (ミリ秒)。 */
  readonly elapsedMs: number;
  /** 解錠に成功したか。 */
  readonly succeeded: boolean;
  /** 失敗の識別子。成功した場合は `undefined`。 */
  readonly code: string | undefined;
}

/** 辞書攻撃の経過と結果。 */
export interface DictionaryRun {
  /** 実行中か。 */
  readonly running: boolean;
  /** 試した順の試行。 */
  readonly attempts: readonly DictionaryAttempt[];
  /** 解錠に成功した場合の、読めたエントリの件数。 */
  readonly entryCount: number | undefined;
  /** 攻撃を続けられなかった失敗。 */
  readonly failure:
    { readonly message: string; readonly code: string } | undefined;
  /** 中止したか。 */
  readonly cancelled: boolean;
  /** 攻撃の対象にした、開始時の保管先のファイルのバイト長。 */
  readonly targetLength: number;
}

/** {@link useFileAttacker} の戻り値。 */
export interface FileAttacker {
  readonly search: SearchResult | undefined;
  readonly metadata: MetadataResult | undefined;
  /** 直近の保管先の書き換え。利用者が保存して保管先が変わった後も、結果の表示のために残す。 */
  readonly overwrite: StoredOverwrite | undefined;
  /** 直近の書き換えが、まだ保管先に残っているか。 */
  readonly overwriteInEffect: boolean;
  readonly dictionary: DictionaryRun | undefined;
  /** 辞書攻撃のセッションが残っているか。Vault を捨てて結果を消した後も、前の実行の後始末が済むまで真になる。 */
  readonly dictionaryBusy: boolean;
  /** 保管先のファイルから、文字列の UTF-8 のバイト列を探す。 */
  searchPlaintext(_query: string): void;
  /** 保管先のファイルのヘッダーと構造を読む。 */
  readMetadata(): void;
  /** 保管先のファイルの 1 バイトの最下位ビットを反転して、書き戻す。 */
  tamper(_target: TamperTarget): void;
  /** 持ち出した古いファイルで、保管先を置き換える。 */
  rollback(_snapshot: FileSnapshot): void;
  /** 書き換える前のファイルに戻す。 */
  restore(): void;
  /** 保管先のファイルの複製に対し、候補のパスワードを順に試す。 */
  runDictionary(_candidates: readonly string[]): Promise<void>;
  /** 実行中の辞書攻撃を、今の試行の後で止める。 */
  cancelDictionary(): void;
}

const encoder = new TextEncoder();

/**
 * 攻撃者のパネル (ファイルを持ち出した者) の状態と操作を提供するフック。
 *
 * 読む操作 (探索、メタデータ、辞書攻撃) は、保管先のファイルの複製に対して行う。
 * 書く操作 (改ざん、巻き戻し) は、利用者のパネルの保管先を書き換え、結果は利用者の解錠で確かめる。
 * 書き換えは施錠中だけ行える ({@link VaultPlayground.overwriteStored})。
 * 保管先のファイルが変わると、前のファイルを読んだ探索とメタデータの結果を消す。
 * 辞書攻撃の結果は、開始時の複製についてのものとして残し、Vault を捨てたときだけ消して止める。
 *
 * 辞書攻撃は、利用者のセッションと別に、SDK でセッションを 1 つ開く。
 * セッションは、攻撃の終了時と、アンマウント時に施錠する。
 *
 * @param playground 利用者のパネルの状態と操作。
 */
export function useFileAttacker(playground: VaultPlayground): FileAttacker {
  const { storedVault, lastUnlock } = playground;
  const [search, setSearch] = useState<SearchResult | undefined>();
  const [metadata, setMetadata] = useState<MetadataResult | undefined>();
  const [overwrite, setOverwrite] = useState<StoredOverwrite | undefined>();
  const [dictionary, setDictionary] = useState<DictionaryRun | undefined>();
  const [dictionaryBusy, setDictionaryBusy] = useState(false);

  const aliveRef = useRef(true);
  const cancelRef = useRef(false);
  const runningRef = useRef(false);
  /** 辞書攻撃の実行ごとの番号。Vault を捨てると進め、前の実行の結果を表示に反映させない。 */
  const runIdRef = useRef(0);
  const sessionRef = useRef<VaultSession | undefined>(undefined);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      cancelRef.current = true;
      void sessionRef.current?.lock().catch(() => undefined);
    };
  }, []);

  // 保管先のファイルが変わったら、前のファイルを読んだ結果 (探索、メタデータ) を消す。
  // Vault を捨てた場合は、書き換えの記録と辞書攻撃も捨て、実行中の辞書攻撃を止める。
  useEffect(() => {
    setSearch(undefined);
    setMetadata(undefined);
    if (storedVault === undefined) {
      setOverwrite(undefined);
      cancelRef.current = true;
      runIdRef.current += 1;
      setDictionary(undefined);
    }
  }, [storedVault]);

  const overwriteInEffect =
    overwrite !== undefined && storedVault === overwrite.written;

  // 書き換えが保管先に残っている間の解錠の結果だけを、書き換えの結果として残す。
  useEffect(() => {
    if (lastUnlock === undefined) {
      return;
    }
    setOverwrite((current) =>
      current && current.written === storedVault
        ? { ...current, outcome: lastUnlock }
        : current,
    );
    // 解錠の結果が届いたときだけ照合する。保存で保管先が変わったときは、結果を書き換えない。
  }, [lastUnlock]);

  const searchPlaintext = (query: string): void => {
    if (!storedVault) {
      return;
    }
    const needle = encoder.encode(query);
    const { segments } = describeVaultLayout(storedVault);
    setSearch({
      query,
      queryLength: needle.length,
      matches: findBytes(storedVault, needle).map((offset) => ({
        offset,
        region:
          segments.find(
            (segment) => segment.start <= offset && offset < segment.end,
          )?.label ?? '不明',
      })),
      fileLength: storedVault.length,
    });
  };

  const readMetadata = (): void => {
    const loaded = playground.getLoaded();
    if (!storedVault || !loaded) {
      return;
    }
    let sdkOutput: VaultMetadata | undefined;
    let sdkError: string | undefined;
    try {
      sdkOutput = loaded.sdk.readVaultMetadata(storedVault);
    } catch (error) {
      sdkError =
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : '不明な例外';
    }
    setMetadata({
      sdkOutput,
      sdkError,
      structure: readVisibleStructure(storedVault),
    });
  };

  /** 保管先を書き換え、書き換えを記録する。直前の書き換えが残っている間は行わない。 */
  const writeStored = (
    kind: StoredOverwrite['kind'],
    label: string,
    written: Uint8Array,
  ): void => {
    const original = storedVault;
    if (!original || overwriteInEffect) {
      return;
    }
    if (playground.overwriteStored(written)) {
      setOverwrite({ kind, label, original, written, outcome: undefined });
    }
  };

  const tamper = (target: TamperTarget): void => {
    if (!storedVault || target.offset >= storedVault.length) {
      return;
    }
    writeStored(
      'tamper',
      `${target.label} (オフセット ${target.offset}) の最下位ビットを反転`,
      flipLowestBit(storedVault, target.offset),
    );
  };

  const rollback = (snapshot: FileSnapshot): void => {
    writeStored(
      'rollback',
      `持ち出した世代 ${snapshot.epoch} のファイルで置き換え`,
      // 履歴の配列を保管先と共有しないよう、複製して書き込む。
      new Uint8Array(snapshot.bytes),
    );
  };

  const restore = (): void => {
    if (overwrite && overwriteInEffect) {
      if (playground.overwriteStored(overwrite.original)) {
        setOverwrite(undefined);
      }
    }
  };

  const runDictionary = async (
    candidates: readonly string[],
  ): Promise<void> => {
    const loaded = playground.getLoaded();
    if (!storedVault || !loaded || runningRef.current) {
      return;
    }
    runningRef.current = true;
    setDictionaryBusy(true);
    cancelRef.current = false;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    const targetLength = storedVault.length;
    const attempts: DictionaryAttempt[] = [];
    let entryCount: number | undefined;
    let failure: DictionaryRun['failure'];

    /** 経過を表示に反映する。アンマウント後と、Vault を捨てた後は何もしない。 */
    const publish = (running: boolean): void => {
      if (aliveRef.current && runIdRef.current === runId) {
        setDictionary({
          running,
          attempts: [...attempts],
          entryCount,
          failure,
          cancelled: cancelRef.current,
          targetLength,
        });
      }
    };

    publish(true);
    let session: VaultSession | undefined;
    try {
      // 保管先の配列を SDK に渡さないよう、複製を開く。
      session = await loaded.client.openVault(new Uint8Array(storedVault));
      sessionRef.current = session;
      for (const candidate of candidates) {
        if (cancelRef.current) {
          break;
        }
        const started = performance.now();
        try {
          await session.unlockWithPassword(encoder.encode(candidate));
        } catch (error) {
          const report = describeFailure(loaded.sdk, error);
          attempts.push({
            candidate,
            elapsedMs: performance.now() - started,
            succeeded: false,
            code: report.code,
          });
          publish(true);
          if (report.code === 'authenticationFailed') {
            continue;
          }
          // 認証の失敗以外は、セッションが使えないため止める。
          failure = report;
          break;
        }
        attempts.push({
          candidate,
          elapsedMs: performance.now() - started,
          succeeded: true,
          code: undefined,
        });
        entryCount = (await session.listEntries()).length;
        break;
      }
    } catch (error) {
      failure = describeFailure(loaded.sdk, error);
    } finally {
      sessionRef.current = undefined;
      await session?.lock().catch(() => undefined);
      runningRef.current = false;
      if (aliveRef.current) {
        setDictionaryBusy(false);
      }
      publish(false);
    }
  };

  const cancelDictionary = (): void => {
    cancelRef.current = true;
  };

  return {
    search,
    metadata,
    overwrite,
    overwriteInEffect,
    dictionary,
    dictionaryBusy,
    searchPlaintext,
    readMetadata,
    tamper,
    rollback,
    restore,
    runDictionary,
    cancelDictionary,
  };
}
