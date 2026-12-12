/**
 * 入力欄の下書きと、判定の要求の本文 (State と質問) の相互の変換。
 *
 * 候補の欄は 1 行に 1 つ書く。Choice は `識別子: 説明` (最初の `:` か `：` で区切る)、
 * Score は説明だけを低い段階から高い段階の順に書く。
 * エラーの文には、入力した本文を含めない。
 */
import {
  isValidCandidateKey,
  MAX_BODY_BYTES,
  MAX_CANDIDATE_KEY_CHARS,
  QUESTION_ID_PATTERN,
  SCORE_LEVELS,
} from './inputRules';
import { checkInputLimits } from './request';
import type {
  QuestionType,
  SokutoQuestion,
  SokutoQuestions,
  SokutoSample,
} from './types';

/** 質問 1 つ分の下書き。 */
export interface QuestionDraft {
  readonly id: string;
  readonly type: QuestionType;
  readonly instructions: string;
  /** 候補または段階の欄。Noul では使わない。 */
  readonly criteriaText: string;
}

/** 入力欄全体の下書き。 */
export interface Draft {
  readonly state: string;
  readonly questions: readonly QuestionDraft[];
}

/** {@link draftToSample} の結果。 */
export type DraftResult =
  | {
      readonly ok: true;
      readonly value: Pick<SokutoSample, 'state' | 'questions'>;
    }
  | { readonly ok: false; readonly errors: string[] };

/**
 * 既存の質問と重複しない、新しい質問の ID を作る。
 * 質問を削除してから追加しても、重複しない。
 *
 * @param existingIds 既存の質問の ID の一覧。
 * @returns `q1`, `q2`, ... のうち、最初に未使用の ID。
 */
export function nextQuestionId(existingIds: readonly string[]): string {
  const used = new Set(existingIds);
  let number = 1;
  while (used.has(`q${number}`)) number += 1;
  return `q${number}`;
}

/**
 * 欄の文字列を、行ごとに分ける。前後の空白と、空の行を除く。
 *
 * @param text 欄の文字列。
 * @returns 行の配列。
 */
