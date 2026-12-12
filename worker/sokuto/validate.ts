/**
 * ライブ推論の判定の要求 (`POST /api/sokuto/judge`) の本文の検査と、Cloud Run へ送る本文の組み立て。
 *
 * 入力の上限は、画面と同じ `checkInputLimits` で検査する。型の制約は、このファイルで検査する。
 * 受け取った値は検査の後に作り直し、知らない項目は捨てる。エラーの文に、利用者の入力は含めない。
 */
import {
  buildRequest,
  checkInputLimits,
  toWireBody,
} from '../../src/lib/sokuto/request';
import type {
  GatingMode,
  SokutoQuestion,
  SokutoQuestions,
} from '../../src/lib/sokuto/types';

/** 判定の要求の本文の上限 (バイト)。 */
export const MAX_BODY_BYTES = 16 * 1024;

/** Score の段階の数の範囲 (sokuto の API の仕様)。 */
const SCORE_LEVELS = { min: 2, max: 10 } as const;

/** 質問の ID の形。 */
const QUESTION_ID_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;

/** 候補の識別子の最大の文字数。 */
const MAX_CANDIDATE_KEY_CHARS = 64;

/**
 * 制御文字 (C0、DEL、C1)。候補の識別子に含めない。
 * Rust の `trim()` は U+0085 を空白として除くが、JS の `trim()` は除かない。
 * この差で空・重複の識別子が検査をすり抜けないよう、C1 も拒否する。
 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u;

/** 検査を通った要求。 */
export interface ParsedJudgeRequest {
  readonly state: string;
  readonly questions: SokutoQuestions;
  readonly gatingMode: GatingMode;
}

/** 検査の失敗。`400` は形の誤り、`413` は入力の上限の超過。 */
export interface ParseFailure {
  readonly ok: false;
  readonly status: 400 | 413;
  readonly code: 'invalid_body' | 'input_too_large';
  readonly message: string;
}

/** 検査の結果。 */
export type ParseResult =
  { readonly ok: true; readonly value: ParsedJudgeRequest } | ParseFailure;

/** 形の誤りを表す内部の例外。 */
class InvalidBody extends Error {}

/** 値が、配列でも null でもないオブジェクトか。 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 空白だけではない文字列を取り出す。 */
function requireText(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InvalidBody();
  }
  return value;
}

/** 質問を作り直す。知らない項目は捨てる。 */
function parseQuestion(raw: unknown): SokutoQuestion {
  if (!isPlainObject(raw)) {
    throw new InvalidBody();
  }
  const instructions = requireText(raw.instructions);
  switch (raw.type) {
    case 'choice': {
      const { criteria } = raw;
      if (!isPlainObject(criteria)) {
        throw new InvalidBody();
      }
      const entries = Object.entries(criteria);
      if (entries.length === 0) {
        throw new InvalidBody();
      }
      for (const [key, description] of entries) {
        if (
          typeof description !== 'string' ||
          key.trim() !== key ||
          key.length === 0 ||
          [...key].length > MAX_CANDIDATE_KEY_CHARS ||
          CONTROL_CHARS.test(key)
        ) {
          throw new InvalidBody();
        }
      }
      return {
        type: 'choice',
        instructions,
        criteria: Object.fromEntries(entries as [string, string][]),
      };
    }
    case 'score': {
      const { criteria } = raw;
      if (
        !Array.isArray(criteria) ||
        criteria.length < SCORE_LEVELS.min ||
        criteria.length > SCORE_LEVELS.max ||
        !criteria.every((level) => typeof level === 'string')
      ) {
        throw new InvalidBody();
      }
      return {
        type: 'score',
        instructions,
        criteria: [...criteria] as string[],
      };
    }
    case 'noul':
      return { type: 'noul', instructions };
    default:
      throw new InvalidBody();
  }
}

/**
 * 判定の要求の本文 (JSON を読んだ値) を検査し、作り直す。
 *
 * 受け付ける項目は `state`、`questions`、`gatingMode` (`default` または `tuned`。省略すると `tuned`) だけで、
 * `gating` などのほかの項目は捨てる。
 *
 * @param raw JSON を読んだ値。
 * @returns 検査を通った要求、または失敗 (形の誤りは 400、入力の上限の超過は 413)。
 */
export function parseJudgeRequest(raw: unknown): ParseResult {
  const invalid: ParseFailure = {
    ok: false,
    status: 400,
    code: 'invalid_body',
    message: '要求の本文が、想定の形ではありません。',
  };
  try {
    if (!isPlainObject(raw)) {
      return invalid;
    }
    const state = requireText(raw.state);
    if (!isPlainObject(raw.questions)) {
      return invalid;
    }
    const questionEntries = Object.entries(raw.questions);
    if (questionEntries.length === 0) {
      return invalid;
    }
    const parsedEntries: [string, SokutoQuestion][] = [];
    for (const [id, question] of questionEntries) {
      if (!QUESTION_ID_PATTERN.test(id)) {
        return invalid;
      }
      parsedEntries.push([id, parseQuestion(question)]);
    }
    const questions: SokutoQuestions = Object.fromEntries(parsedEntries);
    let gatingMode: GatingMode = 'tuned';
    if (raw.gatingMode !== undefined) {
      if (raw.gatingMode !== 'default' && raw.gatingMode !== 'tuned') {
        return invalid;
      }
      gatingMode = raw.gatingMode;
    }
    const violations = checkInputLimits(state, questions);
    if (violations.length > 0) {
      return {
        ok: false,
        status: 413,
        code: 'input_too_large',
        message: '入力が、受け付けられる上限を超えています。',
      };
    }
    return { ok: true, value: { state, questions, gatingMode } };
  } catch (error) {
    if (error instanceof InvalidBody) {
      return invalid;
    }
    throw error;
  }
}

/**
 * Cloud Run へ送る本文を組み立てる。送るのは `state`、`questions`、`gating` だけにする。
 * `gating` は、利用者の値を使わず、階層 1 の固定の値 (`tuned` のとき) にする。
 *
 * @param value 検査を通った要求。
 * @returns `POST /v1/systemone` の本文。
 */
export function buildUpstreamBody(
  value: ParsedJudgeRequest,
): Record<string, unknown> {
  return toWireBody(buildRequest(value, 'tier1', value.gatingMode));
}
