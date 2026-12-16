import type { JSX } from 'preact';
import { samples } from '../../../data/sokuto/samples';
import { gatingModeOf } from '../../../lib/sokuto/liveApi';
import { TUNED_ENERGY_THRESHOLD } from '../../../lib/sokuto/request';
import type { GatingMode } from '../../../lib/sokuto/types';
import EnvironmentNotes from './EnvironmentNotes';
import LiveInputForm from './LiveInputForm';
import LiveNotices from './LiveNotices';
import LiveStatusPanel from './LiveStatusPanel';
import OptionGroup, { type Option } from './OptionGroup';
import ResultsPanel from './ResultsPanel';
import type { DraftEditor } from './useDraftEditor';
import { useLivePlayground } from './useLivePlayground';
import { useRevealResults } from './useRevealResults';

/** ライブ推論のゲーティングの選択肢。Tier 1 だけを扱う。 */
const GATING_OPTIONS: readonly Option<GatingMode>[] = [
  {
    value: 'default',
    label: '既定値',
    description:
      'サーバーの既定値のまま。Tier 1 の配布物はOODの閾値を持たず、エネルギーの閾値が−1.0になる。',
  },
  {
    value: 'tuned',
    label: '調整後',
    description: `エネルギーの閾値を${TUNED_ENERGY_THRESHOLD}に置き換える。`,
  },
];

interface LivePlaygroundProps {
  /** 入力の下書き。モードを切り替えても残すため、親が持つ。 */
  readonly editor: DraftEditor;
}

/** ゲーティングの設定の表示名。選択肢の表示名と同じ。 */
function gatingLabel(mode: GatingMode): string {
  return GATING_OPTIONS.find((option) => option.value === mode)?.label ?? mode;
}

/**
 * ライブ推論の画面。Cloud Run 上の sokuto-server に、入力した文を判定させる。
 * この部品を表示した時点で、API の状態を取得する。Turnstile は、「実行の準備」を押すまで読み込まない。
 *
 * @returns ライブ推論の JSX 要素。
 */
export default function LivePlayground({
  editor,
}: LivePlaygroundProps): JSX.Element {
  const live = useLivePlayground(editor);
  const { controller } = live;
  const outcome = controller.outcome;
  const resultsRef = useRevealResults(outcome.status);
  // 判定の後にゲーティングの設定を変えると、結果は前の設定のものになる。結果が出ているときだけ示す。
  const judgedMode =
    live.lastRequest === undefined ? undefined : gatingModeOf(live.lastRequest);
  const staleNotice =
    outcome.status === 'ready' &&
    judgedMode !== undefined &&
    judgedMode !== live.gatingMode
      ? `この結果は、ゲーティングの設定が「${gatingLabel(judgedMode)}」のときのものです。いまの「${gatingLabel(live.gatingMode)}」で調べるには、判定し直してください。`
      : undefined;

  return (
    <div class="space-y-6">
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {/*
          幅 1024px (`lg`) 未満は、2 つの列を `contents` で外して 1 列に積み、
          状態、判定の条件、入力 (末尾に「判定する」)、結果の順に並べる (条件を決めてから判定し、結果を判定の近くに出す)。
          `lg` 以上は、左に状態と入力、右に条件と結果の 2 列にする。
        */}
        <div class="contents min-w-0 lg:block lg:space-y-6">
          <div class="order-1 min-w-0">
            <LiveStatusPanel controller={controller} onPrepare={live.prepare} />
          </div>
          <div class="order-3 min-w-0">
            <LiveInputForm
              draft={live.draft}
              questionKeys={live.questionKeys}
              samples={samples}
              errors={live.draftErrors}
              canAddQuestion={live.canAddQuestion}
              canJudge={
                controller.live === 'ready' && controller.busy === 'none'
              }
              judging={controller.busy === 'judging'}
              onStateChange={live.setState}
              onQuestionChange={live.updateQuestion}
              onAddQuestion={live.addQuestion}
              onRemoveQuestion={live.removeQuestion}
              onLoadSample={live.loadSample}
              onJudge={live.judge}
            />
          </div>
        </div>
        <div class="contents min-w-0 lg:block lg:space-y-6">
          <div class="order-2 min-w-0">
            <section
              class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
              aria-labelledby="sokuto-live-conditions-heading"
            >
              <h2
                id="sokuto-live-conditions-heading"
                class="font-mono text-sm font-semibold tracking-wide text-text-primary"
              >
                判定の条件
              </h2>
              <p class="text-xs text-text-secondary">
                階層は Tier 1 に固定です。
              </p>
              <OptionGroup
                legend="ゲーティングの設定"
                name="sokuto-live-gating"
                options={GATING_OPTIONS}
                value={live.gatingMode}
                onChange={live.setGatingMode}
              />
            </section>
          </div>
          <div ref={resultsRef} class="order-4 min-w-0 scroll-mt-20">
            {outcome.status === 'idle' || live.lastRequest === undefined ? (
              <section
                class="min-w-0 space-y-2 rounded-xl border border-border-subtle bg-surface/80 p-5"
                aria-labelledby="sokuto-live-results-heading"
              >
                <h2
                  id="sokuto-live-results-heading"
                  class="font-mono text-sm font-semibold tracking-wide text-text-primary"
                >
                  判定結果
                </h2>
                <p class="text-sm text-text-secondary">
                  「判定する」を押すと、結果がここに出ます。
                </p>
              </section>
            ) : (
              <ResultsPanel
                request={live.lastRequest}
                outcome={outcome}
                engineLabel="ライブ推論(Cloud Run, Tier 1)の結果を表示中。"
                notice={staleNotice}
              />
            )}
          </div>
        </div>
      </div>
      <LiveNotices />
      <EnvironmentNotes />
    </div>
  );
}
