import type { JSX } from 'preact';
import type {
  GatingDetail,
  GatingRoute,
  SokutoAnswer,
  SokutoQuestion,
} from '../../../lib/sokuto/types';
import type { ExpectationView, Verdict } from '../../../lib/sokuto/expected';
import {
  formatPercent,
  probabilityRows,
  ROUTE_INFO,
  summarizeAnswer,
} from '../../../lib/sokuto/view';

/** 経路を表す点の色。色だけで伝えず、必ず経路の名前も出す。 */
const ROUTE_DOT_CLASSES: Readonly<Record<GatingRoute, string>> = {
  auto_execute: 'bg-accent-green',
  confirm_or_escalate: 'bg-accent-cyan',
  fallback: 'bg-accent-coral',
};

/** 経路の並び。画面では、この順に並べて、該当する経路を強調する。 */
const ROUTE_ORDER: readonly GatingRoute[] = [
  'auto_execute',
  'confirm_or_escalate',
  'fallback',
];

/** 想定との比較の結果の表示の色。色だけで伝えず、必ず文と記号も添える。 */
const VERDICT_CLASSES: Readonly<Record<Verdict, string>> = {
  unknown: 'border-border-strong text-text-primary',
  match: 'border-accent-green/40 bg-accent-green/10 text-accent-green',
  held: 'border-accent-purple/40 bg-accent-purple/10 text-accent-purple',
  mismatch: 'border-accent-coral/40 bg-accent-coral/10 text-accent-coral',
};

/** 想定との比較の結果の記号。色を見分けにくい場合の手がかりにする。 */
const VERDICT_MARKS: Readonly<Record<Verdict, string>> = {
  match: '○ ',
  held: '◇ ',
  mismatch: '× ',
  unknown: '',
};

/** 質問の種類の表示名。 */
const TYPE_LABELS: Readonly<Record<SokutoQuestion['type'], string>> = {
  choice: 'Choice',
  score: 'Score',
  noul: 'Noul',
};

interface BarProps {
  readonly probability: number;
  readonly isTop: boolean;
}

/** 確率の棒。見た目だけで、値は隣の文字で伝える。 */
function Bar({ probability, isTop }: BarProps): JSX.Element {
  return (
    <div
      class="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-subtle"
      aria-hidden="true"
    >
      <div
        class={`h-full rounded-full ${isTop ? 'bg-accent-cyan' : 'bg-text-muted'}`}
        style={{ width: `${Math.max(0, Math.min(1, probability)) * 100}%` }}
      />
    </div>
  );
}

interface GatingBlockProps {
  readonly gating: GatingDetail;
  readonly isChoice: boolean;
}

