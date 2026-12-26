import type { JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { LITERAL_FIELD_PROPS } from '../literalFieldProps';
import { SAMPLE_KINDS } from '../../../data/sokuto/samples';
import type { Draft, QuestionDraft } from '../../../lib/sokuto/draft';
import { SOKUTO_INPUT_LIMITS } from '../../../lib/sokuto/request';
import type { QuestionType, SokutoSample } from '../../../lib/sokuto/types';
import SelectField from './SelectField';
import { TOUCH_TARGET_CLASS } from './touchTarget';
import { unavailableButtonProps } from '../unavailableButton';

/** 質問の種類の選択肢。 */
const TYPE_OPTIONS: readonly { value: QuestionType; label: string }[] = [
  { value: 'choice', label: 'Choice (候補から選ぶ)' },
  { value: 'score', label: 'Score (段階から選ぶ)' },
  { value: 'noul', label: 'Noul (真偽の確率)' },
];

/** 種類ごとの、候補の欄の説明と入力例。 */
const CRITERIA_HELP: Readonly<
  Record<QuestionType, { label: string; hint: string; placeholder: string }>
> = {
  choice: {
    label: '候補',
    hint: '1行に1つ、「識別子: 説明」の形で書く。',
    placeholder: 'high: 業務が止まっている\nlow: 軽微な不具合',
  },
  score: {
    label: '段階',
    hint: '1行に1つ、低い段階から高い段階の順に説明を書く(2〜10行)。',
    placeholder: '低い\n中\n高い',
  },
  noul: { label: '', hint: '', placeholder: '' },
};

/** 入力欄の共通のクラス。 */
const FIELD_CLASS =
  'w-full rounded-lg border border-border-subtle bg-surface-subtle/30 px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring';

/**
 * 複数行の入力欄のクラス。内容に合わせて高さが伸びる (`field-sizing: content`)。
 * 対応していないブラウザでは、`rows` の行数のままで、はみ出した分は欄の中をスクロールして読む。
 */
const TEXTAREA_CLASS = `${FIELD_CLASS} field-sizing-content max-h-96`;

/** ボタンの共通のクラス。 */
const BUTTON_CLASS = `${TOUCH_TARGET_CLASS} inline-flex items-center rounded-lg border border-border-subtle px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors not-aria-disabled:hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring not-aria-disabled:cursor-pointer aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;

/** 文字数 (コードポイント)。 */
function countChars(text: string): number {
  return [...text].length;
}

interface LiveInputFormProps {
  readonly draft: Draft;
  /** 質問の欄ごとの番号。`draft.questions` と同じ並びで、欄の `key` に使う。 */
  readonly questionKeys: readonly number[];
  readonly samples: readonly SokutoSample[];
  readonly errors: readonly string[];
  readonly canAddQuestion: boolean;
  /** 判定を実行できるか。 */
  readonly canJudge: boolean;
  readonly judging: boolean;
  readonly onStateChange: (state: string) => void;
  readonly onQuestionChange: (
    index: number,
    patch: Partial<QuestionDraft>,
  ) => void;
  readonly onAddQuestion: () => void;
  readonly onRemoveQuestion: (index: number) => void;
  readonly onLoadSample: (sample: SokutoSample) => void;
  readonly onJudge: () => void;
}

/**
 * ライブ推論の入力欄。State と質問 (最大 3 つ) を入力し、例文から読み込める。
 *
 * @returns 入力欄の JSX 要素。
 */
export default function LiveInputForm({
  draft,
  questionKeys,
  samples,
  errors,
  canAddQuestion,
  canJudge,
  judging,
  onStateChange,
  onQuestionChange,
  onAddQuestion,
  onRemoveQuestion,
  onLoadSample,
  onJudge,
}: LiveInputFormProps): JSX.Element {
  const limits = SOKUTO_INPUT_LIMITS;
  const stateLength = countChars(draft.state);
  const questionRefs = useRef(new Map<number, HTMLFieldSetElement>());
  // 質問を削除すると、押したボタンごと欄が消えてフォーカスが失われる。削除した位置に来た欄へ、描画の直後 (画面の更新の前) に移す。
  const focusPosition = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const position = focusPosition.current;
    focusPosition.current = undefined;
    if (position === undefined) {
      return;
    }
    const key = questionKeys[Math.min(position, questionKeys.length - 1)];
    if (key !== undefined) {
      questionRefs.current.get(key)?.focus();
    }
  }, [questionKeys]);
  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-live-input-heading"
    >
      <h2
        id="sokuto-live-input-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        入力
      </h2>

      <div class="space-y-1">
        <label
          for="sokuto-live-sample"
          class="block text-xs font-semibold text-text-primary"
        >
          例文から読み込む
        </label>
        <SelectField
          id="sokuto-live-sample"
          class={FIELD_CLASS}
          value=""
          onChange={(event) => {
            const sample = samples.find(
              (item) => item.id === event.currentTarget.value,
            );
            if (sample !== undefined) {
              onLoadSample(sample);
            }
            event.currentTarget.value = '';
          }}
        >
          <option value="">選んでください</option>
          {SAMPLE_KINDS.map(({ kind, label }) => (
            <optgroup key={kind} label={label}>
              {samples
                .filter((sample) => sample.kind === kind)
                .map((sample) => (
                  <option key={sample.id} value={sample.id}>
                    {sample.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectField>
      </div>

      <div class="space-y-1">
        <label
          for="sokuto-live-state"
          class="block text-xs font-semibold text-text-primary"
        >
          State (状況の文)
        </label>
        <textarea
          id="sokuto-live-state"
          rows={4}
          class={TEXTAREA_CLASS}
          value={draft.state}
          onInput={(event) => onStateChange(event.currentTarget.value)}
        />
        <p class="text-right font-mono text-[11px] text-text-muted max-sm:text-xs">
          {stateLength} / {limits.stateChars}文字
        </p>
      </div>

      {draft.questions.map((question, index) => {
        const help = CRITERIA_HELP[question.type];
        const prefix = `sokuto-live-q${index}`;
        const questionKey = questionKeys[index] ?? index;
        return (
          <fieldset
            key={questionKey}
            ref={(element) => {
              if (element === null) {
                questionRefs.current.delete(questionKey);
              } else {
                questionRefs.current.set(questionKey, element);
              }
            }}
            tabIndex={-1}
            class="min-w-0 scroll-mt-20 space-y-3 rounded-lg border border-border-subtle p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <legend class="px-1 text-xs font-semibold text-text-primary">
              質問{index + 1}
            </legend>
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="space-y-1">
                <label
                  for={`${prefix}-id`}
                  class="block text-xs text-text-secondary"
                >
                  質問のID
                </label>
                {/* 質問の ID は大文字と小文字を区別するため、自動の大文字化と修正を無効にする。 */}
                <input
                  {...LITERAL_FIELD_PROPS}
                  id={`${prefix}-id`}
                  type="text"
                  class={`${FIELD_CLASS} ${TOUCH_TARGET_CLASS}`}
                  value={question.id}
                  onInput={(event) =>
                    onQuestionChange(index, { id: event.currentTarget.value })
                  }
                />
              </div>
              <div class="space-y-1">
                <label
                  for={`${prefix}-type`}
                  class="block text-xs text-text-secondary"
                >
                  種類
                </label>
                <SelectField
                  id={`${prefix}-type`}
                  class={FIELD_CLASS}
                  value={question.type}
                  onChange={(event) =>
                    onQuestionChange(index, {
                      type: event.currentTarget.value as QuestionType,
                    })
                  }
                >
                  {TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            <div class="space-y-1">
              <label
                for={`${prefix}-instructions`}
                class="block text-xs text-text-secondary"
              >
                指示文
              </label>
              <textarea
                id={`${prefix}-instructions`}
                rows={2}
                class={TEXTAREA_CLASS}
                value={question.instructions}
                onInput={(event) =>
                  onQuestionChange(index, {
                    instructions: event.currentTarget.value,
                  })
                }
              />
            </div>
            {question.type !== 'noul' && (
              <div class="space-y-1">
                <label
                  for={`${prefix}-criteria`}
                  class="block text-xs text-text-secondary"
                >
                  {help.label}
                </label>
                {/* 「識別子: 説明」の形で書き、識別子は大文字と小文字を区別するため、同じく無効にする。 */}
                <textarea
                  {...LITERAL_FIELD_PROPS}
                  id={`${prefix}-criteria`}
                  rows={4}
                  class={`${TEXTAREA_CLASS} font-mono`}
                  placeholder={help.placeholder}
                  aria-describedby={`${prefix}-criteria-hint`}
                  value={question.criteriaText}
                  onInput={(event) =>
                    onQuestionChange(index, {
                      criteriaText: event.currentTarget.value,
                    })
                  }
                />
                <p
                  id={`${prefix}-criteria-hint`}
                  class="text-[11px] text-text-muted max-sm:text-xs"
                >
                  {help.hint}
                </p>
              </div>
            )}
            {draft.questions.length > 1 && (
              <button
                type="button"
                class={BUTTON_CLASS}
                onClick={() => {
                  focusPosition.current = index;
                  onRemoveQuestion(index);
                }}
              >
                この質問を削除
              </button>
            )}
          </fieldset>
        );
      })}

      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          class={BUTTON_CLASS}
          {...unavailableButtonProps(!canAddQuestion, onAddQuestion)}
        >
          質問を追加({draft.questions.length} / {limits.maxQuestions})
        </button>
      </div>
      <p class="text-[11px] leading-relaxed text-text-muted max-sm:text-xs">
        State, 指示文, 候補の説明 の合計は{limits.totalChars}
        文字までです。候補は1つの質問に{limits.maxCandidates}個までです。
      </p>

      {errors.length > 0 && (
        <div
          role="alert"
          class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-xs text-text-primary"
        >
          <ul class="list-disc space-y-1 pl-4">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        {...unavailableButtonProps(!canJudge, onJudge)}
        class={`${TOUCH_TARGET_CLASS} inline-flex items-center rounded-lg border border-accent-green bg-accent-green/10 px-4 py-2 text-sm font-semibold text-text-primary transition-colors not-aria-disabled:cursor-pointer not-aria-disabled:hover:bg-accent-green/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
      >
        {judging ? '判定しています…' : '判定する'}
      </button>
      {!canJudge && !judging && (
        <p class="text-[11px] text-text-muted max-sm:text-xs">
          状態が「準備完了」になると、判定できます。
        </p>
      )}
    </section>
  );
}
