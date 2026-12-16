import { Fragment, type JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ScrollRegion } from './ScrollRegion';
import {
  ASSURANCE_LAYERS,
  ASSURANCE_ROWS,
  ATTACKS,
  attacksForRow,
  cellKey,
  highlightedCells,
  parseCellMark,
  type AssuranceRow,
  type CellMarkKind,
  type AttackId,
} from './assuranceMatrix';

/** 題材の保証の範囲の文書 (タグの時点)。 */
const SCOPE_DOCUMENT_URL =
  'https://github.com/MI-1222/fidelogic-vault/blob/v0.2.0-beta.1/docs/assurance-scope.md';

/** 凡例。 */
const MATRIX_LEGEND =
  '✅ 確かめている / ❌ 確かめていない (保証しない) / 文言のみ: 範囲を限って確かめている';

/** 末尾の補足。JSX の折り返しで、半角英数字の前後の空白が落ちるため、文字列で持つ。 */
const MATRIX_NOTES =
  '強調されたセルは攻撃に関係する性質と、fidelogic-vault でそれを確かめている層を示します (どの層でも確かめていない性質は全層を強調します)。実際に攻撃を止めた層は各カードの判定を確認してください。上段の 9 行は docs/assurance-scope.md の表そのままの内容で、下段の 5 行は同表にない関連項目です (文書に確かめる記述が無い層は ❌ としています)。';

/** 表の ❌ や限定表現が多い理由の補足。JSX の折り返しで空白が落ちないよう文字列で持つ。 */
const SCOPE_LIMITATIONS_NOTE =
  '表に ❌, 限定 が多いのは、各層が確かめる範囲を限っているためです。Rocqは論理モデルのみを扱い、暗号, 最適化 に依存する処理(ゼロ消去, ...)は対象外です。Wasm検査, 走査 は命令の形, メモリの残留 を確かめる層のため、論理の行には使いません。実装の全経路の網羅, 実行環境側の挙動(JITの機械語, CPU, 実行時間, ...)は、fidelogic-vaultの文書が保証しない, どの層でも確かめないと明記している性質です。';

/** 強調するセルの装飾。色だけに頼らないよう、太字と枠線で示す。 */
const HIGHLIGHT_CLASS =
  'bg-accent-coral/15 font-semibold text-text-primary ring-2 ring-accent-coral/70 ring-inset';

/** 強調しないセルの装飾。 */
const PLAIN_CLASS = 'text-text-secondary';

interface RowsProps {
  readonly rows: readonly AssuranceRow[];
  /** 直近に実行した攻撃。 */
  readonly executed: readonly AttackId[];
}

