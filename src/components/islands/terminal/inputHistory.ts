/**
 * ターミナルの入力履歴の操作 (↑ / ↓ での呼び出し) を、DOM と Preact に依存しない純粋な関数で表す。
 *
 * 履歴の位置 (`index`) は、`-1` が「履歴を呼び出していない (編集中)」を表し、`0` 以上が `entries` の位置を表す。
 * 編集中の入力は、最初に ↑ を押したときに `draft` へ退避し、最も新しい履歴から ↓ で抜けたときに戻す。
 */

/** 履歴の呼び出しの状態。 */
export interface HistoryCursor {
  /** 呼び出し中の履歴の位置。`-1` は呼び出していないこと (編集中) を表す。 */
  readonly index: number;
  /** ↑ で履歴へ入る前に編集していた入力。 */
  readonly draft: string;
}

/** 履歴を呼び出していない状態。 */
export const INITIAL_HISTORY_CURSOR: HistoryCursor = { index: -1, draft: '' };

/** 履歴を 1 つ動かした結果。 */
export interface HistoryStep {
  /** 動かした後の状態。 */
  readonly cursor: HistoryCursor;
  /** 入力欄に置く文字列。 */
  readonly input: string;
}

/**
 * ↑ (`previous`) または ↓ (`next`) で、履歴を 1 つ動かす。
 *
 * - `previous`: 編集中なら入力を退避して最も新しい履歴へ、呼び出し中なら 1 つ古い履歴へ移る
 * - `next`: 呼び出し中なら 1 つ新しい履歴へ、最も新しい履歴からは編集中へ戻り、退避した入力を戻す
 *
 * @param entries 古い順の履歴。
 * @param cursor 今の状態。`index` は `-1` か、`entries` の範囲内である前提 (履歴は足すだけで縮めない)。
 * @param currentInput 今の入力欄の文字列。編集中に `previous` で退避する。
 * @param direction 動かす向き。
 * @returns 動かした結果。動かせない場合 (履歴が空、最も古い履歴での `previous`、編集中の `next`) は `null`。
 */
export function stepHistory(
  entries: readonly string[],
  cursor: HistoryCursor,
  currentInput: string,
  direction: 'previous' | 'next',
): HistoryStep | null {
  if (entries.length === 0) {
    return null;
  }

  if (direction === 'previous') {
    if (cursor.index === -1) {
      const index = entries.length - 1;
      return { cursor: { index, draft: currentInput }, input: entries[index] };
    }
    if (cursor.index <= 0) {
      return null;
    }
    const index = cursor.index - 1;
    return { cursor: { ...cursor, index }, input: entries[index] };
  }

  if (cursor.index === -1) {
    return null;
  }
  if (cursor.index < entries.length - 1) {
    const index = cursor.index + 1;
    return { cursor: { ...cursor, index }, input: entries[index] };
  }
  return { cursor: { ...cursor, index: -1 }, input: cursor.draft };
}

/**
 * 実行したコマンドを履歴の末尾に足す。前後の空白は除き、空の入力は足さない。
 * 直前と同じコマンドも重ねて足す (`HISTCONTROL` を設定していない bash 本体の既定と同じ)。
 *
 * @param entries 古い順の履歴。
 * @param command 実行したコマンド。
 * @returns 足した後の履歴。足さない場合は `entries` をそのまま返す。
 */
export function appendHistory(
  entries: readonly string[],
  command: string,
): readonly string[] {
  const trimmed = command.trim();
  if (!trimmed) {
    return entries;
  }
  return [...entries, trimmed];
}
