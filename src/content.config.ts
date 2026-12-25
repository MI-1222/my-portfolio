import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/**
 * 制作物の技術解説記事のコンテンツコレクション定義。
 *
 * frontmatter は記事固有の情報だけを持つ。カテゴリ、ステータス、アクセント、タグ、
 * GitHub の URL、指標などの制作物の共通情報は `src/data/projects.ts` を正とし、
 * 記事ページがファイル名 (`entry.id`) と同じ id の項目を引いて補う。
 * 共通情報を frontmatter に書き戻して二重定義が再発しないよう、未知の項目はビルドエラーにする。
 */
const projects = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/projects' }),
  schema: z
    .object({
      /** 記事の見出し。制作物一覧のカードの名称とは別に持つ。 */
      title: z.string(),
      /** 記事の副題。 */
      subtitle: z.string(),
      /** 初回公開日。 */
      publishedAt: z.coerce.date(),
      /** 最終更新日。 */
      updatedAt: z.coerce.date().optional(),
      /** 記事の要約文。`/llms.txt` の記事の説明に使う。 */
      summary: z.string(),
      /**
       * ページの meta description、共有時のカード、構造化データに使う短い説明。
       * 検索結果や共有のカードでは長い文が途中で切れるため、120 文字までにする。
       */
      description: z.string().min(1).max(120),
      /** 記事の冒頭に出す要点。省略すると枠を出さない。 */
      lead: z
        .object({
          /** なぜ作ったか。 */
          motivation: z.string().min(1),
          /** 主な判断。 */
          decision: z.string().min(1),
          /** 現状。 */
          current: z.string().min(1),
        })
        .strict()
        .optional(),
      /** デモまたは公開サイト URL。外部 URL または `/` 始まりのサイト内相対パス。 */
      demoUrl: z
        .union([
          z.url(),
          z
            .string()
            .regex(
              /^\/(?!\/)/,
              'サイト内相対パスは `/` 始まりで指定してください。',
            ),
        ])
        .optional(),
      /** 動作検証済みランタイム・言語バージョン一覧。 */
      verifiedVersions: z.array(z.string()).optional(),
      /** ターミナルから直接呼び出せる推奨コマンド。 */
      cliCommand: z.string().optional(),
    })
    .strict(),
});

/** Astro Content Collections の登録定義オブジェクト。 */
export const collections = {
  projects,
};