export function parseCriteriaLines(text: string): string[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** 空白だけでない文字列か。 */
function hasText(text: string): boolean {
  return text.trim() !== '';
}

/**
 * 整数の添字として読める文字列か。JavaScript のオブジェクトは、この形のキーを数の順に並べ替えるため、
 * 書いた順を保てない。候補の順は結果に影響するため、識別子には使えない。
 */
function isIndexLike(key: string): boolean {
  return /^(?:0|[1-9]\d{0,9})$/u.test(key) && Number(key) < 2 ** 32 - 1;
}

/** 質問 1 つの下書きを質問にする。誤りがあれば、`errors` に文を足して `undefined` を返す。 */
function buildQuestion(
  draft: QuestionDraft,
  label: string,
  errors: string[],
): SokutoQuestion | undefined {
  const before = errors.length;
  if (!hasText(draft.instructions)) {
    errors.push(`${label}の指示文が空です。`);
  }
  const lines = parseCriteriaLines(draft.criteriaText);
  let question: SokutoQuestion | undefined;
  switch (draft.type) {
    case 'choice': {
      // `__proto__` のようなキーも通常のキーとして残すため、組の配列で集めて、最後にオブジェクトにする。
      const entries: [string, string][] = [];
      const seen = new Set<string>();
      if (lines.length === 0) {
        errors.push(`${label}の候補が 1 つもありません。`);
      }
      lines.forEach((line, index) => {
        const match = /^([^:：]*)[:：](.*)$/u.exec(line);
        if (match === null) {
          errors.push(
            `${label}の候補の ${index + 1} 行目に、識別子と説明を区切る「:」がありません。`,
          );
          return;
        }
        const key = (match[1] ?? '').trim();
        const description = (match[2] ?? '').trim();
        if (!isValidCandidateKey(key)) {
          errors.push(
            `${label}の候補の ${index + 1} 行目の識別子が使えません (空でなく、制御文字を含まず、${MAX_CANDIDATE_KEY_CHARS} 文字以内にしてください)。`,
          );
        } else if (isIndexLike(key)) {
          errors.push(
            `${label}の候補の ${index + 1} 行目の識別子が、数字だけです。数字だけの識別子は、書いた順を保てないため使えません。`,
          );
        } else if (description === '') {
          errors.push(`${label}の候補の ${index + 1} 行目の説明が空です。`);
        } else if (seen.has(key)) {
          errors.push(
            `${label}の候補の ${index + 1} 行目の識別子が、前の行と重複しています。`,
          );
        } else {
          seen.add(key);
          entries.push([key, description]);
        }
      });
      question = {
        type: 'choice',
        instructions: draft.instructions,
        criteria: Object.fromEntries(entries),
      };
      break;
    }
    case 'score':
      if (lines.length < SCORE_LEVELS.min || lines.length > SCORE_LEVELS.max) {
        errors.push(
          `${label}の段階は、${SCORE_LEVELS.min}〜${SCORE_LEVELS.max} 個にしてください。`,
        );
      }
      question = {
        type: 'score',
        instructions: draft.instructions,
        criteria: lines,
      };
      break;
    case 'noul':
      question = { type: 'noul', instructions: draft.instructions };
      break;
  }
  return errors.length === before ? question : undefined;
}

/**
 * 下書きから、State と質問を作る。形の規則と、入力の上限を検査する。
 *
 * @param draft 入力欄の下書き。
 * @returns 成功なら State と質問。失敗なら、利用者へ示す誤りの文 (入力した本文は含まない)。
 */
export function draftToSample(draft: Draft): DraftResult {
  const errors: string[] = [];
  if (!hasText(draft.state)) {
    errors.push('State が空です。');
  }
  const entries: [string, SokutoQuestion][] = [];
  const seenIds = new Set<string>();
  draft.questions.forEach((item, index) => {
    const label = `質問 ${index + 1}`;
    if (isIndexLike(item.id)) {
      errors.push(
        `${label}の ID が、数字だけです。数字だけの ID は、書いた順を保てないため使えません。`,
      );
    } else if (!QUESTION_ID_PATTERN.test(item.id)) {
      errors.push(
        `${label}の ID が使えません (文字、数字、「_」「.」「-」の 1〜32 文字にしてください)。`,
      );
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}の ID が、前の質問と重複しています。`);
    }
    const question = buildQuestion(item, label, errors);
    if (question !== undefined && !seenIds.has(item.id)) {
      seenIds.add(item.id);
      entries.push([item.id, question]);
    }
  });
  const questions: Record<string, SokutoQuestion> = Object.fromEntries(entries);
  if (errors.length === 0) {
    // 質問が 0 個の場合も、この検査が誤りの文を返す。
    errors.push(...checkInputLimits(draft.state, questions));
  }
  if (errors.length === 0) {
    // 文字数の上限は、候補の識別子を数えない。Worker が受け付ける本文の大きさを、送る前に確かめる。
    const bytes = new TextEncoder().encode(
      JSON.stringify({ state: draft.state, questions, gatingMode: 'default' }),
    ).length;
    if (bytes > MAX_BODY_BYTES) {
      errors.push(
        '入力の大きさが、送れる上限を超えています。候補の識別子の長さも数えるため、短くしてください。',
      );
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { state: draft.state, questions } };
}

/**
 * 質問を、欄の文字列にする。
 *
 * @param question 質問。
 * @returns 候補または段階の欄の文字列。Noul では空。
 */
function criteriaTextOf(question: SokutoQuestion): string {
  if (question.type === 'choice') {
    return Object.entries(question.criteria)
      .map(([key, description]) => `${key}: ${description}`)
      .join('\n');
  }
  if (question.type === 'score') {
    return question.criteria.join('\n');
  }
  return '';
}

/**
 * 例文から、入力欄の下書きを作る。
 *
 * @param sample 例文。
 * @returns 下書き。
 */
export function draftFromSample(
  sample: Pick<SokutoSample, 'state' | 'questions'>,
): Draft {
  const questions: SokutoQuestions = sample.questions;
  return {
    state: sample.state,
    questions: Object.entries(questions).map(([id, question]) => ({
      id,
      type: question.type,
      instructions: question.instructions,
      criteriaText: criteriaTextOf(question),
    })),
  };
}
