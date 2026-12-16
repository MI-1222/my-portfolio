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

/** 下書きと、質問の欄ごとの識別用の番号。 */
interface EditorState {
  readonly draft: Draft;
  /** `draft.questions` と同じ並びの番号。質問の ID は利用者が書き換えるため、欄を見分ける `key` には使えない。 */
  readonly keys: readonly number[];
  /** 次の質問に振る番号。 */
  readonly nextKey: number;
}

/** 下書きから、番号を振った状態を作る。 */
function editorStateOf(draft: Draft, firstKey: number): EditorState {
  return {
    draft,
    keys: draft.questions.map((_, index) => firstKey + index),
    nextKey: firstKey + draft.questions.length,
  };
}

/** 入力の下書きの状態と操作。 */
export interface DraftEditor {
  readonly draft: Draft;
  /**
   * 質問の欄ごとの番号。`draft.questions` と同じ並びで、質問を削除しても残った欄の番号は変わらない。
   * 欄の `key` に使うと、削除した欄だけが取り除かれ、他の欄の入力の状態と DOM が引き継がれる。
   */
  readonly questionKeys: readonly number[];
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
  /** 誤りの表示を消す。モードを切り替えたとき、別のモードで出た誤りを引き継がないために使う。 */
  readonly clearErrors: () => void;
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
  const [state, setState] = useState<EditorState>(() =>
    editorStateOf(draftFromSample(first), 0),
  );
  const { draft } = state;
  const [draftErrors, setDraftErrors] = useState<readonly string[]>([]);

  return {
    draft,
    questionKeys: state.keys,
    draftErrors,
    canAddQuestion: draft.questions.length < SOKUTO_INPUT_LIMITS.maxQuestions,
    setState: (text) =>
      setState((current) => ({
        ...current,
        draft: { ...current.draft, state: text },
      })),
    updateQuestion: (index, patch) =>
      setState((current) => ({
        ...current,
        draft: {
          ...current.draft,
          questions: current.draft.questions.map((question, position) =>
            position === index ? { ...question, ...patch } : question,
          ),
        },
      })),
    addQuestion: () =>
      setState((current) =>
        current.draft.questions.length >= SOKUTO_INPUT_LIMITS.maxQuestions
          ? current
          : {
              draft: {
                ...current.draft,
                questions: [
                  ...current.draft.questions,
                  emptyQuestion(current.draft.questions),
                ],
              },
              keys: [...current.keys, current.nextKey],
              nextKey: current.nextKey + 1,
            },
      ),
    removeQuestion: (index) =>
      setState((current) => ({
        ...current,
        draft: {
          ...current.draft,
          questions: current.draft.questions.filter(
            (_, position) => position !== index,
          ),
        },
        keys: current.keys.filter((_, position) => position !== index),
      })),
    clearErrors: () => setDraftErrors([]),
    loadSample: (sample) => {
      setState((current) =>
        editorStateOf(draftFromSample(sample), current.nextKey),
      );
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
