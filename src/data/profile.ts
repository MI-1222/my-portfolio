/**
 * サイト全体で共有する公開プロフィールおよび基本技術スタックの単一データソース。
 * 各ページ・コンポーネント・ターミナル仮想環境から参照し、表記ゆれを防ぐ。
 */
import { SITE_ORIGIN } from './site';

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
  /** 関心と開発の中心にする領域(日本語)。 */
  focusAreas: string[];
  /** 関心と開発の中心にする領域の英語表記。`focusAreas` と同じ順にする。 */
  focusAreasEn: string[];
  /** 公開する保有資格一覧。 */
  credentials: string[];
  /** 公開する保有資格一覧の英語表記。英語で出力するターミナルの略歴が使う。`credentials` と同じ順にする。 */
  credentialsEn: string[];
  /** 主要プログラミング言語一覧。 */
  coreLanguages: string[];
  /** サイトの構築に使用している Astro の版数表記。 */
  astroVersion: string;
  /** GitHub プロフィール URL。 */
  githubUrl: string;
  /** ポートフォリオの公開 URL 表記。値は `site.ts` の `SITE_ORIGIN` を使う。 */
  portfolioOriginLabel: string;
}

/** サイト共通の公開プロフィールデータ。 */
export const profile: PublicProfile = {
  handle: 'MI-1222',
  role: 'Student Software Developer',
  affiliation: '東京科学大学 (旧 東京工業大学) 在学',
  affiliationEn: 'Institute of Science Tokyo (formerly Tokyo Tech)',
  focusAreas: ['低レイヤ', 'クラウド', 'Web基盤'],
  focusAreasEn: ['Systems', 'Cloud', 'Web'],
  credentials: ['応用情報技術者試験 (AP)'],
  credentialsEn: ['AP (Applied Information Technology Engineer)'],
  coreLanguages: ['Rust', 'Go', 'TypeScript'],
  astroVersion: 'Astro 7.x',
  githubUrl: 'https://github.com/MI-1222',
  portfolioOriginLabel: SITE_ORIGIN,
};
