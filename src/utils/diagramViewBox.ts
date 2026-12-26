/**
 * Archify の図の HTML から、図の寸法を読み取る。ビルド時に、埋め込みの枠の縦横比を決めるために使う。
 */

/** 図の SVG の `viewBox` の寸法。 */
export interface DiagramViewBox {
  /** 幅。 */
  width: number;
  /** 高さ。 */
  height: number;
}

/** 図の枠 (`.diagram-container`) の後で最初に現れる SVG の開始タグ。 */
const DIAGRAM_SVG_TAG = /class="diagram-container"[\s\S]*?(<svg\b[^>]*>)/u;

/** 原点から始まる `viewBox` の属性。 */
const VIEW_BOX = /\sviewBox="0 0 ([\d.]+) ([\d.]+)"/u;

/**
 * 図の HTML から、図の SVG の `viewBox` の寸法を返す。
 *
 * @param html Archify が生成した図の HTML。
 * @returns `viewBox` の幅と高さ。
 * @throws 図の SVG の `viewBox` が無いか、寸法が正の数でない場合。
 */
export function parseDiagramViewBox(html: string): DiagramViewBox {
  // 後ろの別の SVG (アイコンなど) の寸法を読まないよう、開始タグを取り出してから調べる。
  const match = VIEW_BOX.exec(DIAGRAM_SVG_TAG.exec(html)?.[1] ?? '');
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!(width > 0 && height > 0)) {
    throw new Error('図の SVG の viewBox を読み取れない。');
  }
  return { width, height };
}
