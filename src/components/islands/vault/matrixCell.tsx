/**
 * 保証のマトリクスのセルの部品。マトリクスの表と、攻撃のカードの「関係する保証」で共有する。
 */
import type { JSX } from 'preact';
import { parseCellMark, type CellMarkKind } from './assuranceMatrix';

/** 凡例。 */
export const MATRIX_LEGEND =
  '✅ 確かめている / ❌ 確かめていない (保証しない) / 文言のみ: 範囲を限って確かめている';

/** 強調するセルの装飾。色だけに頼らないよう、太字と枠線で示す。 */
export const HIGHLIGHT_CLASS =
  'bg-accent-coral/15 font-semibold text-text-primary ring-2 ring-accent-coral/70 ring-inset';

/** 強調しないセルの装飾。 */
export const PLAIN_CLASS = 'text-text-secondary';

/** 記号の種類ごとの、表示する記号と読み上げの文言。`partial` は記号を付けず、文言をそのまま出す。 */
const MARKS: Readonly<
  Record<
    CellMarkKind,
    { readonly symbol: string; readonly label: string } | undefined
  >
> = {
  yes: { symbol: '✅', label: 'あり' },
  no: { symbol: '❌', label: 'なし' },
  partial: undefined,
};

/** セルの中身。あり・なしは記号で示し、補足を添える。 */
export function CellContent({ text }: { readonly text: string }): JSX.Element {
  const { kind, detail } = parseCellMark(text);
  const mark = MARKS[kind];
  return (
    <>
      {mark && (
        <span role="img" aria-label={mark.label}>
          {mark.symbol}
        </span>
      )}
      {detail !== undefined && (
        <span class={mark ? 'ml-1' : undefined}>
          {mark ? `(${detail})` : detail}
        </span>
      )}
    </>
  );
}
