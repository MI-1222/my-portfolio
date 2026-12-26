/**
 * Archify の図の静止画 (テーマごとの SVG) の、名前と中身を決める関数。
 * 生成は `generate-diagram-images.mjs` が行う。
 */
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

/** 画像を作るテーマ。サイトのテーマと同じ値にする。 */
export const IMAGE_THEMES = ['dark', 'light'];

/** 画像に書き込む、元の図のハッシュのコメント。 */
const SOURCE_HASH = /<!-- source-sha256: ([0-9a-f]+) -->/;

/**
 * 図の HTML のパス (URL のパスも可) から、テーマの画像のパスを返す。
 *
 * @param {string} htmlPath 図の HTML のパス。
 * @param {string} theme テーマ。
 * @returns {string} `.html` を `.<テーマ>.svg` に置き換えたパス。
 * @throws {Error} `.html` で終わらないパスの場合。
 */
export function diagramImagePath(htmlPath, theme) {
  if (!htmlPath.endsWith('.html')) {
    throw new Error(`図の HTML のパスではない: ${htmlPath}`);
  }
  return `${htmlPath.slice(0, -'.html'.length)}.${theme}.svg`;
}

/**
 * 画像が元の図から作り直されたかを調べるための、図の HTML のハッシュを返す。
 *
 * @param {string} html 図の HTML。
 * @returns {string} SHA-256 の 16 進数。
 */
export function hashDiagramSource(html) {
  return createHash('sha256').update(html).digest('hex');
}

/**
 * 画像に書き込まれた、元の図のハッシュを返す。
 *
 * @param {string} image 静止画の SVG。
 * @returns {string | undefined} ハッシュ。無ければ `undefined`。
 */
export function readSourceHash(image) {
  return SOURCE_HASH.exec(image)?.[1];
}

/**
 * Archify がテーマを固定して書き出した SVG に、元の図のハッシュを書き込む。
 *
 * `<img>` で読み込む SVG は、ページのテーマではなく OS の設定 (`prefers-color-scheme`) に従う。
 * そのため、OS の設定で色が変わる指定の残った SVG や、テーマの違う SVG は受け付けない。
 *
 * @param {string} svg Archify が書き出した SVG。
 * @param {string} theme 固定したテーマ。
 * @param {string} sourceHash 元の図の HTML のハッシュ。
 * @returns {string} ハッシュのコメントを足した SVG。
 * @throws {Error} ルートの SVG が指定のテーマでない場合や、OS の設定に従う指定がある場合。
 */
export function markSource(svg, theme, sourceHash) {
  const rootTag = /<svg\b[^>]*>/.exec(svg)?.[0];
  if (!rootTag?.includes(` data-theme="${theme}"`)) {
    throw new Error(`ルートの SVG が ${theme} テーマではない。`);
  }
  if (svg.includes('prefers-color-scheme')) {
    throw new Error('SVG に OS の設定に従う指定がある。');
  }
  return svg.replace(
    rootTag,
    () => `<!-- source-sha256: ${sourceHash} -->\n${rootTag}`,
  );
}

/**
 * ディレクトリの下の、図の HTML を返す。
 *
 * @param {string} root 図を置くディレクトリ。
 * @returns {Promise<string[]>} HTML の絶対パス。名前の順。
 */
export async function listDiagramSources(root) {
  const entries = await readdir(root, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}
