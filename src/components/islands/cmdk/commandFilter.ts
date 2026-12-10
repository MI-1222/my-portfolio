/**
 * コマンドパレットの検索 (絞り込みと並べ替え) を、DOM と Preact に依存しない純粋な関数で表す。
 *
 * - 先頭が `>` なら操作 (`actions`)、`/` なら移動 (`navigation`) の項目だけを、残りの語で絞り込む
 * - 先頭が `#` なら、タグに残りの語を含む項目に絞る (語が無ければ、タグを持つ項目すべて)
 * - それ以外は、題名、タグ、キーワード、副題の一致を点数にし、点数の高い順に並べる (同点は元の順)
 */
import type { CommandItem } from './commandItems';

/**
 * アイテムと検索語の一致判定を行う。
 *
 * @param item 検査対象のコマンドアイテム。
 * @param query 小文字化済みの検索クエリ。
 * @returns 一致する場合は `true`。
 */
export function matchItem(item: CommandItem, query: string): boolean {
  if (item.title.toLowerCase().includes(query)) {
    return true;
  }
  if (item.subtitle?.toLowerCase().includes(query)) {
    return true;
  }
  if (item.tags?.some((t) => t.toLowerCase().includes(query))) {
    return true;
  }
  if (item.keywords?.some((k) => k.toLowerCase().includes(query))) {
    return true;
  }
  return false;
}

/**
 * 検索クエリに基づきアイテムを絞り込み・スコアリングしてソートする。
 *
 * @param items 全アイテム一覧。
 * @param query 入力された検索クエリ。
 * @returns 絞り込まれたアイテム一覧。
 */
export function filterItems(
  items: readonly CommandItem[],
  query: string,
): readonly CommandItem[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return items;
  }

  if (trimmed.startsWith('>')) {
    const subQuery = trimmed.slice(1).trim();
    const actionItems = items.filter((i) => i.category === 'actions');
    if (!subQuery) {
      return actionItems;
    }
    return actionItems.filter((i) => matchItem(i, subQuery));
  }

  if (trimmed.startsWith('#')) {
    const subQuery = trimmed.slice(1).trim();
    if (!subQuery) {
      return items.filter((i) => Boolean(i.tags && i.tags.length > 0));
    }
    return items.filter((i) =>
      i.tags?.some((t) => t.toLowerCase().includes(subQuery)),
    );
  }

  if (trimmed.startsWith('/')) {
    const subQuery = trimmed.slice(1).trim();
    const navItems = items.filter((i) => i.category === 'navigation');
    if (!subQuery) {
      return navItems;
    }
    return navItems.filter((i) => matchItem(i, subQuery));
  }

  return items
    .map((item) => {
      let score = 0;
      const titleLower = item.title.toLowerCase();
      if (titleLower === trimmed) {
        score += 100;
      } else if (titleLower.startsWith(trimmed)) {
        score += 60;
      } else if (titleLower.includes(trimmed)) {
        score += 30;
      }

      if (item.tags?.some((t) => t.toLowerCase().includes(trimmed))) {
        score += 25;
      }
      if (item.keywords?.some((k) => k.toLowerCase().includes(trimmed))) {
        score += 20;
      }
      if (item.subtitle?.toLowerCase().includes(trimmed)) {
        score += 10;
      }

      return { item, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
