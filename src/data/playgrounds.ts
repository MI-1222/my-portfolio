/**
 * Playground (制作物をブラウザの中で動かせるページ) の一覧。`/playground/` の目次、トップの制作物の一覧、コマンドパレットが使う。
 *
 * 各ページは `src/pages/playground/<id>.astro` に置き、`/playground/<id>/` で開く。
 * 一覧とページの対応は `dataIntegrity.test.ts` が検査する。
 * `/playground` の配下は Wasm のパス (`src/lib/isolation/wasmPaths.ts`) で、Worker が COOP / COEP と Wasm 用の CSP を付ける。
 */
import type { ProjectAccent } from './projects';

/** Playground の目次ページのパス。 */
export const PLAYGROUND_INDEX_PATH = '/playground/';

/** Playground の 1 件。 */
export interface PlaygroundItem {
  /** ページのスラッグ。`src/pages/playground/<id>.astro` のファイル名と同じにする。 */
  readonly id: string;
  /** 題材の制作物の id (`projects.ts`)。目次のカードはその制作物の記事へリンクし、トップの一覧はこのページへリンクする。一覧の中で重ならないようにする。 */
  readonly projectId: string;
  /** カードの題。 */
  readonly title: string;
  /** 動かしているものと、試せることの要約。 */
  readonly summary: string;
  /** 動かしている配布物の段階の表示。 */
  readonly releaseLabel: string;
  /** カードに出す技術のタグ。 */
  readonly tags: readonly string[];
  /** カードのアクセントカラー。 */
  readonly accent: ProjectAccent;
  /** コマンドパレットの候補の副題に出す、英語の呼び名。後ろにページのパスを添える。 */
  readonly paletteLabel: string;
  /** コマンドパレットの詳細の欄に出す、短い要約。 */
  readonly paletteSummary: string;
  /** コマンドパレットの検索語。全 Playground に共通の語と id は、パレットの側で足すため書かない。 */
  readonly searchKeywords: readonly string[];
}

/** 公開している Playground。目次は、この順に並べる。 */
export const playgrounds: readonly PlaygroundItem[] = [
  {
    id: 'fidelogic-vault',
    projectId: 'fidelogic-vault',
    title: 'fidelogic-vault Playground',
    summary:
      'Release で配布している SDK と Wasm をブラウザの中だけで動かし、Vault の作成、解錠、保存、施錠と、ファイルのバイト列を確かめられます。攻撃者のパネルでは、ファイルを持ち出した者 (L1) と API を呼べる者 (L2) の攻撃を試せます。メモリを覗ける者 (L3) の走査の記録と、ページの中・ハードウェア (L4) の脅威の一覧も載せています。',
    releaseLabel: 'beta (Pre-release)',
    tags: ['WebAssembly', 'Rust', 'Client-side Encryption'],
    accent: 'cyan',
    paletteLabel: 'Interactive Wasm Sandbox',
    paletteSummary:
      'ブラウザ上で vault.wasm を動かし、暗号化操作, L1/L2の攻撃の実行, L3の記録の再生 を体験。',
    searchKeywords: ['wasm'],
  },
  {
    id: 'sokuto',
    projectId: 'sokuto',
    title: 'sokuto Playground',
    summary:
      '想定内, 境界, 想定外 の例文について、Tier 1, Tier 2 の確率, ゲーティングの経路, OODとエネルギー, サーバー内の時間 を見比べられます。既定では手元のFP32のモデルであらかじめ推論した結果を再生し、ブラウザは推論せず、何も送信しません。ライブ推論に切り替えると、入力した文を Cloudflare Workers を経由して Cloud Run へ送り、Tier 1 を判定します。WASMに切り替えると、初回に約 512 MiB のモデルを取得し、入力した文を送信せずに、ブラウザの中で Tier 1 を判定します。',
    releaseLabel: 'beta (事前計算, ライブ推論, WASM)',
    tags: ['Rust', 'ONNX Runtime', 'OOD'],
    accent: 'purple',
    paletteLabel: 'Interactive Inference Demo',
    paletteSummary:
      '例文の Tier 1, Tier 2 の確率と、ゲーティングの経路を確認。ライブ推論と WASM では、入力した文の Tier 1 を判定。',
    searchKeywords: ['wasm', 'onnx', 'inference', '推論'],
  },
];

/**
 * Playground のページのパスを返す。
 *
 * @param id Playground の id。
 * @returns `/playground/<id>/` の形のパス。
 */
export function playgroundPath(id: string): string {
  return `${PLAYGROUND_INDEX_PATH}${id}/`;
}

/**
 * id に一致する Playground を返す。各 Playground のページが、自身の表示 (段階の表示など) を一覧から引くのに使う。
 *
 * @param id Playground の id。
 * @param items 探す一覧。省略すると {@link playgrounds}。
 * @returns 一致した Playground。
 * @throws 一致する Playground が無い場合。ページと一覧の id がずれると、ビルドが失敗する。
 */
export function requirePlaygroundById(
  id: string,
  items: readonly PlaygroundItem[] = playgrounds,
): PlaygroundItem {
  const found = items.find((item) => item.id === id);
  if (!found) {
    throw new Error(
      `Playground '${id}' が src/data/playgrounds.ts に見つかりません。ページのファイル名と一覧の id を一致させてください。`,
    );
  }
  return found;
}

/**
 * 制作物に対応する Playground を返す。制作物の一覧が、デモへのリンクを出すかの判定に使う。
 *
 * @param projectId 制作物の id (`projects.ts`)。
 * @param items 探す一覧。省略すると {@link playgrounds}。
 * @returns 対応する Playground。無ければ `undefined`。
 */
export function findPlaygroundByProjectId(
  projectId: string,
  items: readonly PlaygroundItem[] = playgrounds,
): PlaygroundItem | undefined {
  return items.find((item) => item.projectId === projectId);
}
