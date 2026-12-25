import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { precomputed } from '../../../data/sokuto/precomputedData';
import { samples } from '../../../data/sokuto/samples';
import type { SokutoEngine } from '../../../lib/sokuto/engine';
import { createPrecomputedEngine } from '../../../lib/sokuto/precomputedEngine';
import ConditionControls from './ConditionControls';
import EnvironmentNotes from './EnvironmentNotes';
import LivePlayground from './LivePlayground';
import OptionGroup, { type Option } from './OptionGroup';
import ResultsPanel from './ResultsPanel';
import SampleDetail from './SampleDetail';
import SamplePicker from './SamplePicker';
import { useDraftEditor } from './useDraftEditor';
import { useSokutoPlayground } from './useSokutoPlayground';
import WasmPlayground from './WasmPlayground';

/** 既定のエンジン。事前計算の結果を引く。 */
const precomputedEngine = createPrecomputedEngine(precomputed);

/** エンジンの識別子ごとの、画面に出す表示。 */
const ENGINE_LABELS: Readonly<Record<string, string>> = {
  precomputed: '事前計算の結果を表示中。',
};

/** 結果の取得の方法。 */
type PlaygroundMode = 'precomputed' | 'live' | 'wasm';

/** 結果の取得の方法の選択肢。 */
const MODE_OPTIONS: readonly Option<PlaygroundMode>[] = [
  {
    value: 'precomputed',
    label: '事前計算',
    description:
      'あらかじめ手元で推論した結果を再生する。入力欄は無く、何も送信しない。',
  },
  {
    value: 'live',
    label: 'ライブ推論',
    description:
      '入力した文を、Cloud Run 上のsokutoで判定する。Tier 1 だけ。文を送信する。',
  },
  {
    value: 'wasm',
    label: 'WASM (ブラウザ内)',
    description:
      '入力した文を、このブラウザの中で判定する。Tier 1 だけ。文は送信しないが、初回にモデルを取得する。取得は「準備する」を押すまで始まらない。スマートフォンとタブレットでは非推奨。',
  },
];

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
  const [mode, setModeState] = useState<PlaygroundMode>('precomputed');
  // ライブ推論と WASM モードが共有する入力の下書き。モードを切り替えると各画面は作り直されるため、ここで持つ。
  const draftEditor = useDraftEditor(samples);
  const { clearErrors } = draftEditor;
  const setMode = (next: PlaygroundMode): void => {
    // 入力の誤りは、判定を押した画面のものである。別のモードの画面には引き継がない。
    clearErrors();
    setModeState(next);
  };

  return (
    <div class="space-y-6">
      <div class="min-w-0 rounded-xl border border-border-subtle bg-surface/80 p-5">
        <OptionGroup
          legend="結果の取得の方法"
          name="sokuto-mode"
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
        />
      </div>
      {mode === 'live' ? (
        <LivePlayground editor={draftEditor} />
      ) : mode === 'wasm' ? (
        <WasmPlayground editor={draftEditor} />
      ) : (
        <>
          <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            {/*
              幅 1024px (`lg`) 未満は、2 つの列を `contents` で外して 1 列に積み、
              例文、判定の条件、判定結果、入力の順に並べる (結果を、例文の選択の近くに出す)。
              `lg` 以上は、左に例文と入力、右に条件と結果の 2 列にする。
            */}
            <div class="contents min-w-0 lg:block lg:space-y-6">
              <div class="order-1 min-w-0">
                <SamplePicker
                  samples={samples}
                  selectedId={playground.sample.id}
                  onSelect={playground.selectSample}
                />
              </div>
              <div class="order-4 min-w-0">
                <SampleDetail sample={playground.sample} />
              </div>
            </div>
            <div class="contents min-w-0 lg:block lg:space-y-6">
              <div class="order-2 min-w-0">
                <ConditionControls
                  tier={playground.tier}
                  gatingMode={playground.gatingMode}
                  onTierChange={playground.selectTier}
                  onGatingModeChange={playground.selectGatingMode}
                />
              </div>
              <div class="order-3 min-w-0">
                <ResultsPanel
                  request={playground.request}
                  outcome={playground.outcome}
                  engineLabel={ENGINE_LABELS[engine.id] ?? engine.id}
                />
              </div>
            </div>
          </div>
          <EnvironmentNotes
            meta={engine.id === 'precomputed' ? precomputed.meta : undefined}
          />
        </>
      )}
    </div>
  );
}