/** 攻撃の識別子から表示名を引く。 */
const ATTACK_LABELS = new Map(
  ATTACKS.map((attack) => [attack.id, attack.label]),
);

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
function CellContent({ text }: { readonly text: string }): JSX.Element {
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

/** 行の並び。 */
function MatrixRows({ rows, executed }: RowsProps): JSX.Element {
  const highlighted = highlightedCells(executed);
  return (
    <>
      {rows.map((row) => {
        const attacks = attacksForRow(executed, row.id);
        return (
          <Fragment key={row.id}>
            <tr
              class="border-t border-border-subtle align-top"
              data-row={row.id}
            >
              <th
                scope="row"
                class="min-w-36 p-2 text-left font-normal xl:min-w-28"
              >
                <span class="block text-text-primary">{row.label}</span>
                {attacks.length > 0 && (
                  <span class="mt-1 block text-xs text-accent-coral">
                    実行:{' '}
                    {attacks
                      .map((attack) => ATTACK_LABELS.get(attack) ?? attack)
                      .join('、')}
                  </span>
                )}
              </th>
              {ASSURANCE_LAYERS.map((layer) => {
                const hit = highlighted.has(cellKey(row.id, layer.id));
                return (
                  <td
                    key={layer.id}
                    class={`p-2 ${hit ? HIGHLIGHT_CLASS : PLAIN_CLASS}`}
                    data-highlighted={hit ? 'true' : undefined}
                  >
                    {hit && <span class="sr-only">実行した攻撃に対応: </span>}
                    <CellContent text={row.cells[layer.id]} />
                  </td>
                );
              })}
            </tr>
            {row.note && (
              <tr data-note-for={row.id}>
                <td colSpan={ASSURANCE_LAYERS.length + 1} class="p-0">
                  {/* 表が枠より広くても、補足が横にずれないよう、左に貼り付け、幅を枠の幅 (100cqw) に収める。左右の余白は、枠の端の薄れの幅 (1.5rem) に合わせる。 */}
                  <div class="sticky left-0 w-[100cqw] px-6 pb-2 text-xs leading-relaxed text-text-secondary">
                    {row.note}
                  </div>
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
    </>
  );
}

interface AssuranceMatrixTableProps {
  /** 直近に実行した攻撃。まだ実行していない場合は `undefined`。 */
  readonly lastAttack: AttackId | undefined;
  /**
   * 攻撃を実行するたびに増える番号。同じ攻撃を続けて実行しても、強調した行へのスクロールをやり直すために使う。
   */
  readonly serial?: number;
}

/**
 * 保証のマトリクス (性質 × 層)。直近に実行した攻撃に対応するセルだけを強調する。
 *
 * 題材の表の行と、補足の行を、別のグループに分けて並べる。
 * 強調は、攻撃が関わる性質と、題材がそれを確かめる層を示し、攻撃を止めた層は示さない。
 * 横に長い画面では、画面の右に固定して、スクロールに追従させる。それより狭い画面では、通常の流れの中に置く。
 *
 * @returns マトリクスの JSX 要素。
 */
export default function AssuranceMatrixTable({
  lastAttack,
  serial,
}: AssuranceMatrixTableProps): JSX.Element {
  const executed = lastAttack === undefined ? [] : [lastAttack];
  const sectionRef = useRef<HTMLElement>(null);

  // 固定したパネルは中でスクロールするため、強調した行が見えない位置にあることがある。
  // 実行の直後に、最初の強調した行をパネルの上から 3 分の 1 の位置へ寄せる。パネルがスクロールしない画面では何もしない。
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || lastAttack === undefined) {
      return;
    }
    if (section.scrollHeight <= section.clientHeight) {
      return;
    }
    const row = section
      .querySelector('td[data-highlighted="true"]')
      ?.closest('tr');
    if (!row) {
      return;
    }
    const offset =
      row.getBoundingClientRect().top -
      section.getBoundingClientRect().top +
      section.scrollTop;
    section.scrollTo({
      top: Math.max(0, offset - section.clientHeight / 3),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  }, [serial]);
  const scopeRows = ASSURANCE_ROWS.filter((row) => row.origin === 'scope');
  const supplementRows = ASSURANCE_ROWS.filter(
    (row) => row.origin === 'supplement',
  );

  return (
    <section
      ref={sectionRef}
      class="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-surface/80 p-5 xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)] xl:overflow-y-auto"
      aria-labelledby="assurance-matrix-heading"
    >
      <h2
        id="assurance-matrix-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        保証のマトリクス
      </h2>
      <p class="text-xs text-text-secondary">{MATRIX_LEGEND}</p>

      {/* relative は、sr-only の絶対配置の要素を枠の中に収めるために必要である。無いと、枠の外へ漏れてページが横に伸びる。 */}
      {/* 狭い幅では横にあふれてスクロールする。キーボードでも届くよう、常にフォーカスを受け取る領域にする。 */}
      <ScrollRegion
        label="保証のマトリクス (横にスクロールできる)"
        class="@container relative rounded-md border border-border-subtle"
        alwaysFocusable
      >
        <table class="w-full min-w-136 text-left font-mono text-xs xl:min-w-0">
          <caption class="sr-only">
            性質ごとの、確かめる層の対応。直近に実行した攻撃に対応するセルを強調する。
          </caption>
          <thead class="bg-surface text-text-muted">
            <tr>
              <th scope="col" class="px-2 py-1.5 font-normal">
                性質
              </th>
              {ASSURANCE_LAYERS.map((layer) => (
                <th key={layer.id} scope="col" class="px-2 py-1.5 font-normal">
                  {layer.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr class="border-t border-border-subtle bg-surface-subtle/30">
              <th
                scope="rowgroup"
                colSpan={ASSURANCE_LAYERS.length + 1}
                class="px-3 py-1 text-left text-xs font-normal text-text-secondary"
              >
                保証の範囲の一覧 (9 行)
              </th>
            </tr>
            <MatrixRows rows={scopeRows} executed={executed} />
          </tbody>
          <tbody>
            <tr class="border-t border-border-subtle bg-surface-subtle/30">
              <th
                scope="rowgroup"
                colSpan={ASSURANCE_LAYERS.length + 1}
                class="px-3 py-1 text-left text-xs font-normal text-text-secondary"
              >
                その他の関連項目 (補足)
              </th>
            </tr>
            <MatrixRows rows={supplementRows} executed={executed} />
          </tbody>
        </table>
      </ScrollRegion>

      <p class="text-xs leading-relaxed text-text-secondary">
        {MATRIX_NOTES}{' '}
        <a
          href={SCOPE_DOCUMENT_URL}
          target="_blank"
          rel="noopener noreferrer"
          class="text-accent-cyan underline underline-offset-2"
        >
          保証の範囲の文書
        </a>
      </p>
      <p class="text-xs leading-relaxed text-text-secondary">
        {SCOPE_LIMITATIONS_NOTE}
      </p>
    </section>
  );
}
