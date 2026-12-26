/**
 * 経歴のブランチの色。値はテーマのアクセントのトークン (`global.css`) を参照し、テーマに追従する。
 */
import type { TimelineCommitItem } from '../../data/history';

/**
 * ブランチのアクセントの色を、CSS の値で返す。グラフの線と点、凡例の点の `style` に使う。
 *
 * @param accent ブランチの表示アクセント。
 * @returns テーマのトークンを参照する `var()` の文字列。
 */
export function getBranchColor(
  accent: TimelineCommitItem['branchAccent'],
): string {
  return `var(--color-accent-${accent})`;
}
