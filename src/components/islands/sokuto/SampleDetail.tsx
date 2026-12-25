import type { JSX } from 'preact';
import type { SokutoQuestion, SokutoSample } from '../../../lib/sokuto/types';

/** 質問の種類の表示名。 */
const TYPE_LABELS: Readonly<Record<SokutoQuestion['type'], string>> = {
  choice: 'Choice (候補選択)',
  score: 'Score (段階評価)',
  noul: 'Noul (真偽確率)',
};

interface SampleDetailProps {
  readonly sample: SokutoSample;
}

/**
 * 選んだ例文の内容。モデルに渡す State と、質問を示す。
 *
 * @returns 例文の内容の JSX 要素。
 */
export default function SampleDetail({
  sample,
}: SampleDetailProps): JSX.Element {
  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-input-heading"
    >
      <h2
        id="sokuto-input-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        入力: {sample.title}
      </h2>
      <p class="text-xs leading-relaxed text-text-secondary">{sample.note}</p>

      <div class="space-y-1.5">
        <h3 class="font-mono text-xs font-semibold text-text-primary">State</h3>
        <p class="rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-text-primary">
          {sample.state}
        </p>
      </div>

      <div class="space-y-3">
        <h3 class="font-mono text-xs font-semibold text-text-primary">質問</h3>
        {Object.entries(sample.questions).map(([id, question]) => (
          <div
            key={id}
            class="space-y-1.5 rounded-lg border border-border-subtle bg-surface-subtle/30 px-3 py-2"
          >
            <p class="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs">
              <span class="font-semibold text-text-primary">{id}</span>
              <span class="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] text-text-secondary max-sm:text-xs">
                {TYPE_LABELS[question.type]}
              </span>
            </p>
            <p class="text-sm text-text-primary">{question.instructions}</p>
            {question.type === 'choice' && (
              <dl class="space-y-1 text-xs">
                {Object.entries(question.criteria).map(([key, description]) => (
                  <div key={key} class="flex flex-wrap gap-x-2">
                    <dt class="font-mono font-semibold text-text-primary">
                      {key}
                    </dt>
                    <dd class="min-w-0 text-text-secondary">{description}</dd>
                  </div>
                ))}
              </dl>
            )}
            {question.type === 'score' && (
              <ol class="list-inside list-decimal space-y-0.5 text-xs text-text-secondary marker:font-mono">
                {question.criteria.map((level, index) => (
                  <li key={index} value={index}>
                    {level}
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
