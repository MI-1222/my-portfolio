/**
 * 攻撃者のパネルが保管先のファイルを書き換えた記録 (改ざん、巻き戻し) の扱い。
 *
 * 書き換えの結果は、書き換えが保管先に残っている間の、利用者の解錠で確かめる。
 * 利用者が保存して保管先が変わった後の解錠は、書き換えの結果に含めない。
 * 「残っている」は、保管先の配列が、書き込んだ配列と同じ参照であることで判定する。
 */
import type { UnlockOutcome } from './sessionUnlock';

/** 保管先の書き換え (改ざんか巻き戻し)。 */
export interface StoredOverwrite {
  readonly kind: 'tamper' | 'rollback';
  /** 書き換えの説明。 */
  readonly label: string;
  /** 書き換える前のファイル。 */
  readonly original: Uint8Array;
  /** 書き込んだファイル。 */
  readonly written: Uint8Array;
  /**
   * 書き換えが保管先に残っている間の、利用者の直近の解錠の結果。解錠していない場合は `undefined`。
   * 利用者の保存で書き換えが外れた後の解錠は、含めない。
   */
  readonly outcome: UnlockOutcome | undefined;
}

/**
 * 書き換えが、まだ保管先に残っているかを判定する。
 *
 * @param overwrite 直近の書き換え。無い場合は `undefined`。
 * @param stored 保管先のファイル。無い場合は `undefined`。
 * @returns 保管先が、書き込んだ配列そのものであれば `true`。
 */
export function isOverwriteInEffect(
  overwrite: StoredOverwrite | undefined,
  stored: Uint8Array | undefined,
): boolean {
  return overwrite !== undefined && stored === overwrite.written;
}

/**
 * 新しく書き換えてよいかを判定する。直前の書き換えが残っている間は、重ねて書き換えない。
 *
 * @param overwrite 直近の書き換え。
 * @param stored 保管先のファイル。
 * @returns 保管先があり、直前の書き換えが残っていなければ `true`。
 */
export function canOverwrite(
  overwrite: StoredOverwrite | undefined,
  stored: Uint8Array | undefined,
): boolean {
  return stored !== undefined && !isOverwriteInEffect(overwrite, stored);
}

/**
 * 利用者の解錠の結果を、書き換えの記録に結び付ける。
 * 書き換えが保管先に残っていない場合は、記録を変えずに返す。
 *
 * @param overwrite 直近の書き換え。
 * @param stored 解錠の結果が届いた時点の保管先のファイル。
 * @param outcome 利用者の解錠の結果。
 * @returns 結果を結び付けた記録か、渡した記録そのもの。
 */
export function attachUnlockOutcome(
  overwrite: StoredOverwrite | undefined,
  stored: Uint8Array | undefined,
  outcome: UnlockOutcome,
): StoredOverwrite | undefined {
  return overwrite !== undefined && isOverwriteInEffect(overwrite, stored)
    ? { ...overwrite, outcome }
    : overwrite;
}
