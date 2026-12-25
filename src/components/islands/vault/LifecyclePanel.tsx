import type { JSX } from 'preact';
import { MobileDisclosure } from './MobileDisclosure';
import type {
  LifecycleEvent,
  LifecycleSnapshot,
  SessionLifecycle,
} from './sessionLifecycle';

/** 点灯する段階。`none` は点灯する対象を持たない。 */
type LitLifecycle = Exclude<SessionLifecycle, 'none'>;

/**
 * 段階ごとの、表示名と説明、点灯したときのクラス。
 *
 * 点灯時の文字色は、ダークとライトの両方で読めるよう、テーマの文字色にする。
 * アクセントの色は、枠、背景、ドットだけに使う。
 */
const NODES: readonly {
  readonly lifecycle: LitLifecycle;
  readonly label: string;
  readonly description: string;
  readonly litClass: string;
  readonly dotClass: string;
}[] = [
  {
    lifecycle: 'locked',
    label: '施錠',
    description:
      'セッションを開いた状態です。DEK は Wasm の線形メモリにありません。',
    litClass: 'border-accent-cyan bg-accent-cyan/15',
    dotClass: 'bg-accent-cyan',
  },
  {
    lifecycle: 'unlocked',
    label: '解錠',
    description: 'DEK を Wasm が保持し、無操作の期限を見張っています。',
    litClass: 'border-accent-green bg-accent-green/15',
    dotClass: 'bg-accent-green',
  },
  {
    lifecycle: 'destroyed',
    label: '破棄',
    description: '施錠と破棄を済ませ、Worker を停止しました。',
    litClass: 'border-accent-purple bg-accent-purple/15',
    dotClass: 'bg-accent-purple',
  },
  {
    lifecycle: 'expired',
    label: '期限切れ',
    description: 'Wasm が期限で施錠し、SDK が Worker を停止しました。',
    litClass: 'border-accent-coral bg-accent-coral/15',
    dotClass: 'bg-accent-coral',
  },
];

/** 段階の表示名。{@link NODES} から導く。 */
const LABELS = Object.fromEntries(
  NODES.map((node) => [node.lifecycle, node.label]),
) as Record<LitLifecycle, string>;

/**
 * 遷移の一覧。直近の遷移は、遷移元、事象、遷移先が一致する行である。
 *
 * Playground の操作で起きる遷移だけを載せる。次の遷移は、起きないため載せない。
 * 載せない遷移の後は、段階だけが点灯し、強調する行は無い。
 *
 * - 施錠中のセッションへの `lock()` の呼び出し (解錠に失敗したときは、`unlockFailed` で表す)
 * - タブが隠れたことによる自動施錠 (`lockOnHidden` を指定していないため、`pagehide` だけが届く)
 * - 再認証の連続失敗による期限切れ (再認証の操作が無い)
 */
const TRANSITIONS: readonly {
  readonly event: LifecycleEvent;
  /** 遷移元の段階。セッションが無い状態から始まる場合は `undefined`。 */
  readonly from: LitLifecycle | undefined;
  readonly to: LitLifecycle;
  readonly trigger: string;
}[] = [
  {
    event: 'opened',
    from: undefined,
    to: 'locked',
    trigger: 'openVault に成功',
  },
  {
    event: 'unlocked',
    from: 'locked',
    to: 'unlocked',
    trigger: '解錠に成功',
  },
  {
    event: 'unlockFailed',
    from: 'locked',
    to: 'destroyed',
    trigger: '解錠に失敗 (セッションを破棄)',
  },
  {
    event: 'locked',
    from: 'unlocked',
    to: 'destroyed',
    trigger: 'lock() の呼び出し',
  },
  {
    event: 'expired',
    from: 'unlocked',
    to: 'expired',
    trigger: '無操作の期限',
  },
  {
    event: 'pageLocked',
    from: 'unlocked',
    to: 'destroyed',
    trigger: 'ページの離脱 (pagehide)',
  },
];

/**
 * 畳んだときに見せる、セッションの現在の段階。
 *
 * @returns 段階のドットと名前の JSX 要素。セッションが無いときは、その旨。
 */
export function CurrentStageSummary({
  current,
  scope,
}: {
  readonly current: SessionLifecycle;
  /** 置き場所。テストで、パネルの要約と状態の帯の要約を区別するために付ける。 */
  readonly scope: 'panel' | 'band';
}): JSX.Element {
  const node = NODES.find((candidate) => candidate.lifecycle === current);
  return (
    <span
      class="inline-flex items-center gap-2 font-mono"
      data-stage-summary={scope}
      data-current-stage={current}
    >
      <span
        aria-hidden="true"
        class={`inline-block size-2 shrink-0 rounded-full ${
          node ? node.dotClass : 'border border-current'
        }`}
      />
      セッションの段階: {node ? node.label : 'なし'}
    </span>
  );
}

