import type { JSX } from 'preact';
import { precomputed } from '../../../data/sokuto/precomputedData';
import { samples } from '../../../data/sokuto/samples';
import type { SokutoEngine } from '../../../lib/sokuto/engine';
import { createPrecomputedEngine } from '../../../lib/sokuto/precomputedEngine';
import ConditionControls from './ConditionControls';
import EnvironmentNotes from './EnvironmentNotes';
import ResultsPanel from './ResultsPanel';
import SampleDetail from './SampleDetail';
import SamplePicker from './SamplePicker';
import { useSokutoPlayground } from './useSokutoPlayground';

/** 既定のエンジン。事前計算の結果を引く。 */
const precomputedEngine = createPrecomputedEngine(precomputed);

/** エンジンの識別子ごとの、画面に出す表示。 */
const ENGINE_LABELS: Readonly<Record<string, string>> = {
  precomputed: '事前計算の結果を表示中。',
};

interface SokutoPlaygroundProps {
  /** 判定のエンジン。省略すると、事前計算のエンジン。 */
  readonly engine?: SokutoEngine;
}

/**
 * sokuto の Playground の本体。
 * 例文と判定の条件を選ぶと、エンジンの `judge` を呼び、確率、ゲーティングの経路、OOD とエネルギーを示す。
 * エンジンは差し替えられる。この画面は、エンジンの種類を知らない。
 *
 * @returns Playground の JSX 要素。
 */
export default function SokutoPlayground({
  engine = precomputedEngine,
}: SokutoPlaygroundProps): JSX.Element {
  const playground = useSokutoPlayground(engine, samples);

  return (
    <div class="space-y-6">
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div class="min-w-0 space-y-6">
          <SamplePicker
            samples={samples}
            selectedId={playground.sample.id}
            onSelect={playground.selectSample}
          />
          <SampleDetail sample={playground.sample} />
        </div>
        <div class="min-w-0 space-y-6">
          <ConditionControls
            tier={playground.tier}
            gatingMode={playground.gatingMode}
            onTierChange={playground.selectTier}
            onGatingModeChange={playground.selectGatingMode}
          />
          <ResultsPanel
            request={playground.request}
            outcome={playground.outcome}
            engineLabel={ENGINE_LABELS[engine.id] ?? engine.id}
          />
        </div>
      </div>
      <EnvironmentNotes
        meta={engine.id === 'precomputed' ? precomputed.meta : undefined}
      />
    </div>
  );
}
