import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import ApiAttackerCards from './ApiAttackerCards';
import type { AttackId } from './assuranceMatrix';
import { ARGON2_MEMORY_LABEL } from './argon2Load';
import { AttackCard, LoadNotice, Verdict, formatMs } from './attackerParts';
import { BUILT_IN_CANDIDATES, MAX_CUSTOM_CANDIDATES } from './dictionaryAttack';
import { VAULT_FIELD_PROPS } from './fieldProps';
import {
  listTamperTargets,
  olderSnapshots,
  type FileSnapshot,
  type TamperTarget,
} from './fileAttacks';
import {
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from './panelStyles';
import MemoryScanReplay from './MemoryScanReplay';
import { scrollToHeading, type ReturnOrigin } from './panelNavigation';
import { stickyTopInset } from './stickyInset';
import { ScrollRegion } from './ScrollRegion';
import { useApiAttacker, type ApiAttacker } from './useApiAttacker';
import { useFileAttacker, type FileAttacker } from './useFileAttacker';
import type {
  UnlockMethod,
  UnlockOutcome,
  VaultPlayground,
} from './useVaultPlayground';
import type { VaultMetadata } from './vaultSdk';
import { unavailableButtonProps } from '../unavailableButton';

/** ファイルを持ち出した者の段階の説明。JSX の改行が空白になるため、文字列で持つ。 */
const FILE_ATTACKER_INTRO =
  '保管先のファイルを読み書きできる攻撃者を再現します。読む攻撃はファイルの複製に対して行い、書く攻撃は保管先を書き換えます。書き換えの結果は、利用者のパネルで解錠すると分かります。';

/** API を呼べる者の段階の説明。JSX の改行が空白になるため、文字列で持つ。 */
const API_ATTACKER_INTRO =
  'SDK の API を呼べる攻撃者を再現します。利用者の Vault には触れず、パスワードを知っている試験用の Vault を、この段階のために作って使います。パスワードを知らない攻撃者と、解錠済みのセッションを手にした攻撃者の、2 通りを試します。';

/** メモリを覗ける者の段階の説明。JSX の改行が空白になるため、文字列で持つ。 */
const MEMORY_ATTACKER_INTRO =
  'Wasm の線形メモリを覗ける攻撃者を扱います。この段階だけはブラウザ上で走査せず、事前に実行して記録したテストの出力を再生します。ブラウザ上での線形メモリの走査は、この Playground では行いません。';

/** 攻撃者のパネル全体の説明。JSX の折り返しで、半角英数字の前後の空白が落ちるため、文字列で持つ。 */
const PANEL_INTRO =
  '攻撃者の持つ力を、段階ごとに再現します。防げる攻撃も、防げない攻撃も、SDK を実際に動かして結果を示します。ただし、L3 は実行ではなく記録の再生で、L4 は箇条書きの説明です。L1〜L4の区分は、このサイトが攻撃者の力で分けたもので、fidelogic-vaultの文書の用語ではありません。';

/** ページの中とハードウェアの段階の説明。JSX の改行が空白になるため、文字列で持つ。 */
const PAGE_THREATS_INTRO =
  'ページの中と、ハードウェアに近い層の攻撃は、SDK の保証の範囲の外にあります。';

/** ページの中とハードウェアの段階の項目。fidelogic-vault の保証の範囲と組み込みの手引きに基づく (拡張機能の項目は、文書にない一般的な説明)。 */
const PAGE_THREATS: readonly string[] = [
  'XSS: ページに攻撃者のスクリプトが入ると、SDK は秘密を守れません。備えは、アプリの責任です。',
  '拡張機能、クリップボード、画面、自動入力: SDK の外に出た値は、SDK が消去できません(拡張機能はfidelogic-vaultの文書では扱っておらず、一般的な説明です)。',
  'CPU のサイドチャネル(Spectre 系、キャッシュ、電力): 保証の対象外です。Spectre系への備えには、ブラウザのプロセスの隔離と、COOP / COEP の設定があります。キャッシュや電力を含め、アプリと実行環境の対策が要ります。',
  'JIT / AOT コンパイラ、エンジンの内部 (レジスタ、スタック): 確かめていません。実行時間も保証しません。',
];

/** 平文の探索で、一覧に出す一致の上限。 */
const MAX_LISTED_MATCHES = 12;

/** `slot_id` ごとの、解錠の手段の名前。 */
const SLOT_NAMES: Readonly<Record<number, string>> = {
  0: 'マスターパスワード',
  1: 'WebAuthn PRF',
  2: 'リカバリーコード',
};

/** 改ざんの後の解錠の失敗の識別子ごとの説明。仕様と、Playground での観測に基づく。 */
const TAMPER_FAILURE_NOTES: Readonly<Record<string, string>> = {
  executionFailed:
    '秘密を使う前の、形式の検査で拒否されました。形式の誤りは、仕様上、認証の失敗と区別して伝えてよい情報です。',
  unsupportedVersion:
    '秘密を使う前の、版の検査で拒否されました。版の非対応は、仕様上、認証の失敗と区別して伝えてよい情報です。',
  authenticationFailed:
    '解錠の中の認証で拒否されました。誤った秘密と同じ失敗で、原因は区別できません。正しい秘密で解錠した場合に限り、改ざんを検知した結果と言えます。',
};

/** 解錠に使った秘密の種類の表示名。 */
const UNLOCK_METHOD_NAMES: Record<UnlockMethod, string> = {
  password: 'パスワード',
  recoveryCode: 'リカバリーコード',
};

/** `readVaultMetadata` の戻り値を、オブジェクトのリテラルの形で書く。`bigint` には `n` を付ける。 */
function formatMetadata(metadata: VaultMetadata): string {
  return `{ version: ${metadata.version}, suiteId: ${metadata.suiteId}, epoch: ${metadata.epoch}n }`;
}

/** 数値の中央値。空の場合は `undefined`。 */
function median(values: readonly number[]): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

interface CardProps {
  readonly playground: VaultPlayground;
  readonly attacker: FileAttacker;
}

/** 書き込みの攻撃のカードの題名。戻るリンクの文言にも使う。 */
const WRITE_CARD_TITLES = {
  tamper: '1 バイトの改ざん',
  rollback: '巻き戻し',
} as const;

/** 書き込みの攻撃のカードの見出しの `id`。利用者のパネルから戻る先になる。 */
const WRITE_CARD_HEADING_IDS = {
  tamper: 'attack-tamper-heading',
  rollback: 'attack-rollback-heading',
} as const;

/** 書き込みの攻撃のカードの引数。利用者のパネルへ移るための処理を加える。 */
interface WriteCardProps extends CardProps {
  /** 利用者のパネルへ移る。移る前の場所を渡して、戻るリンクに使う。 */
  readonly onGoToUserPanel: (origin: ReturnOrigin) => void;
}

/** 平文の探索のカード。 */
function SearchCard({ attacker }: CardProps): JSX.Element {
  const { search } = attacker;

  const handleSubmit = (event: Event): void => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const input = form.elements.namedItem('query');
    if (input instanceof HTMLInputElement && input.value !== '') {
      attacker.searchPlaintext(input.value);
    }
  };

  return (
    <AttackCard
      title="平文の探索"
      ranAttacks={search ? ['search'] : []}
      access="読む"
      description="ファイルのバイト列から、文字列の UTF-8 のバイト列を探します。追加したエントリのタイトルやユーザー名を探してみてください。"
    >
      <form class="flex flex-wrap gap-2" onSubmit={handleSubmit}>
        <input
          {...VAULT_FIELD_PROPS}
          name="query"
          type="text"
          required
          aria-label="探す文字列"
          placeholder="探す文字列"
          class={`${INPUT_CLASS} min-w-0 flex-1`}
        />
        <button type="submit" class={PRIMARY_BUTTON_CLASS}>
          探す
        </button>
        <button
          type="button"
          onClick={() => attacker.searchPlaintext('FVAU')}
          class={SECONDARY_BUTTON_CLASS}
        >
          対照: FVAU
        </button>
      </form>
      <p class="font-sans text-[11px] text-text-muted max-sm:text-xs">
        FVAU はヘッダーの magic
        で、平文で書かれています。探索が働くことの対照に使えます。
      </p>

      {search && (
        <div class="space-y-2">
          <p class="font-mono text-xs break-all text-text-primary">
            「{search.query}」({search.queryLength} バイト) を{' '}
            {search.fileLength} バイトから探索: {search.matches.length} 件
          </p>
          {search.matches.length > 0 && (
            <ul class="max-h-32 space-y-0.5 overflow-auto font-mono text-[11px] text-text-secondary max-sm:text-xs">
              {search.matches.slice(0, MAX_LISTED_MATCHES).map((match) => (
                <li key={match.offset}>
                  オフセット {match.offset} ({match.region})
                </li>
              ))}
              {search.matches.length > MAX_LISTED_MATCHES && (
                <li class="text-text-muted">
                  ほか {search.matches.length - MAX_LISTED_MATCHES} 件
                </li>
              )}
            </ul>
          )}
          {search.matches.length === 0 ? (
            <Verdict
              tone="pending"
              label="見つからない"
              basis="追加したエントリの値を探した場合は、平文がファイルに残っていないことを示します (エントリは Wasm が暗号化して書きます)。ファイルに無い文字列を探しても同じ結果になります。なお、docs/assurance-scope.md の表には、ファイルの機密性という独立した項目はありません。"
            />
          ) : (
            <Verdict
              tone="pending"
              label="一致あり"
              basis="ヘッダー、スロットとレコードの枠、未知のレコードは平文で書かれます。短い文字列は、暗号文との偶然の一致も起きます。一致した区間で確かめてください。"
            />
          )}
        </div>
      )}
    </AttackCard>
  );
}

