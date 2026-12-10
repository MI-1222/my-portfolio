/**
 * ターミナルの `neofetch` が表示する文字を組み立てる純粋なロジック。
 * DOM と Preact に依存しないため、`node:test` で直接検査できる。
 */

/**
 * `neofetch` のロゴ。ハンドル名の頭文字 MI を、ASCII の文字で描く。
 * 字形は FIGlet の standard フォントにならい、行末の空白は持たない。
 */
export const NEOFETCH_LOGO: readonly string[] = [
  String.raw` __  __ ___`,
  String.raw`|  \/  |_ _|`,
  String.raw`| |\/| || |`,
  String.raw`| |  | || |`,
  String.raw`|_|  |_|___|`,
];

/** ロゴの列と情報の列の間の空白の数。 */
export const NEOFETCH_COLUMN_GAP = 3;

/** 情報の行の組み立てに使う、プロフィールの値。 */
export interface NeofetchProfile {
  /** 見出しに出すハンドル名。 */
  readonly handle: string;
  /** Kernel の行に出す Astro の版の表記 (例: `Astro 7.x`)。 */
  readonly astroVersion: string;
  /** Languages の行に、`, ` でつないで出す言語の名前。 */
  readonly coreLanguages: readonly string[];
}

/**
 * `neofetch` の情報の行を返す。
 *
 * 行は、サイトの構成 (配信の方式、依存の版)、プロフィールのデータ、公開してよいと確かめた日付で、
 * 根拠を確かめられるものに限る。見出しの下線は、ハンドル名と同じ長さにする。
 *
 * @param profile ハンドル名、Astro の版の表記、言語の名前。
 * @returns 上から順の情報の行。
 */
export function buildNeofetchInfoLines(profile: NeofetchProfile): string[] {
  return [
    profile.handle,
    '-'.repeat(profile.handle.length),
    'OS: Static site on Cloudflare Workers',
    `Kernel: ${profile.astroVersion} + Preact 11`,
    'Uptime: 2004-12-22 ~ Present',
    'Shell: mi-sh',
    `Languages: ${profile.coreLanguages.join(', ')}`,
    'Terminal: Interactive Web CLI [>_]',
  ];
}

/**
 * ロゴの行と情報の行を横に並べ、1 つの文字列にする。
 *
 * 情報の列は、ロゴの最も長い行の幅に {@link NEOFETCH_COLUMN_GAP} の空白を足した位置から始める。
 * 行数の多い側に合わせ、足りない側は空として扱う。各行の行末の空白は取り除く。
 * ロゴが空の場合は、字下げをせず、情報の行をそのままつなぐ。
 *
 * @param logo ロゴの行。
 * @param infoLines 情報の行。
 * @returns 改行 (`\n`) でつないだ出力。
 */
export function formatNeofetchOutput(
  logo: readonly string[],
  infoLines: readonly string[],
): string {
  if (logo.length === 0) {
    return infoLines.join('\n');
  }
  const logoWidth = Math.max(...logo.map((line) => line.length));
  const gap = ' '.repeat(NEOFETCH_COLUMN_GAP);
  const lineCount = Math.max(logo.length, infoLines.length);
  return Array.from({ length: lineCount }, (_, index) =>
    `${(logo[index] ?? '').padEnd(logoWidth)}${gap}${infoLines[index] ?? ''}`.trimEnd(),
  ).join('\n');
}
