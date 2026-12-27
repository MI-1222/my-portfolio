import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { ARGON2_MEMORY_LABEL } from '../argon2Load';
import { AttackCard, LoadNotice, Verdict, formatMs } from '../attackerParts';
import {
  BUILT_IN_CANDIDATES,
  MAX_CUSTOM_CANDIDATES,
} from '../dictionaryAttack';
import { VAULT_FIELD_PROPS } from '../fieldProps';
import {
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '../panelStyles';
import { ScrollRegion } from '../ScrollRegion';
import { unavailableButtonProps } from '../../unavailableButton';
import type { CardProps } from './common';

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

/** 辞書攻撃のカード。 */
export function DictionaryCard({
  playground,
  attacker,
}: CardProps): JSX.Element {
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