/** メタデータの読み取りのカード。 */
function MetadataCard({ playground, attacker }: CardProps): JSX.Element {
  const { metadata } = attacker;
  const loaded = playground.phase !== 'loading';
  const structure = metadata?.structure;

  return (
    <AttackCard
      title="メタデータの読み取り"
      ranAttacks={metadata ? ['metadata'] : []}
      access="読む"
      description="SDK の readVaultMetadata と、ファイルの構造から、復号せずに読める値を集めます。"
    >
      <button
        type="button"
        {...unavailableButtonProps(!loaded, attacker.readMetadata)}
        class={PRIMARY_BUTTON_CLASS}
      >
        読み取る
      </button>

      {metadata && structure && (
        <div class="space-y-3">
          <div class="space-y-1">
            <p class="font-mono text-[11px] text-text-muted max-sm:text-xs">
              readVaultMetadata(file) の戻り値
            </p>
            <ScrollRegion
              label="readVaultMetadata の戻り値 (横にスクロールできる)"
              class="rounded-md border border-border-subtle bg-canvas"
            >
              <pre class="w-max min-w-full px-3 py-2 font-mono text-xs text-text-primary">
                {metadata.sdkOutput
                  ? formatMetadata(metadata.sdkOutput)
                  : metadata.sdkError}
              </pre>
            </ScrollRegion>
          </div>
          <dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-xs">
            <dt class="text-text-muted">長さ</dt>
            <dd class="text-text-primary">{structure.fileLength} バイト</dd>
            <dt class="text-text-muted">スロット</dt>
            <dd class="text-text-primary">
              {structure.slots.length === 0
                ? '読めません'
                : structure.slots
                    .map(
                      (slot) =>
                        `${slot.slotId} (${SLOT_NAMES[slot.slotId] ?? '未知'})`,
                    )
                    .join(' / ')}
            </dd>
            <dt class="text-text-muted">Argon2id</dt>
            <dd class="text-text-primary">
              {structure.argon2
                ? `m_cost ${structure.argon2.mCost} KiB / t_cost ${structure.argon2.tCost} / p_cost ${structure.argon2.pCost}`
                : '読めません'}
            </dd>
            <dt class="text-text-muted">レコード</dt>
            <dd class="break-all text-text-primary">
              {structure.recordLengths.length} 件 (中身の長さ{' '}
              {structure.recordLengths.join(', ') || 'なし'} バイト)
            </dd>
          </dl>
          {!structure.complete && (
            <p class="font-sans text-[11px] text-accent-coral max-sm:text-xs">
              構造を末尾までたどれませんでした。読めた部分だけを示しています。
            </p>
          )}
          <ul class="list-disc space-y-1 pl-5 text-xs leading-relaxed text-text-secondary">
            <li>
              世代は保存のたびに 1
              つ進むため、作成から何回保存したかが分かります。
            </li>
            <li>スロットから、使える解錠の手段が分かります。</li>
            <li>
              Argon2id のパラメータから、辞書攻撃の 1
              回あたりの計算の重さが分かります。
            </li>
            <li>
              レコードの数とファイルの長さは、エントリを足すと増えます。長さの隠蔽は保証していません。
            </li>
          </ul>
          <Verdict
            tone="notBlocked"
            label="防げない"
            basis="保証なし。これらの値は、ファイルに平文で書く仕様です。"
          />
        </div>
      )}
    </AttackCard>
  );
}

