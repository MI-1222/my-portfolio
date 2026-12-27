import type { JSX } from 'preact';
import { AttackCard, Verdict } from '../attackerParts';
import { PRIMARY_BUTTON_CLASS } from '../panelStyles';
import { ScrollRegion } from '../ScrollRegion';
import type { VaultMetadata } from '../vaultSdk';
import { unavailableButtonProps } from '../../unavailableButton';
import type { CardProps } from './common';

/** `slot_id` ごとの、解錠の手段の名前。 */
const SLOT_NAMES: Readonly<Record<number, string>> = {
  0: 'マスターパスワード',
  1: 'WebAuthn PRF',
  2: 'リカバリーコード',
};

/** `readVaultMetadata` の戻り値を、オブジェクトのリテラルの形で書く。`bigint` には `n` を付ける。 */
function formatMetadata(metadata: VaultMetadata): string {
  return `{ version: ${metadata.version}, suiteId: ${metadata.suiteId}, epoch: ${metadata.epoch}n }`;
}

/** メタデータの読み取りのカード。 */
export function MetadataCard({ playground, attacker }: CardProps): JSX.Element {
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
