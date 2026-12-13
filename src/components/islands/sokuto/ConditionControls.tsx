import type { JSX } from 'preact';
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
    'サーバーの既定値のまま。この画面の Tier 2 (FP32) のcalibration.jsonはOODの閾値を持たず、エネルギーの閾値が−1.0になる。',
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
        : 'Tier 2 には用意していない。調整後の閾値は Tier 1 の評価で選んだ値で、Tier 2 (FP32) では選んでいないため。',
      disabled: !available.includes('tuned'),
    },
  ];

  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-conditions-heading"
    >
      <h2
        id="sokuto-conditions-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        判定の条件
      </h2>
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
    </section>
  );
}
