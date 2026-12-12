/**
 * 判定の要求の組み立てと、比較・検査。
 * 事前計算を作るスクリプトと、Playground の画面が、同じ関数で要求を作る。
 */
import type {
  GatingMode,
  GatingOverride,
  JudgeRequest,
  SokutoQuestion,
  SokutoQuestions,
  SokutoSample,
  Tier,
} from './types';

/** Tier 1 の「調整後」の正規化自由エネルギーの閾値。 */
export const TUNED_ENERGY_THRESHOLD = 2.5;

/**
 * 入力の上限。Playground のライブ推論で受け付ける範囲として決めた値で、`sokuto-server` の既定の上限 (質問 128 個、State 65,536 文字など) より狭い。
 * 例文は、この範囲に収める。
 */
export const SOKUTO_INPUT_LIMITS = {
  /** State の文字数 (コードポイント)。 */
  stateChars: 1000,
  /** 質問の数の下限と上限。 */
  minQuestions: 1,
  maxQuestions: 3,
  /** 質問ごとの候補の数の上限。 */
  maxCandidates: 16,
  /** State、指示文、候補・段階の説明文の合計の文字数 (コードポイント)。 */
  totalChars: 2500,
} as const;

/**
 * 階層ごとに選べるゲーティングの設定を返す。
 * Tier 2 は、配布物の設定が OOD の閾値を既に持つため、調整後の設定を用意しない。
 *
 * @param tier 階層。
 * @returns 選べる設定。先頭が既定値。
 */
export function availableGatingModes(tier: Tier): readonly GatingMode[] {
  return tier === 'tier1' ? ['default', 'tuned'] : ['default'];
}

/**
 * 階層とゲーティングの設定の選び方から、サーバーへ送る `gating` を返す。
 *
 * @param tier 階層。
 * @param mode 設定の選び方。
 * @returns 既定値では `undefined` (サーバーの既定値に任せる)。調整後では、置き換える項目。
 * @throws {RangeError} その階層に無い設定を選んだ場合。
 */
export function gatingFor(
  tier: Tier,
  mode: GatingMode,
): GatingOverride | undefined {
  if (!availableGatingModes(tier).includes(mode)) {
    throw new RangeError(
      `${tier} には、ゲーティングの設定 '${mode}' がありません。`,
    );
  }
  return mode === 'tuned'
    ? { energy_threshold: TUNED_ENERGY_THRESHOLD }
    : undefined;
}

/**
 * 例文から判定の要求を作る。既定値では `gating` の項目を持たない。
 *
 * @param sample 例文。
 * @param tier 階層。
 * @param mode ゲーティングの設定の選び方。
 * @returns 判定の要求。
 * @throws {RangeError} その階層に無い設定を選んだ場合。
 */
export function buildRequest(
  sample: Pick<SokutoSample, 'state' | 'questions'>,
  tier: Tier,
  mode: GatingMode,
): JudgeRequest {
  const gating = gatingFor(tier, mode);
  const base = { tier, state: sample.state, questions: sample.questions };
  return gating === undefined ? base : { ...base, gating };
}

/**
 * サーバーへ送る本文を返す。階層はサーバーの側 (どのモデルを読んだか) で決まるため含めない。
 *
 * @param request 判定の要求。
 * @returns `state`、`questions`、`gating` (ある場合だけ) を持つ本文。
 */
export function toWireBody(request: JudgeRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    state: request.state,
    questions: request.questions,
  };
  if (request.gating !== undefined) {
    body.gating = request.gating;
  }
  return body;
}

/**
 * 要求を比べるための鍵を返す。同じ鍵の要求は、同じ判定になる。
 *
 * - 質問の項目と `gating` の項目の並びは、鍵に影響しない。
 * - 候補の並び (`criteria` の鍵の順) は、鍵に影響する。sokuto は候補の順で結果が変わりうるため、並べ替えた要求を同じとみなさない。
 * - 空の `gating` は、省略と同じ扱いにする (サーバーが同じ結果を返すため)。
 *
 * @param request 判定の要求。
 * @returns 比較用の文字列。
 * @throws {TypeError} `gating` に有限でない数がある場合。
 */
export function requestKey(request: JudgeRequest): string {
  const questions = Object.entries(request.questions)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([id, question]) => [id, normalizeQuestion(question)]);
  return JSON.stringify([
    request.tier,
    request.state,
    questions,
    normalizeGating(request.gating),
  ]);
}

/**
 * 質問を、項目の並びが決まった形にそろえる。`criteria` の中の並びは変えない。
 *
 * @param question 質問。
 * @returns 項目を `type`、`instructions`、`criteria` の順に並べた値。
 */
function normalizeQuestion(question: SokutoQuestion): unknown {
  return 'criteria' in question
    ? [question.type, question.instructions, question.criteria]
    : [question.type, question.instructions];
}