/** ゲーティングの経路、OOD とエネルギー、確信度の欄。 */
function GatingBlock({ gating, isChoice }: GatingBlockProps): JSX.Element {
  const numbers: readonly (readonly [string, string])[] = [
    ['確信度', formatPercent(gating.confidence)],
    ...(gating.margin === undefined
      ? []
      : [['上位2候補の差', formatPercent(gating.margin)] as const]),
    ...(gating.entropy === undefined
      ? []
      : [['分布の不確実さ', gating.entropy.toFixed(3)] as const]),
    ...(gating.energy === undefined
      ? []
      : [['正規化自由エネルギー', gating.energy.toFixed(3)] as const]),
  ];

  return (
    <div class="space-y-2.5 rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
      <div class="space-y-1.5">
        <p class="font-mono text-[11px] font-semibold text-text-primary max-sm:text-xs">
          ゲーティングの経路
        </p>
        <ol class="flex flex-wrap items-center gap-1.5 text-xs">
          {ROUTE_ORDER.map((route, index) => {
            const active = route === gating.route;
            return (
              <li
                key={route}
                class="flex items-center gap-1.5"
                aria-current={active ? 'step' : undefined}
              >
                {index > 0 && (
                  <span class="text-text-muted" aria-hidden="true">
                    /
                  </span>
                )}
                <span
                  class={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${
                    active
                      ? 'border-border-strong bg-surface-subtle font-semibold text-text-primary'
                      : 'border-transparent text-text-muted'
                  }`}
                >
                  <span
                    class={`inline-block size-1.5 rounded-full ${active ? ROUTE_DOT_CLASSES[route] : 'bg-border-subtle'}`}
                    aria-hidden="true"
                  />
                  {ROUTE_INFO[route].label}
                  {active && <span class="sr-only">(この回答の経路)</span>}
                </span>
              </li>
            );
          })}
        </ol>
        <p class="text-xs text-text-secondary">
          {ROUTE_INFO[gating.route].description}
        </p>
      </div>

      {isChoice && (
        <p class="text-xs text-text-primary">
          <span class="font-mono font-semibold">OOD: </span>
          {gating.is_ood
            ? '該当(候補のどれにも当てはまらない入力として扱った)'
            : '該当せず'}
        </p>
      )}

      <dl class="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-1.5 text-xs">
        {numbers.map(([name, value]) => (
          <div key={name}>
            <dt class="text-text-secondary">{name}</dt>
            <dd class="font-mono text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>

      <p class="text-xs leading-relaxed text-text-secondary">
        <span class="font-mono font-semibold text-text-primary">
          サーバーの理由:{' '}
        </span>
        {gating.reason}
      </p>
    </div>
  );
}

interface QuestionResultProps {
  readonly id: string;
  readonly question: SokutoQuestion;
  readonly answer: SokutoAnswer;
  /** 例文に決めた想定と、回答との比較。例文以外の入力では省略する。 */
  readonly expectation?: ExpectationView;
}

/**
 * 質問 1 つ分の結果。要点、想定との比較、確率の棒グラフ、ゲーティングの経路を示す。
 *
 * @returns 結果の JSX 要素。
 */
export default function QuestionResult({
  id,
  question,
  answer,
  expectation,
}: QuestionResultProps): JSX.Element {
  const rows = probabilityRows(question, answer);
  const headingId = `sokuto-result-${id}`;

  return (
    <article
      class="min-w-0 space-y-3 rounded-lg border border-border-subtle bg-surface-subtle/30 p-4"
      aria-labelledby={headingId}
    >
      <header class="space-y-1">
        <h3
          id={headingId}
          class="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs font-semibold text-text-primary"
        >
          {id}
          <span class="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-normal text-text-secondary max-sm:text-xs">
            {TYPE_LABELS[question.type]}
          </span>
        </h3>
        <p class="text-xs text-text-secondary">{question.instructions}</p>
        <p class="text-base font-bold text-text-primary">
          {summarizeAnswer(question, answer)}
        </p>
        {expectation !== undefined && (
          <p
            class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary"
            data-testid="expectation"
          >
            <span>{expectation.text}</span>
            {expectation.verdictLabel !== undefined && (
              <span
                class={`rounded-full border px-2 py-0.5 font-semibold ${VERDICT_CLASSES[expectation.verdict]}`}
                data-verdict={expectation.verdict}
              >
                {VERDICT_MARKS[expectation.verdict]}
                {expectation.verdictLabel}
              </span>
            )}
          </p>
        )}
      </header>

      {rows.length > 0 && (
        <ul class="space-y-2">
          {rows.map((row) => (
            <li key={row.key} class="space-y-0.5">
              <div class="flex items-baseline justify-between gap-3 text-xs">
                <span
                  class={`min-w-0 wrap-anywhere ${row.isTop ? 'font-semibold text-text-primary' : 'text-text-secondary'}`}
                >
                  <span class="font-mono">{row.key}</span>
                  {row.caption !== '' && (
                    <span class="ml-2 font-normal">{row.caption}</span>
                  )}
                </span>
                <span class="shrink-0 font-mono text-text-primary">
                  {formatPercent(row.probability)}
                </span>
              </div>
              <Bar probability={row.probability} isTop={row.isTop} />
            </li>
          ))}
        </ul>
      )}
      {answer.type === 'noul' && (
        <div class="space-y-0.5">
          <div class="flex items-baseline justify-between gap-3 text-xs">
            <span class="text-text-secondary">言明が真である確率</span>
            <span class="font-mono text-text-primary">
              {formatPercent(answer.noul)}
            </span>
          </div>
          <Bar probability={answer.noul} isTop={true} />
        </div>
      )}

      {answer.gating !== undefined && (
        <GatingBlock
          gating={answer.gating}
          isChoice={answer.type === 'choice'}
        />
      )}
    </article>
  );
}
