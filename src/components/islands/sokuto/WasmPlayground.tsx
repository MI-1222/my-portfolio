import type { JSX } from 'preact';
import { samples } from '../../../data/sokuto/samples';
import EnvironmentNotes from './EnvironmentNotes';
import LiveInputForm from './LiveInputForm';
import ResultsPanel from './ResultsPanel';
import type { DraftEditor } from './useDraftEditor';
import { useWasmPlayground } from './useWasmPlayground';
import WasmNotices from './WasmNotices';
import WasmStatusPanel from './WasmStatusPanel';

interface WasmPlaygroundProps {
  /** 入力の下書き。モードを切り替えても残すため、親が持つ。 */
  readonly editor: DraftEditor;
}

/**
 * WASM モードの画面。ブラウザの中で、入力した文を判定する。
 * この部品を表示した時点では、配布物の量を調べるだけで、モデルは取得しない。
 * 利用者が「準備する」を押して初めて、取得と読み込みを始める。
 *
 * @returns WASM モードの JSX 要素。
 */
export default function WasmPlayground({
  editor,
}: WasmPlaygroundProps): JSX.Element {
  const wasm = useWasmPlayground(editor);
  const { controller } = wasm;
  const outcome = controller.outcome;

  return (
    <div class="space-y-6">
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div class="min-w-0 space-y-6">
          <WasmStatusPanel wasm={wasm} />
          <LiveInputForm
            draft={editor.draft}
            questionKeys={editor.questionKeys}
            samples={samples}
            errors={editor.draftErrors}
            canAddQuestion={editor.canAddQuestion}
            canJudge={
              controller.phase === 'ready' && controller.busy === 'none'
            }
            judging={controller.busy === 'judging'}
            onStateChange={editor.setState}
            onQuestionChange={editor.updateQuestion}
            onAddQuestion={editor.addQuestion}
            onRemoveQuestion={editor.removeQuestion}
            onLoadSample={editor.loadSample}
            onJudge={wasm.judge}
          />
        </div>
        <div class="min-w-0 space-y-6">
          <section
            class="min-w-0 space-y-2 rounded-xl border border-border-subtle bg-surface/80 p-5"
            aria-labelledby="sokuto-wasm-conditions-heading"
          >
            <h2
              id="sokuto-wasm-conditions-heading"
              class="font-mono text-sm font-semibold tracking-wide text-text-primary"
            >
              判定の条件
            </h2>
            <p class="text-xs text-text-secondary">
              階層は Tier 1、ゲーティングの設定は既定値に固定です。
            </p>
          </section>
          {outcome.status === 'idle' || wasm.lastRequest === undefined ? (
            <section
              class="min-w-0 space-y-2 rounded-xl border border-border-subtle bg-surface/80 p-5"
              aria-labelledby="sokuto-wasm-results-heading"
            >
              <h2
                id="sokuto-wasm-results-heading"
                class="font-mono text-sm font-semibold tracking-wide text-text-primary"
              >
                判定結果
              </h2>
              <p class="text-sm text-text-secondary">
                準備が済んだら「判定する」を押すと、結果がここに出ます。
              </p>
            </section>
          ) : (
            <ResultsPanel
              request={wasm.lastRequest}
              outcome={outcome}
              engineLabel="ブラウザ内のWASM推論(Tier 1)の結果を表示中。"
            />
          )}
        </div>
      </div>
      <WasmNotices />
      <EnvironmentNotes resolvesRelativeDates={false} />
    </div>
  );
}
