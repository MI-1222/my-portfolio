import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { TOUCH_TARGET_CLASS } from './touchTarget';
import {
  availableGatingModes,
  TUNED_ENERGY_THRESHOLD,
} from '../../../lib/sokuto/request';
import type { GatingMode, Tier } from '../../../lib/sokuto/types';
import { TIER_LABELS } from '../../../lib/sokuto/view';
import OptionGroup, { type Option } from './OptionGroup';

/** 階層の選択肢。 */
const TIER_OPTIONS: readonly Option<Tier>[] = [
  {
    value: 'tier1',
    label: TIER_LABELS.tier1,
    description: '小さいモデル。',
  },
  {
    value: 'tier2',
    label: TIER_LABELS.tier2,
    description: 'Tier 1 より大きいモデル。',
  },
];

/** 階層ごとの、既定値の説明。 */
const DEFAULT_DESCRIPTIONS: Readonly<Record<Tier, string>> = {
  tier1:
    'サーバーの既定値のまま。Tier 1 の配布物はOODの閾値を持たず、エネルギーの閾値が−1.0になる。',
  tier2:
    'サーバーの既定値のまま。この画面の Tier 2(FP32)のcalibration.jsonはOODの閾値を持たず、エネルギーの閾値が−1.0になる。',
};

interface ConditionControlsProps {
  readonly tier: Tier;
  readonly gatingMode: GatingMode;
  readonly onTierChange: (tier: Tier) => void;
  readonly onGatingModeChange: (mode: GatingMode) => void;
}

/**
 * 判定の条件 (階層とゲーティングの設定) の選択。
 * 階層に無いゲーティングの設定は、選べなくして理由を添える。
 * 幅 1024px (`lg`) 未満では、縦に積まれて結果が遠くなるため、現在の条件だけを示して畳む。
 * `lg` 以上では、常に開いている。
 *
 * @returns 条件の選択の JSX 要素。
 */
export default function ConditionControls({
  tier,
  gatingMode,
  onTierChange,
  onGatingModeChange,
}: ConditionControlsProps): JSX.Element {
  const available = availableGatingModes(tier);
  const [open, setOpen] = useState(false);
  const gatingOptions: readonly Option<GatingMode>[] = [
    {
      value: 'default',
      label: '既定値',
      description: DEFAULT_DESCRIPTIONS[tier],
    },
    {
      value: 'tuned',
      label: '調整後',
      description: available.includes('tuned')
        ? `エネルギーの閾値を${TUNED_ENERGY_THRESHOLD}に置き換える。`
        : 'Tier 2 には用意していない。調整後の閾値は Tier 1 の INT8 の評価で選んだ値で、Tier 2 では選んでいないため。',
      disabled: !available.includes('tuned'),
    },
  ];

  return (
    <section
      class="flex min-w-0 flex-col gap-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-conditions-heading"
    >
      <h2
        id="sokuto-conditions-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        判定の条件
      </h2>
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 lg:hidden">
        <p
          class="font-mono text-xs text-text-secondary"
          data-testid="conditions-summary"
        >
          現在: {TIER_LABELS[tier]} /{' '}
          {gatingOptions.find((option) => option.value === gatingMode)?.label}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="sokuto-conditions-body"
          onClick={() => setOpen((current) => !current)}
          class={`${TOUCH_TARGET_CLASS} inline-flex cursor-pointer items-center rounded-lg border border-border-subtle px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
        >
          条件を変える
          <span
            aria-hidden="true"
            class={`ml-2 size-2 border-r-2 border-b-2 border-text-secondary transition-transform motion-reduce:transition-none ${open ? '-translate-y-0.5 rotate-225' : '-translate-y-1 rotate-45'}`}
          ></span>
        </button>
      </div>
      <div
        id="sokuto-conditions-body"
        class={`space-y-4 ${open ? '' : 'max-lg:hidden'}`}
      >
        <OptionGroup
          legend="階層"
          name="sokuto-tier"
          options={TIER_OPTIONS}
          value={tier}
          onChange={onTierChange}
        />
        <OptionGroup
          legend="ゲーティングの設定"
          name="sokuto-gating"
          options={gatingOptions}
          value={gatingMode}
          onChange={onGatingModeChange}
        />
      </div>
    </section>
  );
}
