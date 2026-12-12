/**
 * 例文ごとの「想定する答え」の表示と、結果との比較。DOM に触れない。
 *
 * 想定は正解データではない。例文の設計と、文と質問だけを見て独立に答えた複数の注釈の一致から決めた、
 * 結果を読むための目安である。結果が想定から外れても、モデルの誤りとは限らない。
 */
import { requestKey } from './request';
import type {
  ExpectedAnswer,
  JudgeRequest,
  SokutoAnswer,
  SokutoSample,
} from './types';

/** 想定との比較の結果。`unknown` は、比べられない場合 (想定が決まらない、回答の情報が足りない)。 */
export type Verdict = 'match' | 'mismatch' | 'unknown';

/** 画面に出す、想定と比較の結果。 */
export interface ExpectationView {
  /** 想定の文。 */
  readonly text: string;
  readonly verdict: Verdict;
  /** 比較の結果の文。`unknown` のときは `undefined`。色だけで伝えないため、文で示す。 */
  readonly verdictLabel: string | undefined;
}

/** Score の期待値が、想定の範囲の両端から外れてよい幅 (段階の半分)。 */
const SCORE_TOLERANCE = 0.5;

const VERDICT_LABELS: Readonly<Record<'match' | 'mismatch', string>> = {
  match: '想定どおり',
  mismatch: '想定と異なる',
};

function view(text: string, verdict: Verdict): ExpectationView {
  return {
    text,
    verdict,
    verdictLabel: verdict === 'unknown' ? undefined : VERDICT_LABELS[verdict],
  };
}

/**
 * 想定の文を作り、回答と比べる。
 *
 * - Choice: 回答の候補が、妥当な候補のどれかなら `match`。
 * - 当てはまる候補なし: 回答の経路が `fallback` なら `match`、そうでなければ `mismatch`。経路が無ければ `unknown`。
 * - Score: 期待値が、想定の範囲の両端から {@link SCORE_TOLERANCE} 以内なら `match`。
 * - 決められない: 常に `unknown`。
 * - 回答の種類が想定の種類と食い違う場合は、`unknown`。
 *
 * @param expected 想定する答え。
 * @param answer 回答。
 * @returns 想定の文と、比較の結果。
 */
export function evaluateExpectation(
  expected: ExpectedAnswer,
  answer: SokutoAnswer,
): ExpectationView {
  switch (expected.kind) {
    case 'choice': {
      const others = expected.acceptable.filter((key) => key !== expected.best);
      const text =
        expected.best === undefined
          ? `想定: ${expected.acceptable.join(' または ')}`
          : others.length === 0
            ? `想定: ${expected.best}`
            : `想定: ${expected.best} (${others.join('、')} も妥当)`;
      if (answer.type !== 'choice') {
        return view(text, 'unknown');
      }
      return view(
        text,
        expected.acceptable.includes(answer.choice) ? 'match' : 'mismatch',
      );
    }
    case 'no-fit': {
      const text = '想定: 当てはまる候補なし (経路はフォールバックになること)';
      const route = answer.gating?.route;
      if (route === undefined) {
        return view(text, 'unknown');
      }
      return view(text, route === 'fallback' ? 'match' : 'mismatch');
    }
    case 'score': {
      const range =
        expected.min === expected.max
          ? `${expected.min}`
          : `${expected.min}〜${expected.max}`;
      const text = `想定: 段階 ${range}`;
      if (answer.type !== 'score') {
        return view(text, 'unknown');
      }
      const inRange =
        answer.score >= expected.min - SCORE_TOLERANCE &&
        answer.score <= expected.max + SCORE_TOLERANCE;
      return view(text, inRange ? 'match' : 'mismatch');
    }
    case 'undetermined':
      return view(`想定: 決められない (${expected.reason})`, 'unknown');
  }
}

/** 階層とゲーティングを除いた、State と質問だけの鍵。例文との照合に使う。 */
function contentKey(
  request: Pick<JudgeRequest, 'state' | 'questions'>,
): string {
  return requestKey({
    tier: 'tier1',
    state: request.state,
    questions: request.questions,
  });
}

/**
 * 要求が、例文と同じ State と質問 (候補の並びを含む) なら、その例文の想定を返す。
 * 階層とゲーティングの設定は、照合に使わない。利用者が入力を編集した要求には、想定を返さない。
 *
 * @param request 判定の要求。
 * @param candidates 照合する例文の一覧。
 * @returns 質問の ID ごとの想定。一致する例文が無い、または想定を持たない場合は `undefined`。
 */
export function findExpectations(
  request: JudgeRequest,
  candidates: readonly SokutoSample[],
): SokutoSample['expected'] {
  const key = contentKey(request);
  return candidates.find((sample) => contentKey(sample) === key)?.expected;
}
