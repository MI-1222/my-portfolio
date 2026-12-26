/**
 * タイムライン表示用ヘルパーユーティリティ。
 * コミット詳細テキストの解析やトークン分割、座標計算関数を提供する。
 */

import type { TimelineCommitItem } from '../data/history';

/**
 * レーン番号からX座標ピクセル値を計算する。
 *
 * @param lane レーン番号 (0〜5)。
 * @returns X座標ピクセル値。
 */
export const getLaneX = (lane: number): number => 14 + lane * 18;

/**
 * context文字列のセグメント種別定義。
 */
export interface ContextSegment {
  type: 'text' | 'mermaid';
  content: string;
}

/**
 * context文字列をテキスト部とMermaid図ブロックに分割する。
 *
 * @param context 分割対象のcontext文字列。
 * @returns 分割されたセグメント配列。
 */
export const splitContext = (context: string): ContextSegment[] => {
  const segments: ContextSegment[] = [];
  const regex = /```mermaid\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(context)) !== null) {
    if (match.index > lastIndex) {
      const text = context.slice(lastIndex, match.index).trim();
      if (text) {
        segments.push({ type: 'text', content: text });
      }
    }
    segments.push({ type: 'mermaid', content: match[1].trim() });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < context.length) {
    const text = context.slice(lastIndex).trim();
    if (text) {
      segments.push({ type: 'text', content: text });
    }
  }

  return segments;
};

/**
 * テキスト行内のインライントークン種別。
 */
export interface InlineToken {
  type: 'text' | 'link' | 'code';
  content: string;
  href?: string;
}

/**
 * テキストをURL、インラインコード、平文テキストのトークンに分割する。
 *
 * @param text 解析対象の文字列。
 * @returns 分割されたトークン配列。
 */
export const tokenizeInline = (text: string): InlineToken[] => {
  const tokens: InlineToken[] = [];
  const regex = /(https?:\/\/[^\s\)]+)|`([^`]+)`/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({
        type: 'text',
        content: text.slice(lastIdx, match.index),
      });
    }

    if (match[1]) {
      tokens.push({
        type: 'link',
        content: match[1],
        href: match[1],
      });
    } else if (match[2]) {
      tokens.push({
        type: 'code',
        content: match[2],
      });
    }

    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    tokens.push({
      type: 'text',
      content: text.slice(lastIdx),
    });
  }

  return tokens;
};

/**
 * コメントブロックの種別定義。
 */
export interface CommentBlock {
  type: 'paragraph' | 'list' | 'quote';
  lines: string[];
}

/**
 * コメントテキストを行単位で解析し、段落・箇条書き・引用のブロック構造に変換する。
 *
 * @param text 解析対象のコメント文字列。
 * @returns ブロック配列。
 */
export const parseCommentBlocks = (text: string): CommentBlock[] => {
  const rawLines = text.split('\n');
  const blocks: CommentBlock[] = [];
  let currentBlock: CommentBlock | null = null;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();

    if (!line) {
      if (currentBlock) {
        blocks.push(currentBlock);
        currentBlock = null;
      }
      continue;
    }

    if (
      line.startsWith('- ') ||
      line.startsWith('* ') ||
      line.startsWith('• ')
    ) {
      const itemText = line.replace(/^[-*•]\s*/, '');
      if (currentBlock && currentBlock.type === 'list') {
        currentBlock.lines.push(itemText);
      } else {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = { type: 'list', lines: [itemText] };
      }
    } else if (line.startsWith('>')) {
      const quoteText = line.replace(/^>\s*/, '');
      if (currentBlock && currentBlock.type === 'quote') {
        currentBlock.lines.push(quoteText);
      } else {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = { type: 'quote', lines: [quoteText] };
      }
    } else {
      if (currentBlock && currentBlock.type === 'paragraph') {
        currentBlock.lines.push(line);
      } else {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = { type: 'paragraph', lines: [line] };
      }
    }
  }

  if (currentBlock) {
    blocks.push(currentBlock);
  }

  return blocks;
};

/** コメントの表示に使う、書き手の名前とバッジ。 */
export interface CommentAuthorDisplay {
  /** 表示する書き手のハンドル名。 */
  author: string;
  /** 書き手の横に出すバッジ。付けない場合は `undefined`。 */
  badge: string | undefined;
}

