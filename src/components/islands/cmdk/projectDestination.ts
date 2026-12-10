import type { ProjectItem } from '../../../data/projects';

/**
 * コマンドパレットで制作物を選んだときの遷移先。
 *
 * - `internal`: サイト内のパス。ソフト遷移、または同じページ内のスクロールで移動する。
 * - `external`: 外部の URL。新しいタブで開く。
 */
export type ProjectDestination =
  | { readonly kind: 'internal'; readonly url: string }
  | { readonly kind: 'external'; readonly url: string };

/**
 * トップの制作物一覧の節への、ページ内リンク。
 * カードの要素は制作物ごとの `id` を持たないため、リンクの無い制作物はこの節へ移す。
 */
const WORKS_SECTION_URL = '/#works';

/**
 * 制作物の遷移先を決める。
 *
 * 記事 (`link`) を優先し、無ければ GitHub のリポジトリ (`githubUrl`) を外部リンクとして開く。
 * どちらも無い制作物は、トップの制作物一覧の節 (`/#works`) へ移す。
 *
 * @param project 遷移先を決める制作物。`link` と `githubUrl` だけを読む。
 * @returns 遷移先の種別と URL。
 */
export function resolveProjectDestination(
  project: Pick<ProjectItem, 'link' | 'githubUrl'>,
): ProjectDestination {
  if (project.link) {
    return { kind: 'internal', url: project.link };
  }
  if (project.githubUrl) {
    return { kind: 'external', url: project.githubUrl };
  }
  return { kind: 'internal', url: WORKS_SECTION_URL };
}
