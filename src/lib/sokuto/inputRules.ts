/**
 * Playground のライブ推論で受け付ける入力の形の規則。
 * 画面の入力欄の検査と、Worker の本文の検査が、同じ規則を使う。
 */

/** 質問の ID の形。文字、数字、`_`、`.`、`-` の 1〜32 文字。 */
export const QUESTION_ID_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;

/** 判定の要求の本文の上限 (バイト)。Worker が受け付ける大きさで、画面も送る前に確かめる。 */
export const MAX_BODY_BYTES = 16 * 1024;

/** 候補の識別子の最大の文字数 (コードポイント)。 */
export const MAX_CANDIDATE_KEY_CHARS = 64;

/** Score の段階の数の範囲 (sokuto の API の仕様)。 */
export const SCORE_LEVELS = { min: 2, max: 10 } as const;

/**
 * 制御文字 (C0、DEL、C1)。候補の識別子に含めない。
 * Rust の `trim()` は U+0085 を空白として除くが、JS の `trim()` は除かない。
 * この差で空・重複の識別子が検査をすり抜けないよう、C1 も拒否する。
 */
export const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u;

/**
 * 候補の識別子として使えるかを返す。
 *
 * @param key 識別子。
 * @returns 空でなく、前後に空白が無く、制御文字を含まず、64 文字以内なら `true`。
 */
export function isValidCandidateKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.trim() === key &&
    [...key].length <= MAX_CANDIDATE_KEY_CHARS &&
    !CONTROL_CHARS.test(key)
  );
}
