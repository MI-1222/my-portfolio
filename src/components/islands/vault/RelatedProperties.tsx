import type { JSX } from 'preact';
import {
  ASSURANCE_LAYERS,
  ASSURANCE_ROWS,
  ATTACKS,
  attacksForRow,
  cellKey,
  highlightedCells,
  type AttackId,
} from './assuranceMatrix';
import {
  CellContent,
  HIGHLIGHT_CLASS,
  MATRIX_LEGEND,
  PLAIN_CLASS,
} from './matrixCell';

/** 攻撃の識別子から表示名を引く。 */
const ATTACK_LABELS = new Map(
  ATTACKS.map((attack) => [attack.id, attack.label]),
);

/** 強調の意味の説明。強調は関係する層で、実際に攻撃を止めた層ではない。 */
const HIGHLIGHT_NOTE =
  '強調したセルは、この攻撃に関係する層で、実際に止めた層ではありません。止めた層は、カードの判定で確認できます。どの層でも確かめていない性質は、全層を強調します。';

interface RelatedPropertiesProps {
  /** 見出しに使う、カードの題名。読み上げで、カードごとの領域を区別する。 */
  readonly cardTitle: string;
  /** カードが扱う攻撃のうち、結果が表示されているもの。 */
  readonly attacks: readonly AttackId[];
}

/**
 * 攻撃のカードの中に出す、結果を出した攻撃に関係する保証の行。
 *
 * 保証のマトリクスのうち、結果を出した攻撃に関係する行だけを、層ごとに並べる。
 * 攻撃が関わる層のセルは、マトリクスと同じ装飾で強調する。
 * マトリクスは直近の 1 件だけを強調するが、ここはカードの攻撃すべてを強調する。
 * マトリクスが画面の右に並ぶ幅 (1280px 以上) では、そちらでも強調が見えるため、出さない。
 *
 * @returns 関係する保証の JSX 要素。結果が無ければ `null`。
 */
export function RelatedProperties({
  cardTitle,
  attacks,
}: RelatedPropertiesProps): JSX.Element | null {
  if (attacks.length === 0) {
    return null;
  }
  const highlighted = highlightedCells(attacks);
  const rows = ASSURANCE_ROWS.filter((row) =>
    ASSURANCE_LAYERS.some((layer) =>
      highlighted.has(cellKey(row.id, layer.id)),
    ),
  );

  return (
    <section
      class="space-y-3 border-t border-border-subtle pt-3 xl:hidden"
      aria-label={`${cardTitle}に関係する保証`}
      data-related-properties
    >
      <div class="space-y-1">
        <h5 class="font-mono text-xs font-semibold text-text-secondary">
          関係する保証 (保証のマトリクスの行)
        </h5>
        <p class="text-xs leading-relaxed text-text-muted">{HIGHLIGHT_NOTE}</p>
        <p class="text-xs leading-relaxed text-text-muted">{MATRIX_LEGEND}</p>
      </div>
      {rows.map((row) => {
        const ranHere = attacksForRow(attacks, row.id);
        return (
          <div key={row.id} class="space-y-1" data-row={row.id}>
            <p class="font-mono text-xs text-text-primary">{row.label}</p>
            {row.origin === 'supplement' && (
              <p class="font-mono text-xs text-text-muted">
                補足の行 (題材の文書の表にはない関連項目)
              </p>
            )}
            {attacks.length > 1 && (
              <p class="font-mono text-xs text-accent-coral">
                {'実行: '}
                {ranHere
                  .map((attack) => ATTACK_LABELS.get(attack) ?? attack)
                  .join('、')}
              </p>
            )}
            <dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-1 gap-y-0.5 font-mono text-xs">
              {ASSURANCE_LAYERS.map((layer) => {
                const hit = highlighted.has(cellKey(row.id, layer.id));
                return (
                  <div key={layer.id} class="contents">
                    <dt class="py-0.5 pr-2 text-text-muted">{layer.label}</dt>
                    <dd
                      class={`px-2 py-0.5 ${hit ? HIGHLIGHT_CLASS : PLAIN_CLASS}`}
                      data-layer={layer.id}
                      data-highlighted={hit ? 'true' : undefined}
                    >
                      {hit && <span class="sr-only">この攻撃に対応: </span>}
                      <CellContent text={row.cells[layer.id]} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        );
      })}
    </section>
  );
}
