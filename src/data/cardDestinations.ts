/**
 * 制作物の一覧 (カードと行) が示す行き先の判定。
 */
import { extractProjectSlug, type ProjectItem } from './projects';
import {
  findPlaygroundByProjectId,
  playgrounds,
  type PlaygroundItem,
} from './playgrounds';

/** 制作物 1 件分の行き先。 */
export interface CardDestinations {
  /** 公開済みの記事があるか。 */
  readonly hasArticle: boolean;
  /** `link` が記事を指すのに記事が未公開で、準備中ページになるか。 */
  readonly isWipArticle: boolean;
  /** 制作物をブラウザで動かせるページ。無ければ `undefined`。 */
  readonly playground: PlaygroundItem | undefined;
}

/**
 * 制作物の一覧に出す行き先を返す。
 *
 * @param project 制作物の id と `link`。
 * @param articleIds 公開済みの記事の id (content collection の `entry.id`)。
 * @param items Playground の一覧。省略すると公開中の一覧。
 * @returns 記事とデモの有無。
 */
export function resolveCardDestinations(
  project: Pick<ProjectItem, 'id' | 'link'>,
  articleIds: ReadonlySet<string>,
  items: readonly PlaygroundItem[] = playgrounds,
): CardDestinations {
  const slug = extractProjectSlug(project.link);
  const hasArticle = slug !== null && articleIds.has(slug);
  return {
    hasArticle,
    isWipArticle: slug !== null && !hasArticle,
    playground: findPlaygroundByProjectId(project.id, items),
  };
}
