/**
 * `/llms.txt` (LLM やエージェント向けのサイトの案内。https://llmstxt.org の形式) の本文の組み立て。
 *
 * 形式: H1 のサイト名、引用の要約、H2 の節ごとのリンクの一覧。
 * `Optional` の節は、読み手が文脈を節約したいときに省ける情報を置く節で、節の並びの最後に置く。
 */
import type { ProjectItem } from '../../data/projects';

/** 一覧の 1 項目。 */
export interface LlmsLink {
  /** リンクの表示名。 */
  title: string;
  /** 絶対 URL。 */
  url: string;
  /** 項目の説明。省略できる。 */
  description?: string;
}

/** H2 の 1 節。 */
export interface LlmsSection {
  /** 節の見出し。 */
  title: string;
  /** 節のリンク。空の節は出力しない。 */
  links: readonly LlmsLink[];
}

/** `buildLlmsTxt` の入力。 */
export interface LlmsTxtInput {
  /** サイト名 (H1)。 */
  siteName: string;
  /** サイトの要約 (引用)。 */
  summary: string;
  /** 要約の後に置く補足の段落。 */
  details?: readonly string[];
  /** 節。並べた順に出力する。`Optional` の節を含める場合は最後に置く。 */
  sections: readonly LlmsSection[];
}

/**
 * 1 行に収めるため、改行と連続する空白を 1 つの空白にまとめる。
 *
 * @param text 元の文字列。
 * @returns 1 行にした文字列。
 */
function toSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Markdown のリンクの表示名で、リンクの構文を壊す角括弧とバックスラッシュをエスケープする。
 *
 * @param title 表示名。
 * @returns エスケープした表示名。
 */
function escapeLinkTitle(title: string): string {
  return toSingleLine(title).replace(
    /[\\[\]]/g,
    (character) => `\\${character}`,
  );
}

/**
 * URL を、Markdown のリンクの括弧の中に置ける形にする。
 * 空白などは `encodeURI` で、リンクの終わりと誤読される丸括弧は `%28`、`%29` で表す。
 *
 * @param url 絶対 URL。
 * @returns エンコードした URL。
 */
function encodeLinkUrl(url: string): string {
  return encodeURI(decodeURI(url))
    .replaceAll('(', '%28')
    .replaceAll(')', '%29');
}

/**
 * 1 項目を Markdown の箇条書きの行にする。
 *
 * @param link 項目。
 * @returns `- [表示名](URL): 説明` の形の行。
 */
function formatLink(link: LlmsLink): string {
  const line = `- [${escapeLinkTitle(link.title)}](${encodeLinkUrl(link.url)})`;
  const description = link.description ? toSingleLine(link.description) : '';
  return description ? `${line}: ${description}` : line;
}

/**
 * llms.txt の本文を作る。
 *
 * @param input サイトの情報と節。
 * @returns 末尾に改行の付いた本文。
 */
export function buildLlmsTxt(input: LlmsTxtInput): string {
  const blocks: string[] = [
    `# ${toSingleLine(input.siteName)}`,
    `> ${toSingleLine(input.summary)}`,
    ...(input.details ?? []).map(toSingleLine),
  ];
  for (const section of input.sections) {
    if (section.links.length === 0) {
      continue;
    }
    blocks.push(
      [
        `## ${toSingleLine(section.title)}`,
        '',
        ...section.links.map(formatLink),
      ].join('\n'),
    );
  }
  return `${blocks.join('\n\n')}\n`;
}

/**
 * 記事の無い制作物のうち、公開リポジトリのあるものを、リポジトリへのリンクにする。
 * 非公開の制作物 (`isPublic` が `false`) と、リポジトリの URL が無い制作物は載せない。
 * 記事のある制作物は記事の節に載せるため、ここでは除く。
 *
 * @param projects 制作物の一覧。並びを保つ。
 * @param articleIds 記事のある制作物の id。
 * @returns リポジトリへのリンクの一覧。説明は副題である。
 */
export function selectRepositoryLinks(
  projects: readonly ProjectItem[],
  articleIds: ReadonlySet<string>,
): LlmsLink[] {
  return projects.flatMap((item) =>
    !articleIds.has(item.id) && item.isPublic && item.githubUrl
      ? [{ title: item.title, url: item.githubUrl, description: item.subtitle }]
      : [],
  );
}