/**
 * コメントの書き手と、書き手の横に出すバッジを決める。
 *
 * 書き手が空か省略された場合は、サイトの持ち主とみなす。
 * バッジは、コメントに書かれていればそれを使う。書かれていない場合は、
 * 書き手がサイトの持ち主のときだけ `Author` を付け、ほかの書き手には付けない
 * (GitHub の `Author` のバッジが、作成者のコメントにだけ付くことに合わせる)。
 *
 * @param comment コメントの書き手 (`author`) とバッジ (`badge`)。どちらも省略できる。
 * @param ownerHandle サイトの持ち主のハンドル名。
 * @returns 表示する書き手とバッジ。
 */
export const resolveCommentAuthor = (
  comment: { author?: string; badge?: string },
  ownerHandle: string,
): CommentAuthorDisplay => {
  const author = comment.author || ownerHandle;
  const badge =
    comment.badge || (author === ownerHandle ? 'Author' : undefined);
  return { author, badge };
};

/**
 * 文字列からシンプルなハッシュ値を計算する。
 *
 * @param str 入力文字列。
 * @returns 32ビット符号なし整数。
 */
const simpleHash = (str: string): number => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
};

/** identicon のマス目全体の一辺の長さ (SVG の座標)。1 マスは 4 で、5×5 に並べる。 */
export const IDENTICON_GRID_SIZE = 20;

/** identicon のマス目の周りの余白 (SVG の座標)。丸く切り抜いても、角のマスが欠けない幅にする。 */
export const IDENTICON_PADDING = 6;

/**
 * identicon の色相の候補 (度)。赤、緑、水色、青、紫、赤紫の 6 つで、隣り合う色相を 40 度以上離す。
 * 薄い背景の上で見えにくい黄色は除く。
 */
export const IDENTICON_HUES: readonly number[] = [10, 140, 190, 230, 275, 320];

/** 乗算によるハッシュの混ぜ合わせに使う定数 (2^32 を黄金比で割った値に近い奇数)。 */
const HUE_MIXING_MULTIPLIER = 0x9e3779b1;

/**
 * 色相から、identicon の前景と背景の色を返す。
 *
 * 前景は彩度 65%、明度 36%、背景は同じ色相の彩度 70%、明度 92% で、
 * {@link IDENTICON_HUES} のどの色相でも、コントラスト比は 3:1 以上になる。
 *
 * @param hue 色相 (度)。
 * @returns `hsl()` の文字列の前景色と背景色。
 */
export const getIdenticonColors = (
  hue: number,
): { fgColor: string; bgColor: string } => ({
  fgColor: `hsl(${hue}, 65%, 36%)`,
  bgColor: `hsl(${hue}, 70%, 92%)`,
});

/**
 * ユーザー名に応じたGitHub風Identiconの5x5セル（左右対称）と色情報を取得する。
 *
 * 模様は名前のハッシュの下位 15 ビットで決める。色相は、ハッシュに定数を掛けて全ビットを混ぜ、
 * その上位のビットで {@link IDENTICON_HUES} から選ぶ。ハッシュの小さい短い名前でも、色相が偏らない。
 * セルの座標は列と行 (0〜4) で、SVG の座標への換算 (1 マスは {@link IDENTICON_GRID_SIZE} の 5 分の 1) は描く側が行う。
 *
 * @param username ユーザー名。
 * @returns 前景色、背景色、および塗りつぶすセル座標配列。
 */
export const getIdenticonData = (
  username: string,
): { fgColor: string; bgColor: string; cells: [number, number][] } => {
  const hash = simpleHash(username);

  const mixedHash = Math.imul(hash, HUE_MIXING_MULTIPLIER) >>> 0;
  const hueIndex = Math.floor((mixedHash * IDENTICON_HUES.length) / 2 ** 32);
  const { fgColor, bgColor } = getIdenticonColors(
    IDENTICON_HUES[hueIndex] ?? 0,
  );

  const cells: [number, number][] = [];
  // 5x5で左右対称のため、列0, 1, 2の15マスをハッシュ値ビットで決定。
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 5; row++) {
      const bitIndex = col * 5 + row;
      const isFilled = ((hash >> bitIndex) & 1) === 1;
      if (isFilled) {
        cells.push([col, row]);
        if (col < 2) {
          cells.push([4 - col, row]); // 左右対称ミラー。
        }
      }
    }
  }

  return { fgColor, bgColor, cells };
};