/** 書き換えの後の、利用者の解錠の結果の表示。 */
function UnlockAfterOverwrite({
  outcome,
  onGoToUserPanel,
}: {
  readonly outcome: UnlockOutcome | undefined;
  /** 利用者のパネルへ移るボタンの処理。結果が出た後も、解錠をやり直せるよう残す。 */
  readonly onGoToUserPanel: () => void;
}): JSX.Element {
  return (
    <div class="space-y-2">
      {outcome ? (
        <p class="font-mono text-xs text-text-primary">
          利用者の解錠 ({UNLOCK_METHOD_NAMES[outcome.method]}):{' '}
          {outcome.succeeded
            ? `成功 (世代 ${outcome.epoch}、エントリ ${outcome.entryCount} 件)`
            : `失敗 (${outcome.code})`}
        </p>
      ) : (
        <p class="font-sans text-xs text-text-secondary">
          利用者のパネルで解錠すると、結果がここに出ます。
        </p>
      )}
      <button
        type="button"
        class={SECONDARY_BUTTON_CLASS}
        onClick={onGoToUserPanel}
      >
        利用者のパネルへ ↑
      </button>
    </div>
  );
}

/**
 * 保管先を書き換える直前に、カードの見出しへフォーカスを移す。
 * 書き換えの後は押したボタンが使えなくなり、結果と次の操作はボタンより下に出る。
 * 見出しが画面の上か、固定した部品の裏にある場合は、その直下まで画面を移す。
 */