interface LifecyclePanelProps {
  /** 点灯させる、セッションの生涯の状態。 */
  readonly lifecycle: LifecycleSnapshot;
}

/**
 * セッションの状態機械の表示。
 * 施錠、解錠、破棄、期限切れのうち、セッションが今いる段階を点灯させ、直近の遷移を強調する。
 *
 * 点灯は SDK が返した結果と通知だけを根拠にし、時計から推測しない。
 * セッションが無いときは、どの段階も点灯しない。破棄と期限切れは、次のセッションを開くまで残る。
 * 状態の一覧は、パネルの幅が狭い (2 列の配置の) ときも読めるよう、列の数を画面の幅で切り替える。
 *
 * @returns 状態機械のパネルの JSX 要素。
 */
export default function LifecyclePanel({
  lifecycle,
}: LifecyclePanelProps): JSX.Element {
  const current = lifecycle.lifecycle;

  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="lifecycle-panel-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="lifecycle-panel-heading"
          class="font-mono text-sm font-semibold tracking-wide text-text-primary"
        >
          セッションの状態機械
        </h2>
        <span class="font-mono text-[11px] text-text-secondary max-sm:text-xs">
          無操作の期限: SDK の既定の 5 分
        </span>
      </div>

      <MobileDisclosure
        id="lifecycle-panel-body"
        summary={<CurrentStageSummary current={current} scope="panel" />}
        label="状態の一覧"
      >
        <div class="space-y-4">
          {/* 利用者のパネルの隣 (lg 以上) では、パネルが狭いため 2 列にする。 */}
          <ul class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {NODES.map((node) => {
              const lit = current === node.lifecycle;
              return (
                <li
                  key={node.lifecycle}
                  data-lifecycle={node.lifecycle}
                  data-lit={lit ? 'true' : 'false'}
                  aria-current={lit ? 'true' : undefined}
                  class={`space-y-1.5 rounded-lg border p-3 transition-colors ${
                    lit
                      ? `${node.litClass} text-text-primary`
                      : 'border-border-subtle text-text-secondary'
                  }`}
                >
                  <p class="flex items-center gap-2 font-mono text-sm font-semibold">
                    <span
                      aria-hidden="true"
                      class={`inline-block size-2 shrink-0 rounded-full ${
                        lit ? node.dotClass : 'border border-current'
                      }`}
                    />
                    {node.label}
                    {lit && <span class="sr-only">(現在の状態)</span>}
                  </p>
                  <p class="text-xs leading-relaxed text-text-secondary">
                    {node.description}
                  </p>
                </li>
              );
            })}
          </ul>

          <ul
            class="divide-y divide-border-subtle rounded-md border border-border-subtle font-mono text-xs"
            aria-label="状態の遷移"
          >
            {TRANSITIONS.map((transition) => {
              const taken =
                lifecycle.cause === transition.event &&
                lifecycle.previous === (transition.from ?? 'none') &&
                current === transition.to;
              return (
                <li
                  key={`${transition.event}-${transition.from ?? 'none'}`}
                  data-taken={taken ? 'true' : 'false'}
                  class={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-1.5 ${
                    taken
                      ? 'bg-surface-subtle text-text-primary'
                      : 'text-text-secondary'
                  }`}
                >
                  <span class="w-36 max-w-full shrink-0">
                    {transition.from ? LABELS[transition.from] : '(なし)'}
                    <span aria-hidden="true"> → </span>
                    <span class="sr-only"> から </span>
                    {LABELS[transition.to]}
                    <span class="sr-only">へ。</span>
                  </span>
                  <span class="min-w-0 flex-1 basis-28">
                    {transition.trigger}
                    {taken && <span class="sr-only">(直近の遷移)</span>}
                  </span>
                </li>
              );
            })}
          </ul>

          <p class="text-xs leading-relaxed text-text-secondary">
            解錠を試すたびに、新しいセッションを開きます。lock()
            は、セッションを施錠して破棄する操作です。利用者のパネルの「施錠中」は、Vault
            を保管している状態を指し、ここで点灯する段階とは別です。
            セッションが無いときは、どれも点灯しません。破棄と期限切れは、次のセッションを開くか、Vault
            を捨てるまで残ります。
          </p>
        </div>
      </MobileDisclosure>
    </section>
  );
}
