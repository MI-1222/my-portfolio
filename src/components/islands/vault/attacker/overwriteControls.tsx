/** 保管先を書き換えるカード (改ざんと巻き戻し) が共有する、状況の表示と実行の条件。 */
import type { JSX } from 'preact';
import { scrollToHeading } from '../panelNavigation';
import { SECONDARY_BUTTON_CLASS } from '../panelStyles';
import { stickyTopInset } from '../stickyInset';
import type { FileAttacker } from '../useFileAttacker';
import type {
  UnlockMethod,
  UnlockOutcome,
  VaultPlayground,
} from '../useVaultPlayground';
import { unavailableButtonProps } from '../../unavailableButton';
import {
  WRITE_CARD_HEADING_IDS,
  WRITE_CARD_TITLES,
  type WriteCardProps,
} from './common';

/** 解錠に使った秘密の種類の表示名。 */
const UNLOCK_METHOD_NAMES: Record<UnlockMethod, string> = {
  password: 'パスワード',
  recoveryCode: 'リカバリーコード',
};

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
export function focusCardHeading(headingId: string): void {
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
export function OverwriteStatus({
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
export function writeBlockedReason(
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
