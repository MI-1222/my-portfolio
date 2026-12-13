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

/**
 * 想定との比較の結果。
 *
 * - `match`: 答えが想定に合い、判定を採用できる経路 (フォールバック以外) だった。
 *   迷うべき入力では、高確信 (自動実行) でなく、答えが妥当な候補だった。
 * - `held`: 答えは想定に合うが、経路がフォールバックで、判定は採用されない。
 *   迷うべき入力では、高確信ではないが、答えが想定外の候補だった。
 * - `mismatch`: 答えが想定に合わない。迷うべき入力では、高確信で答えた。
 * - `unknown`: 比べられない (想定が決まらない、回答の情報が足りない)。
 */
export type Verdict = 'match' | 'held' | 'mismatch' | 'unknown';

/** 画面に出す、想定と比較の結果。 */
export interface ExpectationView {
  /** 想定の文。 */
  readonly text: string;
  readonly verdict: Verdict;
  /** 比較の結果の文。`unknown` のときは `undefined`。色だけで伝えないため、文で示す。 */
  readonly verdictLabel: string | undefined;
}

/** Score の期待値が、想定の範囲の両端から外れてよい幅 (段階の半分)。 */
export const SCORE_TOLERANCE = 0.5;

const MATCH_LABEL = '想定どおり';
const MISMATCH_LABEL = '想定と異なる';

function view(
  text: string,
  verdict: Verdict,
  heldLabel = '想定内だが、判定は保留',
  label?: string,
): ExpectationView {
  const labels: Record<Verdict, string | undefined> = {
    match: MATCH_LABEL,
    held: heldLabel,
    mismatch: MISMATCH_LABEL,
    unknown: undefined,
  };
  return { text, verdict, verdictLabel: label ?? labels[verdict] };
}

/**
 * 迷うべき入力への回答を、経路と答えで比べる。
 * 高確信 (`auto_execute`) なら、答えを問わず `mismatch`。
 * 高確信でなく、答えが妥当な候補なら `match`、想定外の候補なら `held` (高確信ではないが、候補は想定外)。
 * 経路が無ければ `unknown`。
 */
function evaluateHedge(
  expected: Extract<ExpectedAnswer, { kind: 'choice' }>,
  answer: SokutoAnswer,
): ExpectationView {
  const text = `想定: 高確信にならないこと (迷うべき入力。妥当な候補: ${expected.acceptable.join(' または ')})`;
  const route = answer.gating?.route;
  if (answer.type !== 'choice' || route === undefined) {
    return view(text, 'unknown');
  }
  if (route === 'auto_execute') {
    return view(text, 'mismatch', undefined, '迷うべき入力に、高確信で答えた');
  }
  return expected.acceptable.includes(answer.choice)
    ? view(text, 'match', undefined, '想定どおり (高確信にならなかった)')
    : view(text, 'held', '高確信ではないが、候補は想定外');
}

/**
 * 想定の文を作り、回答と比べる。
 *
 * - 迷うべき入力 (`hedge`): 経路が `auto_execute` なら `mismatch`。それ以外で、答えが妥当な候補なら `match`、想定外の候補なら `held`。経路が無ければ `unknown`。
 * - Choice: 回答の候補が、妥当な候補のどれかなら、経路がフォールバック以外で `match`、フォールバックで `held`。そうでなければ `mismatch`。
 * - 当てはまる候補なし: 経路が `fallback` で OOD と判定されていれば `match`、OOD でなければ `held`、`fallback` 以外は `mismatch`。経路が無ければ `unknown`。
 * - Score: 期待値が、想定の範囲の両端から {@link SCORE_TOLERANCE} 以内なら、Choice と同じく経路で `match` か `held`。外れれば `mismatch`。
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
      if (expected.hedge === true) {
        return evaluateHedge(expected, answer);
      }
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
      if (!expected.acceptable.includes(answer.choice)) {
        return view(text, 'mismatch');
      }
      return view(
        text,
        answer.gating?.route === 'fallback' ? 'held' : 'match',
        '候補は想定内、判定は保留',
      );
    }
    case 'no-fit': {
      const text =
        '想定: 当てはまる候補なし (OOD として、経路がフォールバックになること)';
      const gating = answer.gating;
      if (gating === undefined) {
        return view(text, 'unknown');
      }
      if (gating.route !== 'fallback') {
        return view(text, 'mismatch');
      }
      return view(
        text,
        gating.is_ood ? 'match' : 'held',
        '保留だが、OOD ではない',
      );
    }
    case 'score': {
      const range =
        expected.min === expected.max
          ? `${expected.min}`
          : `${expected.min}〜${expected.max}`;
      const text = `想定: 段階 ${range} (前後 ${SCORE_TOLERANCE} まで許容)`;
      if (answer.type !== 'score') {
        return view(text, 'unknown');
      }
      const inRange =
        answer.score >= expected.min - SCORE_TOLERANCE &&
        answer.score <= expected.max + SCORE_TOLERANCE;
      if (!inRange) {
        return view(text, 'mismatch');
      }
      return view(
        text,
        answer.gating?.route === 'fallback' ? 'held' : 'match',
        '段階は想定内、判定は保留',
      );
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
