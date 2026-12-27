import type { JSX } from 'preact';
import ApiAttackerCards from './ApiAttackerCards';
import type { AttackId } from './assuranceMatrix';
import { DictionaryCard } from './attacker/DictionaryCard';
import { MetadataCard } from './attacker/MetadataCard';
import { RollbackCard } from './attacker/RollbackCard';
import { SearchCard } from './attacker/SearchCard';
import { TamperCard } from './attacker/TamperCard';
import MemoryScanReplay from './MemoryScanReplay';
import type { ReturnOrigin } from './panelNavigation';
import { useApiAttacker, type ApiAttacker } from './useApiAttacker';
import { useFileAttacker, type FileAttacker } from './useFileAttacker';
import type { VaultPlayground } from './useVaultPlayground';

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