function focusCardHeading(headingId: string): void {
  const heading = document.getElementById(headingId);
  if (heading === null) {
    return;
  }
  if (heading.getBoundingClientRect().top < stickyTopInset()) {
    scrollToHeading(headingId);
    return;
  }
  heading.focus({ preventScroll: true });
}

/** 書き換えを元に戻すボタンと、書き換えの状況。 */
function OverwriteStatus({
  playground,
  attacker,
  kind,
  onGoToUserPanel,
}: WriteCardProps & {
  readonly kind: 'tamper' | 'rollback';
}): JSX.Element | null {
  const { overwrite, overwriteInEffect } = attacker;
  if (!overwrite || overwrite.kind !== kind) {
    return null;
  }
  return (
    <div class="space-y-2 rounded-md border border-border-subtle bg-surface-subtle/30 p-3">
      <p class="font-mono text-xs break-all text-text-primary">
        {overwrite.label}
      </p>
      <UnlockAfterOverwrite
        outcome={overwrite.outcome}
        onGoToUserPanel={() =>
          onGoToUserPanel({
            headingId: WRITE_CARD_HEADING_IDS[kind],
            label: WRITE_CARD_TITLES[kind],
          })
        }
      />
      {overwriteInEffect ? (
        <button
          type="button"
          {...unavailableButtonProps(
            playground.phase !== 'locked' || playground.busy,
            attacker.restore,
          )}
          class={SECONDARY_BUTTON_CLASS}
        >
          元に戻す
        </button>
      ) : (
        <p class="font-sans text-[11px] text-text-muted max-sm:text-xs">
          保管先は、この書き換えの後に利用者の保存で置き換わりました。
        </p>
      )}
    </div>
  );
}

/** 書く攻撃を実行できない理由。実行できる場合は `undefined`。 */
function writeBlockedReason(
  playground: VaultPlayground,
  attacker: FileAttacker,
): string | undefined {
  if (attacker.overwriteInEffect) {
    return '直前の書き換えが保管先に残っています。元に戻してから実行できます。';
  }
  if (playground.phase !== 'locked' || playground.busy) {
    return '利用者が施錠している間だけ、保管先を書き換えられます。';
  }
  return undefined;
}

