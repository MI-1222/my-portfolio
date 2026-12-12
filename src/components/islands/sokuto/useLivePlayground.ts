import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  draftFromSample,
  draftToSample,
  nextQuestionId,
  type Draft,
  type QuestionDraft,
} from '../../../lib/sokuto/draft';
import { createLiveClient, LiveApiError } from '../../../lib/sokuto/liveApi';
import {
  createLiveController,
  type LiveControllerState,
} from '../../../lib/sokuto/liveController';
import { SOKUTO_INPUT_LIMITS, buildRequest } from '../../../lib/sokuto/request';
import type {
  GatingMode,
  JudgeRequest,
  SokutoSample,
} from '../../../lib/sokuto/types';
import { requestTurnstileToken } from '../../../lib/sokuto/turnstileWidget';

/** 空の質問の下書き。ID は、既存の質問と重複しないものを付ける。 */
function emptyQuestion(existing: readonly QuestionDraft[]): QuestionDraft {
  return {
    id: nextQuestionId(existing.map((question) => question.id)),
    type: 'choice',
    instructions: '',
    criteriaText: '',
  };
}

/** ライブ推論の画面の状態と操作。 */
export interface LivePlayground {
  /** コントローラーの状態 (API の状態、判定の状況)。 */
  readonly controller: LiveControllerState;
  readonly draft: Draft;
  readonly gatingMode: GatingMode;
  /** 下書きの検査で見つかった誤り。判定を押した後に更新する。 */
  readonly draftErrors: readonly string[];
  /** 直近に判定した要求。結果の表示で、質問の並びと文に使う。 */
  readonly lastRequest: JudgeRequest | undefined;
  readonly canAddQuestion: boolean;
  readonly setState: (state: string) => void;
  readonly updateQuestion: (
    index: number,
    patch: Partial<QuestionDraft>,
  ) => void;
  readonly addQuestion: () => void;
  readonly removeQuestion: (index: number) => void;
  readonly loadSample: (sample: SokutoSample) => void;
  readonly setGatingMode: (mode: GatingMode) => void;
  /** 実行の準備。Turnstile の確認を、`container` に描画する。 */
  readonly prepare: (container: HTMLElement) => void;
  readonly judge: () => void;
}

/**
 * ライブ推論の画面の状態を持つフック。マウントした時点で、API の状態を取得する。
 * (通信は、利用者がライブ推論に切り替えるまで行わない。)
 *
 * @param samples 例文の一覧。1 件以上であること。
 * @returns 状態と操作。
 */
export function useLivePlayground(
  samples: readonly SokutoSample[],
): LivePlayground {
  const controller = useMemo(
    () =>
      createLiveController({
        client: createLiveClient(),
        schedule: (callback, delayMs) => {
          const id = window.setTimeout(callback, delayMs);
          return () => window.clearTimeout(id);
        },
        now: () => Date.now(),
      }),
    [],
  );
  const [, setVersion] = useState(0);
  useEffect(() => {
    const unsubscribe = controller.subscribe(() =>
      setVersion((version) => version + 1),
    );
    void controller.refresh();
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const first = samples[0];
  if (first === undefined) {
    throw new Error('例文が 1 件もありません。');
  }
  const [draft, setDraft] = useState<Draft>(() => draftFromSample(first));
  const [gatingMode, setGatingMode] = useState<GatingMode>('default');
  const [draftErrors, setDraftErrors] = useState<readonly string[]>([]);
  const [lastRequest, setLastRequest] = useState<JudgeRequest | undefined>();

  return {
    controller: controller.getState(),
    draft,
    gatingMode,
    draftErrors,
    lastRequest,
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
    setGatingMode,
    prepare: (container) => {
      void controller.prepare(async () => {
        let siteKey = controller.getState().status?.turnstileSiteKey;
        if (siteKey === undefined || siteKey === '') {
          await controller.refresh();
          siteKey = controller.getState().status?.turnstileSiteKey;
        }
        if (siteKey === undefined || siteKey === '') {
          // 状態の取得の失敗 (一時停止中、通信の失敗など) は、その `code` のまま知らせる。
          const code = controller.getState().errorCode;
          throw code === undefined
            ? new Error('Turnstile のサイトキーを取得できませんでした。')
            : new LiveApiError(0, code, '状態を取得できませんでした。');
        }
        return requestTurnstileToken(container, siteKey);
      });
    },
    judge: () => {
      const result = draftToSample(draft);
      if (!result.ok) {
        setDraftErrors(result.errors);
        return;
      }
      setDraftErrors([]);
      const request = buildRequest(result.value, 'tier1', gatingMode);
      setLastRequest(request);
      void controller.judge(request);
    },
  };
}
