/**
 * ビルド成果物 (`dist/`) の HTML について、サイト内のリンク切れ、アンカー切れ、配信の転送 (307) になる参照を検査する。
 *
 * `href`、`src`、`data-src`、`poster`、`srcset` が指すファイルと、フラグメントが指す `id` / `name` の有無を調べる。
 * 外部のリンクと、クライアントの JS が実行時に作るリンクは対象外である。
 * 1 件でも見つかれば一覧を出力し、終了コード 1 で終わる。HTML が 1 ページも無い場合も、検査が素通りになるため失敗とする。
 * `404.html` は `/404.html` を基準に解決する。本番では任意のパスで配信されるため、相対パスの参照は正しく検査できない。
 *
 * 使い方: `node scripts/check-dist-links.mjs [dist のディレクトリ]` (既定は `dist`)。
 * 事前に `pnpm run build` で `dist/` を作っておく。
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { findBrokenLinks } from './lib/dist-links.mjs';

/** 理由ごとの、出力する説明。 */
const REASON_LABELS = {
  'missing-file': 'ファイルが無い',
  redirect: '配信の転送 (307) を経る',
  'missing-anchor': 'アンカーが無い',
  'invalid-url': 'URL として解釈できない',
};

const distDirectory = process.argv[2] ?? 'dist';

/** @type {import('node:fs').Dirent[]} */
let entries;
try {
  entries = await readdir(distDirectory, {
    recursive: true,
    withFileTypes: true,
  });
} catch (error) {
  console.error(
    `${distDirectory} の読み込みに失敗。先に pnpm run build を実行してください。`,
  );
  console.error(error);
  process.exit(1);
}

/** @type {Set<string>} */
const files = new Set();
/** @type {Map<string, string>} */
const pages = new Map();
for (const entry of entries) {
  if (!entry.isFile()) continue;
  const absolutePath = join(entry.parentPath, entry.name);
  const relativePath = relative(distDirectory, absolutePath)
    .split(sep)
    .join('/');
  files.add(relativePath);
  if (relativePath.endsWith('.html')) {
    pages.set(relativePath, await readFile(absolutePath, 'utf8'));
  }
}

if (pages.size === 0) {
  console.error(
    `${distDirectory} に HTML が無いため、リンク検査に失敗。先に pnpm run build を実行してください。`,
  );
  process.exit(1);
}

const sortedPages = new Map([...pages].sort(([a], [b]) => a.localeCompare(b)));
const brokenLinks = findBrokenLinks(sortedPages, files);

if (brokenLinks.length > 0) {
  console.error(`問題のある参照を ${brokenLinks.length} 件検出。`);
  for (const { page, reference, reason } of brokenLinks) {
    console.error(`  ${page}: ${reference} (${REASON_LABELS[reason]})`);
  }
  process.exit(1);
}

process.stdout.write(
  `${pages.size} ページ、${files.size} ファイルのリンク検査に成功。問題のある参照は 0 件。\n`,
);
