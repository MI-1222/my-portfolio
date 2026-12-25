import type { JSX } from 'preact';
import { samples } from '../../../data/sokuto/samples';
import {
  SCORE_TOLERANCE,
  evaluateExpectation,
  findExpectations,
} from '../../../lib/sokuto/expected';
import type { JudgeRequest } from '../../../lib/sokuto/types';
import {
  ROUTE_INFO,
  formatPhaseTiming,
  formatTiming,
} from '../../../lib/sokuto/view';
import QuestionResult from './QuestionResult';
import type { JudgeOutcome } from './useSokutoPlayground';

interface ResultsPanelProps {
  readonly request: JudgeRequest;
  readonly outcome: JudgeOutcome;
  /** どのエンジンの結果かを示す文。結果を表示している間だけ出す。 */
  readonly engineLabel: string;
  /** 結果の見出しの下に出す注意。結果が、いまの設定のものでないときなどに使う。 */
  readonly notice?: string;
}

/**
 * 判定の結果。質問ごとの結果と、全体の集計、サーバー内の時間 (WASM の結果では、ブラウザ内の段階ごとの時間) を示す。
 *
 * @returns 結果の JSX 要素。
 */
export default function ResultsPanel({
  request,
  outcome,
  engineLabel,
  notice,
}: ResultsPanelProps): JSX.Element {
  const expectations = findExpectations(request, samples);
  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-results-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="sokuto-results-heading"
          class="font-mono text-sm font-semibold tracking-wide text-text-primary"
        >
          判定結果
        </h2>
        {outcome.status === 'ready' && (
          <span
            class="font-mono text-[11px] text-text-muted max-sm:text-xs"
            data-status-text
          >
            {engineLabel}
          </span>
        )}
      </div>

      {notice !== undefined && (
        <p
          role="status"
          data-testid="stale-result-notice"
          class="rounded-lg border border-accent-cyan/50 bg-accent-cyan/10 px-3 py-2 text-xs leading-relaxed text-text-primary"
        >
          {notice}
        </p>
      )}

      {outcome.status === 'loading' && (
        <p role="status" class="text-sm text-text-secondary">
          結果を読み込んでいます。
        </p>
      )}

      {outcome.status === 'error' && (
        <p
          role="alert"
          class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-sm text-text-primary"
        >
          {outcome.message}
        </p>
      )}

      {outcome.status === 'ready' && (
        // 幅 1024px (`lg`) 未満は、縦に積まれて質問ごとの結果が遠くなるため、注記を質問ごとの結果の後ろへ回す。
        <div class="max-lg:flex max-lg:flex-col max-lg:gap-4 lg:space-y-4">
          <p role="status" class="sr-only">
            結果を更新しました。
          </p>
          <dl class="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-4 gap-y-2 text-xs max-lg:order-1">
            {outcome.result.response.routing !== undefined && (
              <div>
                <dt class="text-text-secondary">全体の経路</dt>
                <dd class="text-text-primary">
                  {
                    ROUTE_INFO[outcome.result.response.routing.aggregate_route]
                      .label
                  }
                </dd>
              </div>
            )}
            <div>
              <dt class="text-text-secondary">入力のトークン数</dt>
              <dd class="font-mono text-text-primary">
                {outcome.result.response.usage.input_tokens}
              </dd>
            </div>
            {outcome.result.phases === undefined ? (
              <div>
                <dt class="text-text-secondary">サーバー内の時間</dt>
                <dd class="font-mono text-text-primary">
                  {formatTiming(outcome.result.timing)}
                </dd>
              </div>
            ) : (
              <div>
                <dt class="text-text-secondary">ブラウザ内の時間</dt>
                <dd class="font-mono text-text-primary">
                  {formatPhaseTiming(outcome.result.phases)}
                </dd>
              </div>
            )}
          </dl>

          <p
            class="text-xs leading-relaxed text-text-secondary max-lg:order-3"
            data-testid="results-reading-note"
          >
            強調した棒と「採択」は、確率が最も高い候補で、モデルが選んだ答えです。
            この画面は正解のデータを持たないため、それが正解かどうかは判定しません。
            判定をそのまま使えるかの目安は、ゲーティングの経路が示します。
          </p>
          {expectations !== undefined && (
            <div
              class="space-y-1.5 text-xs leading-relaxed text-text-secondary max-lg:order-3"
              data-testid="expectation-note"
            >
              <p>
                「想定」は例文ごとの目安で、正解のデータではありません。
                例文の設計と、文と質問だけを見て独立に答えた3つの注釈(言語モデルによる)の一致から決めました。
                注釈が割れた項目は「決められない」とし、比べません。
                結果が想定と異なっても、モデルの誤りとは限りません。
              </p>
              <ul class="list-disc space-y-0.5 pl-5">
                <li>
                  答えが想定に合い、経路がフォールバック以外なら「想定どおり」とします。
                  経路がフォールバックなら、判定は採用されないため「保留」とします。
                </li>
                <li>
                  Scoreは、期待値が想定の範囲の前後{SCORE_TOLERANCE}
                  までなら合うとします。
                </li>
                <li>
                  迷うべき入力のChoice(賛否が分かれるレビュー,
                  手がかりが少ない問い合わせ,
                  用件が混ざる問い合わせ)は、高確信(経路が自動実行)なら「想定と異なる」とします。
                  高確信でなければ、答えが妥当な候補のとき「想定どおり」、想定外の候補のとき「保留」とします。
                  どれを迷うべき入力とするかは、例文の設計で決めたもので、注釈とは別です。
                </li>
              </ul>
            </div>
          )}

          <div class="space-y-3 max-lg:order-2">
            {Object.entries(request.questions).map(([id, question]) => {
              const answer = outcome.result.response.answers[id];
              const expected = expectations?.[id];
              return answer === undefined ? null : (
                <QuestionResult
                  key={id}
                  id={id}
                  question={question}
                  answer={answer}
                  expectation={
                    expected === undefined
                      ? undefined
                      : evaluateExpectation(expected, answer)
                  }
                />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