/** 1 バイトの改ざんのカード。 */
function TamperCard({
  playground,
  attacker,
  onGoToUserPanel,
}: WriteCardProps): JSX.Element {
  const { storedVault } = playground;
  const targets = useMemo(
    () => (storedVault ? listTamperTargets(storedVault) : []),
    [storedVault],
  );
  const [selectedId, setSelectedId] = useState<TamperTarget['id']>('epoch');
  const selected =
    targets.find((target) => target.id === selectedId) ?? targets[0];
  const blockedReason = writeBlockedReason(playground, attacker);
  const result =
    attacker.overwrite?.kind === 'tamper'
      ? attacker.overwrite.outcome
      : undefined;
  const failureNote =
    result && !result.succeeded ? TAMPER_FAILURE_NOTES[result.code] : undefined;

  return (
    <AttackCard
      title={WRITE_CARD_TITLES.tamper}
      headingId={WRITE_CARD_HEADING_IDS.tamper}
      ranAttacks={attacker.overwrite?.kind === 'tamper' ? ['tamper'] : []}
      access="書く"
      description="選んだ位置の 1 バイトの最下位ビットを反転して、保管先に書き戻します。利用者のパネルで解錠すると、結果が分かります。"
    >
      <div class="flex flex-wrap gap-2">
        <select
          aria-label="改ざんする位置"
          value={selected?.id}
          onChange={(event) =>
            setSelectedId(
              (event.currentTarget as HTMLSelectElement)
                .value as TamperTarget['id'],
            )
          }
          disabled={targets.length === 0 || attacker.overwriteInEffect}
          class={`${INPUT_CLASS} min-w-0 flex-1`}
        >
          {targets.map((target) => (
            <option key={target.id} value={target.id}>
              {target.label} (オフセット {target.offset})
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-describedby={blockedReason ? 'attack-tamper-blocked' : undefined}
          {...unavailableButtonProps(
            blockedReason !== undefined || !selected,
            () => {
              if (selected) {
                focusCardHeading(WRITE_CARD_HEADING_IDS.tamper);
                attacker.tamper(selected);
              }
            },
          )}
          class={PRIMARY_BUTTON_CLASS}
        >
          改ざんする
        </button>
      </div>
      {blockedReason && (
        <p
          id="attack-tamper-blocked"
          class="font-sans text-[11px] text-text-muted max-sm:text-xs"
        >
          {blockedReason}
        </p>
      )}
      <p class="font-sans text-[11px] text-text-muted max-sm:text-xs">
        Argon2id
        のパラメータは、壊すと鍵の導出が長くかかりうるため、候補から外しています。
      </p>
      <OverwriteStatus
        playground={playground}
        attacker={attacker}
        kind="tamper"
        onGoToUserPanel={onGoToUserPanel}
      />
      {result &&
        (result.succeeded ? (
          <Verdict
            tone="notBlocked"
            label="検知されず"
            basis="改ざんしたファイルを解錠できました。"
          />
        ) : failureNote ? (
          <Verdict
            tone="blocked"
            label={`拒否 (${result.code})`}
            layer="Wasm"
            basis={`Rust のテスト (Rocq の定理なし)。${failureNote}`}
          />
        ) : (
          <Verdict
            tone="pending"
            label={`判定できない (${result.code})`}
            basis="改ざんの検知とは別の失敗です。元に戻してから、解錠し直してください。"
          />
        ))}
    </AttackCard>
  );
}

/**
 * 巻き戻しに使える、持ち出したファイル。保管先より世代が小さいものに限る。
 * 保管先のヘッダーを読めない (改ざんの後など) ため世代を比べられない場合は、`undefined` を返す。
 */
function rollbackCandidates(
  playground: VaultPlayground,
): FileSnapshot[] | undefined {
  const { storedVault, history } = playground;
  const loaded = playground.getLoaded();
  if (!storedVault || !loaded) {
    return [];
  }
  try {
    return olderSnapshots(
      history,
      loaded.sdk.readVaultMetadata(storedVault).epoch,
    );
  } catch {
    return undefined;
  }
}

/** 巻き戻しのカード。 */
function RollbackCard({
  playground,
  attacker,
  onGoToUserPanel,
}: WriteCardProps): JSX.Element {
  const comparable = rollbackCandidates(playground);
  const candidates = comparable ?? [];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const index = selectedIndex < candidates.length ? selectedIndex : 0;
  const selected = candidates[index];
  const blockedReason = writeBlockedReason(playground, attacker);
  const result =
    attacker.overwrite?.kind === 'rollback'
      ? attacker.overwrite.outcome
      : undefined;

  return (
    <AttackCard
      title={WRITE_CARD_TITLES.rollback}
      headingId={WRITE_CARD_HEADING_IDS.rollback}
      ranAttacks={attacker.overwrite?.kind === 'rollback' ? ['rollback'] : []}
      access="書く"
      description="攻撃者は、作成と保存のたびにファイルを持ち出していたとします。保管先を、持ち出した古い世代のファイルで置き換えます。"
    >
      {comparable === undefined ? (
        <p class="font-sans text-xs text-text-muted">
          保管先のファイルのヘッダーを読めないため、世代を比べられません。
        </p>
      ) : candidates.length === 0 ? (
        <p class="font-sans text-xs text-text-muted">
          保存して世代を進めると、古い世代のファイルで置き換えられます。
        </p>
      ) : (
        <div class="flex flex-wrap gap-2">
          <select
            aria-label="置き換えに使うファイル"
            value={String(index)}
            onChange={(event) =>
              setSelectedIndex(
                Number((event.currentTarget as HTMLSelectElement).value),
              )
            }
            disabled={attacker.overwriteInEffect}
            class={`${INPUT_CLASS} min-w-0 flex-1`}
          >
            {candidates.map((snapshot, snapshotIndex) => (
              <option key={snapshotIndex} value={String(snapshotIndex)}>
                世代 {String(snapshot.epoch)} ({snapshot.bytes.length} バイト)
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-describedby={
              blockedReason ? 'attack-rollback-blocked' : undefined
            }
            {...unavailableButtonProps(
              blockedReason !== undefined || !selected,
              () => {
                if (selected) {
                  focusCardHeading(WRITE_CARD_HEADING_IDS.rollback);
                  attacker.rollback(selected);
                }
              },
            )}
            class={PRIMARY_BUTTON_CLASS}
          >
            置き換える
          </button>
        </div>
      )}
      {blockedReason && (comparable === undefined || candidates.length > 0) && (
        <p
          id="attack-rollback-blocked"
          class="font-sans text-[11px] text-text-muted max-sm:text-xs"
        >
          {blockedReason}
        </p>
      )}
      <OverwriteStatus
        playground={playground}
        attacker={attacker}
        kind="rollback"
        onGoToUserPanel={onGoToUserPanel}
      />
      {result &&
        (result.succeeded ? (
          <Verdict
            tone="notBlocked"
            label="検知されず"
            basis="保証なし。読み込みより前の巻き戻しは、ファイルだけでは検知できません (v1 の保証の外)。最後に見た世代をアプリが覚えて、小さい世代を拒否すれば防げますが、SDK は行いません。"
          />
        ) : (
          <Verdict
            tone="pending"
            label={`解錠に失敗 (${result.code})`}
            basis="巻き戻したファイルを開けませんでした。パスワードを確かめて、解錠し直してください。"
          />
        ))}
    </AttackCard>
  );
}

/** 辞書攻撃のカード。 */
function DictionaryCard({ playground, attacker }: CardProps): JSX.Element {
  const { dictionary } = attacker;
  const [customText, setCustomText] = useState('');
  const uniqueCustomLines = useMemo(
    () => [
      ...new Set(
        customText
          .split('\n')
          // 前後の空白もパスワードの一部になりうるため、空白を削らない。空の行だけを除く。
          .filter((line) => line !== ''),
      ),
    ],
    [customText],
  );
  const customCandidates = uniqueCustomLines.slice(0, MAX_CUSTOM_CANDIDATES);
  const droppedCount = uniqueCustomLines.length - customCandidates.length;
  const candidates = [
    ...new Set([...BUILT_IN_CANDIDATES, ...customCandidates]),
  ];
  const running = dictionary?.running ?? false;
  // Vault を捨てた直後は結果が消えても、前の実行の後始末が済むまで始められない。
  const canStart =
    playground.storedVault !== undefined &&
    playground.phase !== 'loading' &&
    !attacker.dictionaryBusy;

  const elapsed =
    dictionary?.attempts.map((attempt) => attempt.elapsedMs) ?? [];
  const middle = median(elapsed);
  const total = elapsed.reduce((sum, value) => sum + value, 0);
  const hit = dictionary?.attempts.find((attempt) => attempt.succeeded);

  return (
    <AttackCard
      title="辞書攻撃"
      ranAttacks={dictionary ? ['dictionary'] : []}
      access="読む"
      class="md:col-span-2"
      description="保管先のファイルの複製を SDK で開き、候補のパスワードを 1 件ずつ解錠に使います。解錠の失敗に回数の制限は無く、1 つのセッションで続けて試せます。"
    >
      <div class="grid gap-3 md:grid-cols-2">
        <div class="space-y-1.5">
          <p class="font-sans text-xs text-text-secondary">
            既定の候補 ({BUILT_IN_CANDIDATES.length}{' '}
            件。よく使われる弱いパスワードの例)
          </p>
          <p class="font-mono text-[11px] leading-relaxed break-all text-text-muted max-sm:text-xs">
            {BUILT_IN_CANDIDATES.join(' / ')}
          </p>
        </div>
        <label class="block space-y-1.5">
          <span class="font-mono text-xs text-text-secondary">
            追加の候補 (1 行に 1 件、{MAX_CUSTOM_CANDIDATES} 件まで)
          </span>
          <textarea
            rows={3}
            value={customText}
            onInput={(event) =>
              setCustomText((event.currentTarget as HTMLTextAreaElement).value)
            }
            {...VAULT_FIELD_PROPS}
            class={INPUT_CLASS}
          />
          {droppedCount > 0 && (
            <span class="block font-sans text-[11px] text-text-muted max-sm:text-xs">
              {MAX_CUSTOM_CANDIDATES + 1} 件目以降の {droppedCount}{' '}
              件は使いません。
            </span>
          )}
        </label>
      </div>
      <LoadNotice>
        {`候補1件ごとに、${ARGON2_MEMORY_LABEL} のメモリでArgon2idを計算します。`}
      </LoadNotice>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          {...unavailableButtonProps(
            !canStart,
            () => void attacker.runDictionary(candidates),
          )}
          class={PRIMARY_BUTTON_CLASS}
        >
          {candidates.length} 件を試す
        </button>
        <button
          type="button"
          {...unavailableButtonProps(!running, attacker.cancelDictionary)}
          class={SECONDARY_BUTTON_CLASS}
        >
          中止
        </button>
        {running && (
          <span class="font-mono text-xs text-text-secondary">
            実行中 ({dictionary?.attempts.length ?? 0} / {candidates.length})
          </span>
        )}
      </div>

      {dictionary && dictionary.attempts.length > 0 && (
        <ScrollRegion
          label="辞書攻撃の試行の表 (横にスクロールできる)"
          class="max-h-64 overflow-auto rounded-md border border-border-subtle"
          alwaysFocusable
        >
          <table class="w-full min-w-104 text-left font-mono text-xs">
            <thead class="sticky top-0 bg-surface text-text-muted">
              <tr>
                <th class="px-3 py-1.5 font-normal">#</th>
                <th class="px-3 py-1.5 font-normal">候補</th>
                <th class="px-3 py-1.5 font-normal">所要時間</th>
                <th class="px-3 py-1.5 font-normal">結果</th>
              </tr>
            </thead>
            <tbody>
              {dictionary.attempts.map((attempt, index) => (
                <tr
                  key={index}
                  class={
                    attempt.succeeded
                      ? 'bg-accent-coral/10 text-text-primary'
                      : 'text-text-secondary'
                  }
                >
                  <td class="px-3 py-1">{index + 1}</td>
                  <td class="px-3 py-1 break-all">{attempt.candidate}</td>
                  <td class="px-3 py-1 whitespace-nowrap">
                    {formatMs(attempt.elapsedMs)}
                  </td>
                  <td class="px-3 py-1">
                    {attempt.succeeded ? '解錠に成功' : attempt.code}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      {dictionary && !dictionary.running && (
        <div class="space-y-2">
          <p class="font-mono text-xs text-text-primary">
            対象: 開始時の保管先の複製 ({dictionary.targetLength} バイト)。試行{' '}
            {dictionary.attempts.length} 件
            {middle !== undefined &&
              `、合計 ${formatMs(total)}、1 件の中央値 ${formatMs(middle)}`}
            {dictionary.cancelled && !hit && '。中止しました'}
          </p>
          {dictionary.failure && (
            <p class="font-sans text-xs text-accent-coral">
              攻撃を続けられませんでした: {dictionary.failure.message} (
              {dictionary.failure.code})
            </p>
          )}
          <p class="text-xs leading-relaxed text-text-secondary">
            所要時間は、この端末のこのブラウザで、SDK と Wasm
            を通して測った値です。 ファイルを持ち出した攻撃者は、SDK
            を使わず、自分の計算資源で並列に試せます。
            この値から、攻撃者の速度は分かりません。
          </p>
          {!hit && dictionary.failure ? (
            <Verdict
              tone="pending"
              label="判定できない (攻撃を続けられなかった)"
              basis="候補を試し終える前に、SDK が失敗を返しました。保管先のファイルが壊れている場合は、元に戻してから試してください。"
            />
          ) : (
            <Verdict
              tone="notBlocked"
              label={
                hit
                  ? `防げない (「${hit.candidate}」で解錠。エントリ ${dictionary.entryCount ?? '?'} 件を読める)`
                  : dictionary.cancelled
                    ? '防げない (中止までの候補では解錠できなかった)'
                    : '防げない (今回の候補では解錠できなかった)'
              }
              basis="保証なし。Argon2id は 1 回ごとの計算を重くするだけで、候補に入る弱いパスワードは見つかります。"
            />
          )}
        </div>
      )}
    </AttackCard>
  );
}

interface AttackerPanelProps {
  /** 利用者のパネルの状態と操作。攻撃は、その保管先のファイルに対して行う。 */
  readonly playground: VaultPlayground;
  /** 攻撃を実行した直後に呼ぶ。保証のマトリクスの強調に使う。 */
  readonly onAttack: (_attack: AttackId) => void;
  /** カードから利用者のパネルへ移る。移る前の場所を渡して、戻るリンクに使う。 */
  readonly onGoToUserPanel: (origin: ReturnOrigin) => void;
}

/**
 * 攻撃者のパネル (L1: ファイルを持ち出した者、L2: API を呼べる者、L3: メモリを覗ける者、L4: ページの中、ハードウェア)。
 *
 * 平文の探索、メタデータの読み取り、辞書攻撃は、保管先のファイルの複製に対して行う。
 * 1 バイトの改ざんと巻き戻しは、施錠中の保管先を書き換え、利用者の解錠の結果で判定する。
 * 判定のバッジは、実際の結果と、題材の保証の範囲 (止めた層と根拠) に合わせて出す。
 * メモリを覗ける者の段階は、ブラウザでは走査せず、題材のテストの出力の記録を再生する。
 *
 * @returns 攻撃者のパネルの JSX 要素。
 */
export default function AttackerPanel({
  playground,
  onAttack,
  onGoToUserPanel,
}: AttackerPanelProps): JSX.Element {
  const fileAttacker = useFileAttacker(playground);
  const baseApiAttacker = useApiAttacker(playground);
  // 攻撃の実行を呼び出しの時点で通知するため、実行する操作を包む。
  const attacker: FileAttacker = {
    ...fileAttacker,
    searchPlaintext: (query) => {
      onAttack('search');
      fileAttacker.searchPlaintext(query);
    },
    readMetadata: () => {
      onAttack('metadata');
      fileAttacker.readMetadata();
    },
    tamper: (target) => {
      onAttack('tamper');
      fileAttacker.tamper(target);
    },
    rollback: (snapshot) => {
      onAttack('rollback');
      fileAttacker.rollback(snapshot);
    },
    runDictionary: (candidates) => {
      onAttack('dictionary');
      return fileAttacker.runDictionary(candidates);
    },
  };
  const apiAttacker: ApiAttacker = {
    ...baseApiAttacker,
    run: (attack) => {
      onAttack(attack);
      return baseApiAttacker.run(attack);
    },
  };

  return (
    <section
      class="space-y-5 rounded-xl border border-accent-coral/30 bg-surface/80 p-5"
      aria-labelledby="attacker-panel-heading"
    >
      <div class="space-y-2">
        <h2
          id="attacker-panel-heading"
          class="font-mono text-sm font-semibold tracking-wide text-text-primary"
        >
          攻撃者のパネル
        </h2>
        <p class="text-sm leading-relaxed text-text-secondary">{PANEL_INTRO}</p>
      </div>

      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="rounded-full border border-accent-coral/50 px-2.5 py-0.5 font-mono text-[11px] font-normal text-text-primary max-sm:text-xs">
            L1: ファイルを持ち出した者
          </h3>
        </div>
        <p class="text-sm leading-relaxed text-text-secondary">
          {FILE_ATTACKER_INTRO}
        </p>

        {playground.storedVault === undefined ? (
          <p class="rounded-lg border border-dashed border-border-subtle p-6 text-center font-sans text-xs text-text-muted">
            {playground.phase === 'loadFailed'
              ? 'SDK の読み込みに失敗したため、攻撃を試せません。'
              : 'Vault を作成すると、攻撃を試せます。'}
          </p>
        ) : (
          <div class="grid gap-4 md:grid-cols-2">
            <SearchCard playground={playground} attacker={attacker} />
            <MetadataCard playground={playground} attacker={attacker} />
            <TamperCard
              playground={playground}
              attacker={attacker}
              onGoToUserPanel={onGoToUserPanel}
            />
            <RollbackCard
              playground={playground}
              attacker={attacker}
              onGoToUserPanel={onGoToUserPanel}
            />
            <DictionaryCard playground={playground} attacker={attacker} />
          </div>
        )}
      </div>

      <div class="space-y-3 border-t border-border-subtle pt-5">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="rounded-full border border-accent-coral/50 px-2.5 py-0.5 font-mono text-[11px] font-normal text-text-primary max-sm:text-xs">
            L2: API を呼べる者
          </h3>
        </div>
        <p class="text-sm leading-relaxed text-text-secondary">
          {API_ATTACKER_INTRO}
        </p>
        <ApiAttackerCards playground={playground} attacker={apiAttacker} />
      </div>

      <div class="space-y-3 border-t border-border-subtle pt-5">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="rounded-full border border-accent-coral/50 px-2.5 py-0.5 font-mono text-[11px] font-normal text-text-primary max-sm:text-xs">
            L3: メモリを覗ける者
          </h3>
        </div>
        <p class="text-sm leading-relaxed text-text-secondary">
          {MEMORY_ATTACKER_INTRO}
        </p>
        <div class="grid gap-4 md:grid-cols-2">
          <MemoryScanReplay onReplay={() => onAttack('memoryScan')} />
        </div>
      </div>

      <div class="space-y-3 border-t border-border-subtle pt-5">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="rounded-full border border-accent-coral/50 px-2.5 py-0.5 font-mono text-[11px] font-normal text-text-primary max-sm:text-xs">
            L4: ページの中、ハードウェア
          </h3>
        </div>
        <p class="text-sm leading-relaxed text-text-secondary">
          {PAGE_THREATS_INTRO}
        </p>
        <ul class="list-disc space-y-1 pl-5 text-sm leading-relaxed text-text-secondary">
          {PAGE_THREATS.map((threat) => (
            <li key={threat}>{threat}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
