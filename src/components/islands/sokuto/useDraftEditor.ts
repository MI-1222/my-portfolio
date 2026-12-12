import { useState } from 'preact/hooks';
import {
  draftFromSample,
  draftToSample,
  nextQuestionId,
  type Draft,
  type QuestionDraft,
} from '../../../lib/sokuto/draft';
import { SOKUTO_INPUT_LIMITS, buildRequest } from '../../../lib/sokuto/request';
import type {
  GatingMode,
  JudgeRequest,
  SokutoSample,
  Tier,
} from '../../../lib/sokuto/types';

/** 空の質問の下書き。ID は、既存の質問と重複しないものを付ける。 */
function emptyQuestion(existing: readonly QuestionDraft[]): QuestionDraft {
  return {
    id: nextQuestionId(existing.map((question) => question.id)),
    type: 'choice',
    instructions: '',
    criteriaText: '',
  };
}

/** 入力の下書きの状態と操作。 */
export interface DraftEditor {
  readonly draft: Draft;
  /** 下書きの検査で見つかった誤り。{@link DraftEditor.createRequest} を呼ぶたびに更新する。 */
  readonly draftErrors: readonly string[];
  readonly canAddQuestion: boolean;
  readonly setState: (state: string) => void;
  readonly updateQuestion: (
    index: number,
    patch: Partial<QuestionDraft>,
  ) => void;
  readonly addQuestion: () => void;
  readonly removeQuestion: (index: number) => void;
  /** 例文を下書きに読み込む。誤りの表示は消す。 */
  readonly loadSample: (sample: SokutoSample) => void;
  /**
   * 下書きを検査し、通れば判定の要求を作る。
   * 誤りがあれば、{@link DraftEditor.draftErrors} に反映して `undefined` を返す。
   * 直近の描画の時点の下書きを検査する。`setState` などの直後に同じ処理の中で呼ぶと、更新前の下書きを見る。
   */
  readonly createRequest: (
    tier: Tier,
    gatingMode: GatingMode,
  ) => JudgeRequest | undefined;
}

/**
 * 入力の下書きを編集するフック。ライブ推論と WASM モードが共有する。
 *
 * @param samples 例文の一覧。1 件以上であること。先頭の例文が、下書きの初期値になる。
 * @returns 状態と操作。
 */
export function useDraftEditor(samples: readonly SokutoSample[]): DraftEditor {
  const first = samples[0];
  if (first === undefined) {
    throw new Error('例文が 1 件もありません。');
  }
  const [draft, setDraft] = useState<Draft>(() => draftFromSample(first));
  const [draftErrors, setDraftErrors] = useState<readonly string[]>([]);

  return {
    draft,
    draftErrors,
    canAddQuestion: draft.questions.length < SOKUTO_INPUT_LIMITS.maxQuestions,
    setState: (state) => setDraft((current) => ({ ...current, state })),
    updateQuestion: (index, patch) =>
      setDraft((current) => ({
        ...current,
        questions: current.questions.map((question, position) =>
          position === index ? { ...question, ...patch } : question,
        ),
      })),
    addQuestion: () =>
      setDraft((current) =>
        current.questions.length >= SOKUTO_INPUT_LIMITS.maxQuestions
          ? current
          : {
              ...current,
              questions: [
                ...current.questions,
                emptyQuestion(current.questions),
              ],
            },
      ),
    removeQuestion: (index) =>
      setDraft((current) => ({
        ...current,
        questions: current.questions.filter(
          (_, position) => position !== index,
        ),
      })),
    loadSample: (sample) => {
      setDraft(draftFromSample(sample));
      setDraftErrors([]);
    },
    createRequest: (tier, gatingMode) => {
      const result = draftToSample(draft);
      if (!result.ok) {
        setDraftErrors(result.errors);
        return undefined;
      }
      setDraftErrors([]);
      return buildRequest(result.value, tier, gatingMode);
    },
  };
}
