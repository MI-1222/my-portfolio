/**
 * `/llms.txt` (LLM やエージェント向けのサイトの案内) の静的な生成。
 *
 * 記事、Playground、制作物の項目と、所属・言語は、データから作り、手書きの説明と実態がずれないようにする。
 * 固定の文言は、要約のひな形と、`Optional` の節の説明だけである。
 * 準備中の記事 (noindex) は記事の節に入れず、記事の無い制作物は公開リポジトリへのリンクだけを載せる。
 */
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { playgroundPath, playgrounds } from '../data/playgrounds';
import { profile } from '../data/profile';
import { projectPath, projects } from '../data/projects';
import { HISTORY_PATH, SITE_NAME, SITE_ORIGIN } from '../data/site';
import {
  buildLlmsTxt,
  selectRepositoryLinks,
  type LlmsLink,
} from '../lib/seo/llmsTxt';
import { toCanonicalUrl } from '../lib/seo/pageUrl';

/** llms.txt の本文を返す。`Content-Type` は `astro dev` での応答向けで、本番では Static Assets が拡張子から決める。 */
export const GET: APIRoute = async () => {
  const articles = (await getCollection('projects')).sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
  const articleIds = new Set(articles.map((entry) => entry.id));

  const articleLinks: LlmsLink[] = articles.map((entry) => ({
    title: entry.data.title,
    url: toCanonicalUrl(projectPath(entry.id), SITE_ORIGIN),
    description: entry.data.summary,
  }));

  const playgroundLinks: LlmsLink[] = playgrounds.map((item) => ({
    title: item.title,
    url: toCanonicalUrl(playgroundPath(item.id), SITE_ORIGIN),
    description: item.summary,
  }));

  const projectLinks = selectRepositoryLinks(projects, articleIds);

  const body = buildLlmsTxt({
    siteName: SITE_NAME,
    summary: `${profile.handle} (${profile.role}) の技術的な活動と制作物をまとめたポートフォリオ。`,
    details: [
      `${profile.affiliation}。主な言語は ${profile.coreLanguages.join(', ')}。`,
    ],
    sections: [
      { title: 'Articles', links: articleLinks },
      { title: 'Playground', links: playgroundLinks },
      { title: 'Projects', links: projectLinks },
      {
        title: 'Optional',
        links: [
          {
            title: 'History',
            url: toCanonicalUrl(HISTORY_PATH, SITE_ORIGIN),
            description: '学習や個人開発の歩みをまとめた経歴のタイムライン',
          },
          {
            title: 'GitHub',
            url: profile.githubUrl,
            description: 'GitHub のプロフィール',
          },
        ],
      },
    ],
  });

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
