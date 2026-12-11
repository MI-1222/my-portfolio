import { useEffect, useRef, useState } from 'preact/hooks';
import {
  DictionaryRunControl,
  attackStoredCopy,
  type DictionaryAttempt,
} from './dictionaryAttack';
import {
  flipLowestBit,
  locatePlaintext,
  readMetadataResult,
  type FileSnapshot,
  type MetadataResult,
  type PlaintextMatch,
  type TamperTarget,
} from './fileAttacks';
import {
  attachUnlockOutcome,
  canOverwrite,
  isOverwriteInEffect,
  type StoredOverwrite,
} from './storedOverwrite';
import type { VaultPlayground } from './useVaultPlayground';
import { describeFailure, type VaultSession } from './vaultSdk';

/** 平文の探索の結果。 */
export interface SearchResult {
  /** 探した文字列。 */
  readonly query: string;
  /** 探した文字列の UTF-8 のバイト長。 */
  readonly queryLength: number;
  /** 一致した位置と、その位置を含む区間の名前。 */
  readonly matches: readonly PlaintextMatch[];
  /** 探したファイルのバイト長。 */
  readonly fileLength: number;
}

export type { MetadataResult } from './fileAttacks';

export type { StoredOverwrite } from './storedOverwrite';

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
  /** 辞書攻撃の実行の制御。Vault を捨てると前の実行の結果を捨て、表示に反映させない。 */
  const [control] = useState(() => new DictionaryRunControl());
  const sessionRef = useRef<VaultSession | undefined>(undefined);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      control.cancel();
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
      control.abandon();
      setDictionary(undefined);
    }
  }, [storedVault]);

  const overwriteInEffect = isOverwriteInEffect(overwrite, storedVault);

  // 書き換えが保管先に残っている間の解錠の結果だけを、書き換えの結果として残す。
  useEffect(() => {
    if (lastUnlock === undefined) {
      return;
    }
    setOverwrite((current) =>
      attachUnlockOutcome(current, storedVault, lastUnlock),
    );
    // 解錠の結果が届いたときだけ照合する。保存で保管先が変わったときは、結果を書き換えない。
  }, [lastUnlock]);

  const searchPlaintext = (query: string): void => {
    if (!storedVault) {
      return;
    }
    const needle = encoder.encode(query);
    setSearch({
      query,
      queryLength: needle.length,
      matches: locatePlaintext(storedVault, needle),
      fileLength: storedVault.length,
    });
  };

  const readMetadata = (): void => {
    const loaded = playground.getLoaded();
    if (!storedVault || !loaded) {
      return;
    }
    setMetadata(
      readMetadataResult(
        (vault) => loaded.sdk.readVaultMetadata(vault),
        storedVault,
      ),
    );
  };

  /** 保管先を書き換え、書き換えを記録する。直前の書き換えが残っている間は行わない。 */
  const writeStored = (
    kind: StoredOverwrite['kind'],
    label: string,
    written: Uint8Array,
  ): void => {
    const original = storedVault;
    if (!original || !canOverwrite(overwrite, original)) {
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
    if (!storedVault || !loaded) {
      return;
    }
    const runId = control.begin();
    if (runId === undefined) {
      return;
    }
    setDictionaryBusy(true);
    const targetLength = storedVault.length;
    const attempts: DictionaryAttempt[] = [];
    let entryCount: number | undefined;
    let failure: DictionaryRun['failure'];

    /** 経過を表示に反映する。アンマウント後と、Vault を捨てた後は何もしない。 */
    const publish = (running: boolean): void => {
      if (aliveRef.current && control.isCurrent(runId)) {
        setDictionary({
          running,
          attempts: [...attempts],
          entryCount,
          failure,
          cancelled: control.isCancelled(),
          targetLength,
        });
      }
    };

    publish(true);
    try {
      const result = await attackStoredCopy(
        loaded.client,
        storedVault,
        candidates,
        {
          describe: (error) => describeFailure(loaded.sdk, error),
          isCancelled: () => control.isCancelled(),
          onAttempt: (attempt) => {
            attempts.push(attempt);
            // 成功した試行は、エントリの件数を数えた後の結果とまとめて表示する。
            if (!attempt.succeeded) {
              publish(true);
            }
          },
          track: (session) => {
            sessionRef.current = session;
          },
        },
      );
      entryCount = result.entryCount;
      failure = result.failure;
    } finally {
      control.finish();
      if (aliveRef.current) {
        setDictionaryBusy(false);
      }
      publish(false);
    }
  };

  const cancelDictionary = (): void => {
    control.cancel();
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