/**
 * `gating` を、項目をキーの順に並べた配列にそろえる。空の `gating` は省略と同じ `null` にする。
 *
 * @param gating ゲーティングの設定。
 * @returns キーと値の組の配列。省略または空なら `null`。
 * @throws {TypeError} 有限でない数がある場合。JSON にすると `null` になり、別の値と区別できなくなるため。
 */
function normalizeGating(
  gating: GatingOverride | undefined,
): (readonly [string, unknown])[] | null {
  if (gating === undefined) {
    return null;
  }
  const entries = Object.entries(gating)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  for (const [key, value] of entries) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError(`gating.${key} が有限の数ではありません。`);
    }
  }
  return entries.length === 0 ? null : entries;
}

/**
 * 2 つの要求が同じ判定になるかを返す。
 *
 * @param left 一方の要求。
 * @param right もう一方の要求。
 * @returns {@link requestKey} が等しければ `true`。
 */
export function isSameRequest(
  left: JudgeRequest,
  right: JudgeRequest,
): boolean {
  return requestKey(left) === requestKey(right);
}

/**
 * 入力が上限を超えていないかを調べる。文字数はコードポイントで数える。
 *
 * @param state State。
 * @param questions 質問。
 * @returns 上限を超えている点の説明。問題が無ければ空の配列。
 */
export function checkInputLimits(
  state: string,
  questions: SokutoQuestions,
): string[] {
  const violations: string[] = [];
  const limits = SOKUTO_INPUT_LIMITS;

  const stateLength = countChars(state);
  if (stateLength > limits.stateChars) {
    violations.push(
      `State が ${stateLength} 文字で、上限の ${limits.stateChars} 文字を超えています。`,
    );
  }

  const entries = Object.entries(questions);
  if (
    entries.length < limits.minQuestions ||
    entries.length > limits.maxQuestions
  ) {
    violations.push(
      `質問が ${entries.length} 個で、${limits.minQuestions}〜${limits.maxQuestions} 個の範囲を外れています。`,
    );
  }

  let total = stateLength;
  for (const [index, [, question]] of entries.entries()) {
    total += countChars(question.instructions);
    if (question.type === 'choice') {
      const descriptions = Object.values(question.criteria);
      if (descriptions.length > limits.maxCandidates) {
        violations.push(
          `質問 ${index + 1} の候補が ${descriptions.length} 個で、上限の ${limits.maxCandidates} 個を超えています。`,
        );
      }
      total += sumChars(descriptions);
    } else if (question.type === 'score') {
      total += sumChars(question.criteria);
    }
  }
  if (total > limits.totalChars) {
    violations.push(
      `State と質問の文字数の合計が ${total} 文字で、上限の ${limits.totalChars} 文字を超えています。`,
    );
  }
  return violations;
}

/** 文字数をコードポイントで数える。サロゲートペアの絵文字を 1 文字にする。 */
function countChars(text: string): number {
  let count = 0;
  for (const _ of text) {
    count += 1;
  }
  return count;
}

/** 文字列の並びの文字数の合計。 */
function sumChars(texts: readonly string[]): number {
  return texts.reduce((sum, text) => sum + countChars(text), 0);
}

/**
 * 相対日時を表す語。一覧の順に探す。
 * 前半は、sokuto が基準時刻の日付に置き換える語 (`temporal.rs` の正規表現)。後半は、置き換えないが、日本時間の感覚とずれうる語。
 */
const RELATIVE_DATE_WORDS = [
  '今日',
  '昨日',
  '一昨日',
  '明日',
  '明後日',
  'きょう',
  'きのう',
  'おととい',
  'あした',
  'あさって',
  '今週',
  '先週',
  '来週',
  '今月',
  '先月',
  '来月',
  '今年',
  '昨年',
  '去年',
  '来年',
  '曜日',
] as const;

/** 語の一覧に無い形の相対日時。「3日前」「10 日後」と、英語の `yesterday`、`2 days ago` など。文中の出現の順に集める。 */
const RELATIVE_DATE_PATTERNS: readonly RegExp[] = [
  /\d+\s*日(?:前|まえ|後)/gu,
  /\b(?:today|yesterday|tomorrow)\b/giu,
  /\b\d+\s*days?\s*(?:ago|later)\b/giu,
];

/**
 * 相対日時を表す語を探す。sokuto は「昨日」「3日前」などを、基準時刻の UTC の日付で解決する。
 * 利用者の感覚 (日本時間) とずれるため、例文は絶対日付で書く。
 *
 * @param text 検査する文。
 * @returns 見つかった語。重複は除く。語の一覧にあるものを一覧の順に、続けて「3日前」などの表現を出現の順に並べる。
 */
export function findRelativeDateWords(text: string): string[] {
  const found: string[] = RELATIVE_DATE_WORDS.filter((word) =>
    text.includes(word),
  );
  for (const pattern of RELATIVE_DATE_PATTERNS) {
    for (const [match] of text.matchAll(pattern)) {
      if (!found.includes(match)) {
        found.push(match);
      }
    }
  }
  return found;
}