/**
 * 経歴のコミットの件数と、そのうち PR のマージの件数を、ヘッダーに出す文字列にする。
 *
 * マージも 1 件のコミットとして数える (ターミナルの `git log` が示す全コミット数と同じ数え方)。
 * PR は `isPrMerge` が `true` のコミットを数える。件数が 1 のときは単数形 (`COMMIT`、`PR`) にする。
 *
 * @param commits 経歴のコミットの一覧。各要素の `isPrMerge` だけを見る。
 * @returns `20 COMMITS // 4 PRS` の形の文字列。
 */
export const formatTimelineSummary = (
  commits: readonly { isPrMerge?: boolean }[],
): string => {
  const commitCount = commits.length;
  const prCount = commits.filter((commit) => commit.isPrMerge === true).length;
  const commitLabel = commitCount === 1 ? 'COMMIT' : 'COMMITS';
  const prLabel = prCount === 1 ? 'PR' : 'PRS';
  return `${commitCount} ${commitLabel} // ${prCount} ${prLabel}`;
};

/**
 * 凡例に出すブランチを、コミットに現れるものから初出の順に作る。
 * レーンの定義から作ると、コミットの無いブランチが載り、同じレーンを使うブランチが抜けるためである。
 *
 * @param commits タイムラインのコミット。
 * @returns ブランチ名と表示色の一覧。
 */
export const listLegendBranches = (
  commits: readonly Pick<TimelineCommitItem, 'branch' | 'branchAccent'>[],
): { name: string; accent: TimelineCommitItem['branchAccent'] }[] => {
  const accentByBranch = new Map(
    commits.map((commit) => [commit.branch, commit.branchAccent]),
  );
  return Array.from(accentByBranch, ([name, accent]) => ({ name, accent }));
};

/** 図の定義の中の、題の行。 */
const DIAGRAM_TITLE_LINE = /^[ \t]*title[ \t]+(.+?)[ \t]*(?:\n|$)/m;

/**
 * レーダーチャート (`radar-beta`) の定義から `title` の行を取り出す。
 *
 * 経歴の図は、幅の狭い画面では横にスクロールするため、図の中の題は切れる。
 * 題を図の外の HTML に出すために使う。
 * ほかの種類の図は、`title` で始まる行が題とは限らないため、そのまま返す。
 *
 * @param source 図の定義。
 * @returns 題 (無ければ `undefined`) と、題の行を除いた定義。
 */
export const extractDiagramTitle = (
  source: string,
): { title: string | undefined; source: string } => {
  const match = source.trimStart().startsWith('radar-beta')
    ? DIAGRAM_TITLE_LINE.exec(source)
    : null;
  if (!match) {
    return { title: undefined, source };
  }
  return { title: match[1], source: source.replace(DIAGRAM_TITLE_LINE, '') };
};

/** 線を伸ばし始める時と伸ばし切る時の、画面の高さに対する行の上端の位置の比。 */
const DRAW_START_RATIO = 0.85;
const DRAW_END_RATIO = 0.55;

/**
 * グラフの 1 行の線を伸ばす、スクロール位置の範囲を返す。
 *
 * 行の上端が画面の高さの 85% に来る位置から伸ばし始め、55% に来る位置で伸ばし切る。
 * 末尾の行は、ページの下端まで送っても 55% まで上がらないことがある。
 * その場合は下端で伸ばし切り、伸ばし始めは同じ長さだけ手前にする。
 * `ScrollTrigger` は終了の `0` を指定なしとみなすため、スクロールできないページでは終了を `-1` にする。
 *
 * @param rowTop 行の上端の、文書の先頭からの位置 (px)。
 * @param viewportHeight 画面の高さ (px)。
 * @param maxScroll スクロールできる最大の位置 (px)。
 * @returns 伸ばし始めと伸ばし切りのスクロール位置 (px)。負の値は、ページの先頭より手前を表す。
 */
export const getLineDrawRange = (
  rowTop: number,
  viewportHeight: number,
  maxScroll: number,
): { start: number; end: number } => {
  const startOffset = viewportHeight * DRAW_START_RATIO;
  const endOffset = viewportHeight * DRAW_END_RATIO;
  const end = Math.min(rowTop - endOffset, maxScroll) || -1;
  const start = Math.min(rowTop - startOffset, end - (startOffset - endOffset));
  return { start, end };
};
