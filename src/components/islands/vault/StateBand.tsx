import type { JSX } from 'preact';
import { CurrentStageSummary } from './LifecyclePanel';
import { STATE_BAND_ATTRIBUTE } from './stickyInset';
import { PHASE_LABELS } from './UserPanel';
import type { VaultPlayground } from './useVaultPlayground';

/** 結果の種類ごとの、メッセージの文字色。 */
const TONE_CLASSES: Record<VaultPlayground['status']['tone'], string> = {
  info: 'text-text-secondary',
  success: 'text-accent-green',
  failure: 'text-accent-coral',
};

interface StateBandProps {
  /** 状態を示す対象。 */
  readonly playground: VaultPlayground;
}

/**
 * 幅の狭い画面で、画面の上に貼り付く、状態の帯。
 *
 * 状態機械と hex を畳み、利用者のパネルと攻撃者のパネルが縦に離れる幅 (1024px 未満) で、
 * スクロールしても、Vault の段階、保存していない変更、セッションの段階、直近の結果を見られるようにする。
 * 固定ヘッダー (高さ 4rem と枠線 1px) のすぐ下に貼り付く。画面の高さが 500px に満たない横向きの画面では、
 * 場所を取りすぎるため貼り付かず、通常の流れの中に置く。
 *
 * 利用者のパネルの結果の表示と内容が重なるため、支援技術には伝えない (`aria-hidden`)。
 *
 * @returns 状態の帯の JSX 要素。
 */
export default function StateBand({ playground }: StateBandProps): JSX.Element {
  const { phase, busy, dirty, status, lifecycle } = playground;
  // リカバリーコードの確認の待ちは、実行中の表示にしない (利用者のパネルと同じ)。
  const showBusy = busy && phase !== 'confirmRecovery';

  return (
    <div
      {...{ [STATE_BAND_ATTRIBUTE]: '' }}
      aria-hidden="true"
      class="top-[calc(4rem+1px)] z-30 space-y-1 rounded-lg border border-border-subtle bg-surface/95 px-3 py-2 font-mono text-xs backdrop-blur-md lg:hidden [@media(min-height:500px)]:sticky"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="rounded-full border border-border-subtle px-2.5 py-0.5 text-text-secondary">
          {PHASE_LABELS[phase]}
        </span>
        {phase === 'unlocked' && (
          <span class={dirty ? 'text-accent-coral' : 'text-text-muted'}>
            {dirty ? '保存していない変更あり' : '変更なし'}
          </span>
        )}
        <span class="text-text-secondary">
          <CurrentStageSummary current={lifecycle.lifecycle} scope="band" />
        </span>
      </div>
      <p
        class={`line-clamp-2 ${showBusy ? 'text-text-secondary' : TONE_CLASSES[status.tone]}`}
      >
        {showBusy ? '実行中。' : status.message}
      </p>
    </div>
  );
}
