/**
 * サイト全体で共有する公開プロフィールおよび基本技術スタックの単一データソース。
 * 各ページ・コンポーネント・ターミナル仮想環境から参照し、表記ゆれを防ぐ。
 */

/** 公開プロフィール情報の型定義。 */
export interface PublicProfile {
  /** ハンドルネーム。 */
  handle: string;
  /** 肩書。 */
  role: string;
  /** 所属表記(日本語)。 */
  affiliation: string;
  /** 所属表記(英語)。 */
  affiliationEn: string;
  /** 公開する保有資格一覧。 */
  credentials: string[];
  /** 主要プログラミング言語一覧。 */
  coreLanguages: string[];
  /** サイトの構築に使用している Astro の版数表記。 */
  astroVersion: string;
  /** GitHub プロフィール URL。 */
  githubUrl: string;
  /** ポートフォリオの公開 URL 表記(ドメイン確定までは汎用表記)。 */
  portfolioOriginLabel: string;
  /** 履歴ページのシステム稼働ステータス表記。 */
  systemStatus: string;
}

/** サイト共通の公開プロフィールデータ。 */
export const profile: PublicProfile = {
  handle: 'MI-1222',
  role: 'Systems & Cloud Architecture Engineer',
  affiliation: '東京科学大学 (旧 東京工業大学) 在学',
  affiliationEn: 'Institute of Science Tokyo (formerly Tokyo Tech)',
  credentials: ['応用情報技術者試験 (AP)'],
  coreLanguages: ['Rust', 'Go', 'TypeScript', 'Lean 4'],
  astroVersion: 'Astro 7.x',
  githubUrl: 'https://github.com/MI-1222',
  portfolioOriginLabel: 'current origin',
  systemStatus: 'NOMINAL // REPOSITORY_ONLINE',
};
