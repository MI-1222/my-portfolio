/**
 * 経歴のブランチの色。キーは `branchAccent` の値である。
 * コミットの点、マージの曲線、凡例の点で使う。レーンの線の色は `data/history.ts` の `branchLanes` が持つ。
 */
export const colorHex: Record<string, string> = {
  green: '#39d353',
  cyan: '#56d4dd',
  amber: '#e3b341',
  coral: '#f78166',
  blue: '#58a6ff',
  purple: '#bc8cff',
};
