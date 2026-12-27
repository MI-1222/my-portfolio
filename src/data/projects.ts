/**
 * プロジェクトおよび技術成果物のデータ定義モジュール。
 * トップページ、コマンドパレット、ターミナル、記事ページで共通利用する。
 *
 * 制作物の共通情報 (カテゴリ、ステータス、アクセント、タグ、指標など) の正はこのモジュールである。
 * 記事 (`src/content/projects/<id>.mdx`) の frontmatter は記事固有の情報だけを持ち、
 * 記事ページは `requireProjectById` で同じ id の項目を引いて共通情報を補う。
 */

/**
 * 技術領域カテゴリの型定義。
 * `categories` の id から、絞り込み無しを表す `all` を除いて導出する。カテゴリを増減するときは `categories` だけを直す。
 */
export type ProjectCategory = Exclude<(typeof categories)[number]['id'], 'all'>;

/**
 * プロジェクトの公開ステータス型定義。
 */
export type ProjectStatus = 'OSS' | 'RESEARCH' | 'INTERNAL' | 'PLANNING';

/**
 * アクセントカラーの識別子型定義。
 */
export type ProjectAccent = 'cyan' | 'green' | 'coral' | 'purple';

/**
 * 定量的なインパクトを提示する工学的指標の型定義。
 */
export interface EngineeringMetric {
  /** 指標の項目名(例: 'Latency (p50)', 'Wasm Size')。 */
  label: string;
  /** 指標の表示文字列 (数値、版、短い語句)。2 つの値を並べる場合は ' / ' で区切る。 */
  value: string;
}

/**
 * 単一プロジェクト情報のインターフェース。
 */
export interface ProjectItem {
  /** 一意識別子(URLスラッグ等に使用)。 */
  id: string;
  /** プロジェクト名称。 */
  title: string;
  /** 副題または簡潔なキャッチコピー。 */
  subtitle: string;
  /** 所属する技術領域カテゴリ。 */
  category: ProjectCategory;
  /** 画面表示用のカテゴリラベル。 */
  categoryLabel: string;
  /** 使用技術スタック一覧。 */
  tags: string[];
  /** 課題と解決アプローチの要約文。 */
  summary: string;
  /** プロジェクトの稼働状態ステータス。 */
  status: ProjectStatus;
  /** カード表示時のアクセントカラー。 */
  accent: ProjectAccent;
  /** 看板作品(Featured)として強調表示するかどうか。 */
  featured: boolean;
  /** 詳細記事または外部リンクのパス。 */
  link?: string;
  /** GitHubリポジトリのURL(公開されている場合)。 */
  githubUrl?: string;
  /** パブリックリポジトリかどうか。 */
  isPublic: boolean;
  /** 定量的インパクトを即座に伝えるメトリクス一覧。 */
  metrics?: EngineeringMetric[];
  /** 技術的コアやアーキテクチャの核心要約。 */
  architectureHighlight?: string;
  /** コマンドパレットやターミナルでの検索用キーワード群。 */
  searchKeywords?: string[];
}

/**
 * 制作物の記事 (準備中のページを含む) のパスを返す。末尾の `/` は、配信の転送を避けるために付ける。
 *
 * @param slug 記事の slug。
 * @returns `/projects/<slug>/` の形のパス。
 */
export function projectPath(slug: string): string {
  return `/projects/${slug}/`;
}

/**
 * `/projects/<slug>/` 形式の内部リンクからスラッグを抽出する。
 * クエリ文字列・ハッシュ・末尾スラッシュを除去し、対象外のリンクの場合は `null` を返す。
 */
export function extractProjectSlug(link?: string): string | null {
  if (!link || !link.startsWith('/projects/')) {
    return null;
  }
  const withoutPrefix = link.slice('/projects/'.length);
  const pathOnly = withoutPrefix.split(/[?#]/, 1)[0] ?? '';
  const slug = pathOnly.replace(/\/+$/, '');
  return slug || null;
}

/**
 * sokuto のベンチマークの記録のうち、制作物の一覧とターミナルの再現の両方に出る値。
 * `tier1` と `tier2` は、Tier 1 と Tier 2 のモデルを表す。単位は、キーの名前と使う側で補う。
 */
export const sokutoFigures = {
  /** INT8 のモデルのファイルの大きさ (MiB)。 */
  int8ModelMib: { tier1: '278.4', tier2: '537.5' },
  /** Choice (K=3) の 1 問の推論時間の中央値 (ミリ秒)。 */
  choiceP50Ms: { tier1: '12.88', tier2: '23.47' },
  /** Banking77-ja の Choice (K=8) の正解率 (%)。 */
  choiceAccuracy: { tier1: '58.3', tier2: '85.7' },
  /** Banking77-ja の Choice (K=8) の Adaptive ECE (%)。 */
  adaptiveEce: { tier1: '27.2', tier2: '32.1' },
} as const;

/** fidelogic-vault の監査の値のうち、制作物の一覧とターミナルの両方に出るもの。 */
export const vaultFigures = {
  /** 本番ビルドの `vault.wasm` の大きさ。括弧の中は、Brotli で圧縮した大きさ。 */
  wasmSize: '138.5 KiB (53.3 KiB br)',
  /** 公理の監査を通した定理の数。 */
  auditedTheorems: '354',
  /** Rust のテストの件数。 */
  rustTests: '1,051',
  /** ブラウザの SDK のテストの件数。 */
  sdkTests: '1,751',
} as const;

/**
 * 全制作物のリスト。
 * 看板作品は `featured` で指定する。配列の順は、一覧の群の中の表示順になる。
 */
export const projects: ProjectItem[] = [
  // --------------------------------------------------------------------------
  // 一覧の先頭に出す作品 (看板かどうかは `featured` で指定する)
  // --------------------------------------------------------------------------
  {
    id: 'sokuto',
    title: 'sokuto: 非自己回帰型判断推論エンジンの設計と数理仕様',
    subtitle:
      '文章生成ゼロで、短い入力なら型付き確率決定をミリ秒で返す非自己回帰型推論基盤',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: [
      'Rust',
      'ModernBERT-ja',
      'ONNX Runtime',
      'WebAssembly',
      'Low-Latency',
    ],
    summary: `文章生成を排し、ModernBERT-jaの単一フォワードパス(標準の経路)で Choice, Score, Noul の型付き確率決定を返す、Rustと ONNX Runtime による推論エンジン。短い入力のChoice(K=3)の1問の推論は、Apple M4 Pro のCPUで${sokutoFigures.choiceP50Ms.tier1} / ${sokutoFigures.choiceP50Ms.tier2} ms(Tier 1 / Tier 2, p50, HTTPを含まない)である。Banking77-ja(自作の日本語発話154件, 770問, K=8, 説明文あり)の正解率は Tier 1 が${sokutoFigures.choiceAccuracy.tier1}%, Tier 2 が${sokutoFigures.choiceAccuracy.tier2}% で、Adaptive ECE は${sokutoFigures.adaptiveEce.tier1}% / ${sokutoFigures.adaptiveEce.tier2}%(Tier 1 / Tier 2)と較正に課題が残る。精度と較正の数値も Apple M4 Pro のmacOSでの測定である。入力の順序による結果の変動といった限界も併せて検証した。`,
    status: 'OSS',
    accent: 'purple',
    featured: true,
    link: projectPath('sokuto'),
    githubUrl: 'https://github.com/MI-1222/sokuto',
    isPublic: true,
    metrics: [
      {
        label: 'Choice p50 (K=3, T1/T2)',
        value: `${sokutoFigures.choiceP50Ms.tier1} / ${sokutoFigures.choiceP50Ms.tier2} ms`,
      },
      {
        label: 'Choice Acc (K=8, T1/T2)',
        value: `${sokutoFigures.choiceAccuracy.tier1}% / ${sokutoFigures.choiceAccuracy.tier2}%`,
      },
      {
        label: 'Adaptive ECE (K=8, T1/T2)',
        value: `${sokutoFigures.adaptiveEce.tier1}% / ${sokutoFigures.adaptiveEce.tier2}%`,
      },
      {
        label: 'INT8 Model (T1/T2)',
        value: `${sokutoFigures.int8ModelMib.tier1} / ${sokutoFigures.int8ModelMib.tier2} MiB`,
      },
    ],
    architectureHighlight:
      'Python学習とRust推論の境界分離(sokuto-wasmクレートは前後処理のみ), 標準の経路では1問につき単一のフォワードパス, Choiceの自由エネルギーによるOOD棄却(ID入力の誤棄却が多いのは課題), インプロセスDAG を備えた非自己回帰型判断基盤。',
    searchKeywords: [
      'sokuto',
      'rust',
      'non-autoregressive',
      'inference',
      'modernbert',
      'wasm',
      'onnx',
    ],
  },
  {
    id: 'fidelogic-vault',
    title:
      'fidelogic-vault: Wasm全入力の安全性を夢見て、4層の境界にたどり着くまで',
    subtitle:
      'Rocq証明・Rust実装・WAT逆アセンブル検査と、手放した機能たちの記録',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / Security',
    tags: [
      'Rocq',
      'Rust',
      'WebAssembly',
      'Client-side Encryption',
      'Formal Verification',
    ],
    summary:
      'Wasmへの全入力に対する安全性証明を目指して始まった、クライアント側で暗号化と復号を完結するVault基盤。空虚な証明, メモリ残留, 最適化とのいたちごっこを経て、4層の信頼境界と「保証しないこと」の地図を描くまでの設計判断と敗北の記録。',
    status: 'OSS',
    accent: 'cyan',
    featured: true,
    isPublic: true,
    link: projectPath('fidelogic-vault'),
    githubUrl: 'https://github.com/MI-1222/fidelogic-vault',
    metrics: [
      { label: 'Vault Wasm Size', value: vaultFigures.wasmSize },
      { label: 'Audited Theorems', value: vaultFigures.auditedTheorems },
      {
        label: 'Rust / SDK Tests',
        value: `${vaultFigures.rustTests} / ${vaultFigures.sdkTests}`,
      },
      { label: 'Verified Target', value: 'v0.2.0-beta.1' },
    ],
    architectureHighlight:
      '定理証明器Rocqによるモデルの証明, Rustのテスト, WAT静的逆アセンブル検査, Node.js上の線形メモリ走査 の4層で確かめる構成。',
    searchKeywords: [
      'fidelogic-vault',
      'rocq',
      'coq',
      'rust',
      'wasm',
      'client-side-encryption',
    ],
  },
  {
    id: 'lean4-skills',
    title: 'lean4-skills',
    subtitle:
      'Mathlib探索, 定理証明, エラー診断 を支援するAIエージェント向けの形式的証明スキル群',
    category: 'productivity',
    categoryLabel: 'Productivity & DX',
    tags: ['Lean 4', 'Mathlib', 'AI Agent', 'LSP'],
    summary:
      'AIコーディングエージェントが数学の形式的証明を自律的に進めるためのスキル群。lean --server との対話ゴール取得, 9編のエラー処方箋, Loogle型探索 を統合する。同梱のPythonスクリプトは標準ライブラリのみで動作し、追加パッケージは不要である。別途必要なのは Python 3.10 以上(library_dag.pyは3.11以上), Lean, Mathlib である。検索(Loogle, LeanSearch)は公開APIを利用する(Loogleはローカル実行も選べる)。',
    status: 'OSS',
    accent: 'green',
    featured: false,
    link: projectPath('lean4-skills'),
    githubUrl: 'https://github.com/MI-1222/lean4-skills',
    isPublic: true,
    metrics: [
      { label: 'Tested Lean', value: 'v4.35.0' },
      { label: 'Bundled Skills', value: '7 skills' },
      { label: 'Extra Python Deps', value: '0 (stdlib only)' },
    ],
    architectureHighlight:
      'LSP Tactic State の対話ループ, 9編のエラー処方箋 による形式的証明の支援。',
    searchKeywords: [
      'lean4-skills',
      'Lean 4',
      'Mathlib',
      'AI Agent',
      'Formal Verification',
      'LSP',
    ],
  },

  // --------------------------------------------------------------------------
  // Category 1: Systems & Foundations / AI
  // --------------------------------------------------------------------------
  {
    id: 'beamer-canvas',
    title: 'LaTeX Beamer Visual Canvas Editor',
    subtitle: 'LaTeX Beamer の編集を目指す、CSTパーサーとエディタの試作',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: ['Rust', 'Tauri v2', 'LaTeX', 'CST'],
    summary:
      'LaTeX Beamer のスライドを視覚的に編集するエディタを目指す、Tauri v2 とRustによる試作。Rustのクレートとして、コメント, 書式 を保つCST(具象構文木)のパーサー, 構造編集API, フレームとPDFページの対応表, TeXのコンパイル, PDFの画像化, Gitのコミット内容と差分の読み出し を実装し、パーサーは解析して再出力した結果が元の入力とバイト単位で一致することをテストしている。ただしこれらはまだアプリの画面に接続しておらず、キャンバス上での視覚編集, コードとの双方向同期 は未実装である。現状のアプリは、コードエディタ, テスト画像を表示する画面 までである。',
    status: 'PLANNING',
    accent: 'purple',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/beamer-canvas',
    isPublic: true,
    searchKeywords: ['beamer-canvas', 'Rust', 'Tauri', 'LaTeX', 'Beamer'],
  },
  {
    id: 'my-lean',
    title: 'Theorem Proving & Formalization',
    subtitle: 'Lean 4 による大学入試問題の形式化',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: ['Lean 4', 'Mathlib', 'Formalization', 'Exam Problems'],
    summary:
      '数学の定理の形式化を目標に、大学入試問題を Lean 4 で形式化する個人研究リポジトリ。問題によっては、定理を仮定に置く, 問題の条件を省いて計算の一部だけを確かめる にとどまり、問題文どおりの証明ではない。',
    status: 'RESEARCH',
    accent: 'purple',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/my-lean',
    isPublic: true,
    searchKeywords: [
      'my-lean',
      'Lean 4',
      'Mathlib',
      'Formalization',
      'Theorem Proving',
    ],
  },
  {
    id: 'lean-visualize',
    title: 'Lean 4 Proof Visualizer',
    subtitle:
      '定理証明のゴール状態とタクティック適用ツリーを俯瞰する証明可視化システムの構想',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: ['Lean 4', 'AST Visualization', 'Formal Verification', 'Graph UI'],
    summary:
      '形式手法・定理証明系における長大な証明ステップやゴール状態の分岐をグラフィカルに可視化し、証明全体の依存関係と進捗を直感的に把握できるようにする構想。未着手で、リポジトリはまだ無い。',
    status: 'PLANNING',
    accent: 'purple',
    featured: false,
    isPublic: false,
    searchKeywords: ['lean-visualize', 'Lean 4'],
  },
  {
    id: 'bihada',
    title: 'bihada',
    subtitle: '低レイヤ高速画像処理と顔特徴量抽出パイプラインの構想',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: ['Rust', 'Computer Vision', 'Image Pipeline'],
    summary:
      '顔画像の特徴抽出および写真加工を、Rustで高速かつメモリ安全に行う画像処理パイプラインの構想。リポジトリを用意した段階で、処理はまだ実装していない。',
    status: 'PLANNING',
    accent: 'purple',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/bihada',
    isPublic: true,
    searchKeywords: ['bihada', 'Rust'],
  },
  {
    id: 'hello-mojo',
    title: 'Mojo Language Benchmark & Demo',
    subtitle: 'Mojo言語の並列計算の検証と、言語機能のデモ',
    category: 'systems',
    categoryLabel: 'Systems & Foundations / AI',
    tags: ['Mojo', 'SIMD', 'Benchmark', 'High Performance'],
    summary:
      'Mojoの言語機能(comptime, ownership, struct, SIMD型)の小さなデモと、素数カウントでの Python, C, Mojo の速度比較(Apple M4 Pro, 各1回の計測)。単一スレッドではC(-O3)とほぼ同等で、parallelizeによる並列化で、単一スレッドの約5倍の速度になった。SIMD自体の性能計測はしていない。',
    status: 'RESEARCH',
    accent: 'purple',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/hello-mojo',
    isPublic: true,
    searchKeywords: ['hello-mojo', 'Mojo', 'SIMD', 'Benchmark'],
  },

  // --------------------------------------------------------------------------
  // Category 2: Cloud & Web Platforms
  // --------------------------------------------------------------------------
  {
    id: 'patto-md',
    title: 'patto-md',
    subtitle:
      'ローカルのMarkdownと添付画像をD&DでWeb公開するサーバーレス共有基盤',
    category: 'cloud',
    categoryLabel: 'Cloud & Web Platforms',
    tags: ['Cloudflare Workers', 'Astro', 'Cloudflare R2', 'TypeScript'],
    summary:
      '複雑なCMSを排し、登録なしで、手元の Markdown文書, 画像 をブラウザへD&Dして公開ボタンを押すと、共有URLを発行してWeb共有できる。登録なしの公開は 1, 7, 30日 のいずれかの期限付きで、無期限にするにはログインが必要。署名はWorkersが発行し、ブラウザは署名付き PUT URL でR2へ直接アップロードする。Cloudflareの無料利用枠での運用を目指して設計している。',
    status: 'OSS',
    accent: 'cyan',
    featured: false,
    link: projectPath('patto-md'),
    githubUrl: 'https://github.com/MI-1222/patto-md',
    isPublic: true,
    metrics: [
      { label: 'Cost Design', value: 'Free tier (design goal)' },
      { label: 'Upload Path', value: 'Direct R2 PUT' },
      { label: 'Architecture', value: 'Edge Native' },
    ],
    architectureHighlight:
      'Workers, D1, R2 で組んだサーバーレスの共有基盤。本文, 画像 は署名付き PUT URL でR2へ直接送る。',
    searchKeywords: [
      'patto-md',
      'Cloudflare Workers',
      'D1',
      'R2',
      'Astro',
      'Markdown',
      'Serverless',
    ],
  },
  {
    id: 'tex-tikz-server',
    title: 'TikZ / LaTeX SVG Rendering API',
    subtitle:
      'GCP Cloud Run 向けに設計した、Go製の TikZ / LaTeX SVGレンダリングAPI',
    category: 'cloud',
    categoryLabel: 'Cloud & Web Platforms',
    tags: ['Go', 'GCP Cloud Run', 'Docker', 'LRU Cache'],
    summary:
      'モバイル端末, TeX未導入の環境 から使えるように、TeX Live を同梱したGo製のAPIサーバーが、TikZコードをSVGに変換する。同一の コード, プリアンブル の再描画は、同じインスタンスのSHA-256をキーにしたインメモリのLRUキャッシュに残っている間は、TeXを実行せずに返す。Cloud Run へのデプロイ手順は用意したが、Cloud Run 上では計測しておらず、描画時間の測定値は公開していない。',
    status: 'OSS',
    accent: 'cyan',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/tex-tikz-server',
    isPublic: true,
    searchKeywords: [
      'tex-tikz-server',
      'Go',
      'Cloud Run',
      'Docker',
      'TikZ',
      'LaTeX',
      'SVG',
    ],
  },
  {
    id: 'latex-template',
    title: 'Portable TeX Environment (latex_template)',
    subtitle: '再現性, 可搬性 を高めたDockerコンテナLaTeXコンパイル環境',
    category: 'cloud',
    categoryLabel: 'Cloud & Web Platforms',
    tags: ['Docker', 'TeX', 'LaTeX', 'Makefile'],
    summary:
      'OS環境の差によるコンパイル結果の違いを避けるため、日本語LaTeXの実行環境をDockerコンテナに封入し、makeで ビルド, 整形 ができるテンプレート。',
    status: 'OSS',
    accent: 'cyan',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/latex_template',
    isPublic: true,
    searchKeywords: ['latex-template', 'Docker', 'LaTeX', 'TeX', 'Container'],
  },
  {
    id: 'my-portfolio',
    title: 'Interactive Engineering Portfolio (my-portfolio)',
    subtitle:
      '自身のことや開発した制作物を視覚的・インタラクティブに紹介する個人サイト',
    category: 'cloud',
    categoryLabel: 'Cloud & Web Platforms',
    tags: [
      'Astro',
      'Tailwind CSS v4',
      'Cloudflare Workers',
      'TypeScript',
      'Interactive UI',
    ],
    summary:
      '自らの技術的バックボーン, 多岐にわたる制作物 を、視覚的かつインタラクティブに体験できるポートフォリオサイト。サイバーミニマルな世界観のもと、ダーク / ライトのテーマ切り替え, コマンドパレット, 疑似ターミナル, ... といったインタラクションを備える。',
    status: 'OSS',
    accent: 'cyan',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/my-portfolio',
    isPublic: true,
    searchKeywords: [
      'my-portfolio',
      'Astro',
      'Cloudflare Workers',
      'TypeScript',
    ],
  },

  // --------------------------------------------------------------------------
  // Category 3: Productivity & Developer Experience
  // --------------------------------------------------------------------------
  {
    id: 'auto-matrix-code',
    title: 'Student Matrix Code Auto-Fill Extension',
    subtitle:
      'macOSキーチェーンと Native Messaging の連携で、拡張側に認証情報を保存しない自動入力拡張',
    category: 'productivity',
    categoryLabel: 'Productivity & Security',
    tags: ['TypeScript', 'Chrome MV3', 'Native Messaging', 'macOS Keychain'],
    summary:
      '学生証のログインとマトリクスコードの自動入力で、認証情報を拡張のストレージに保存しない。Chrome拡張(Manifest V3)が Native Messaging を介してmacOSキーチェーンから認証情報を取り出し、コンテントスクリプトには必要な値だけを渡して、ショートカットキー(⌘M)で入力して送信する。対応はmacOS版のChromeのみ。',
    status: 'OSS',
    accent: 'coral',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/auto-matrix-code',
    isPublic: true,
    searchKeywords: [
      'auto-matrix-code',
      'TypeScript',
      'Chrome MV3',
      'Keychain',
      'Native Messaging',
    ],
  },
  {
    id: 'obsidian-md2pdf',
    title: 'Obsidian PDF Exporter',
    subtitle: 'TikZ, Mermaid, 数式 をベクターPDFで書き出すObsidianプラグイン',
    category: 'productivity',
    categoryLabel: 'Productivity & DX',
    tags: ['TypeScript', 'Obsidian Plugin', 'Markdown', 'PDF Export'],
    summary:
      'Markdownをmarkdown-itでHTMLに変換し、数式(MathJax), Mermaid はプロセス内でSVGに描画してPDFに書き出す。TikZは、デスクトップではローカルのTeXで、モバイルでは設定したURLの自作tex-tikz-serverで描画する(デスクトップでもTeXが失敗すると、設定があればこのサーバーを使う)。動作を確認したのは デスクトップ(macOS), iOSの実機 だが、iOSでのTikZの描画は公開版では確かめていない。モバイルのPDF出力には Obsidian 1.15.0 以上が必要で、Androidは未確認。',
    status: 'OSS',
    accent: 'green',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/obsidian-md2pdf',
    isPublic: true,
    searchKeywords: [
      'obsidian-md2pdf',
      'Obsidian Plugin',
      'TypeScript',
      'markdown-it',
      'PDF',
      'TikZ',
    ],
  },
  {
    id: 'markdown-script',
    title: 'Markdown Script',
    subtitle: 'Markdownで書いた台本から、4列の表の台本PDFを生成するツール',
    category: 'productivity',
    categoryLabel: 'Productivity & DX',
    tags: ['TypeScript', 'Markdown', 'Puppeteer', 'PDF', 'GitHub Actions'],
    summary:
      'Markdownの見出し・引用・画像を「スライド・話し手・進行・ト書き」の4列の表に振り分け、PuppeteerでA4のPDFにする。直前の版との差分PDFや、GitHub ActionsでPDFを生成してDiscordへ送るワークフローの雛形も備える。sokutoによる息継ぎ位置や発話尺の推定と、練習用Webアプリとの同時出力は構想段階で、まだ実装していない。',
    status: 'OSS',
    accent: 'coral',
    featured: false,
    githubUrl: 'https://github.com/MI-1222/markdown-script',
    isPublic: true,
    searchKeywords: ['markdown-script', 'TypeScript', 'Puppeteer', 'Markdown'],
  },
];

/**
 * id に一致する制作物を返す。
 * 記事の id から制作物の共通情報を引く用途を想定し、対応する項目が無ければ例外でビルドを止める。
 *
 * @param id 制作物の id。記事では content collection の `entry.id` (ファイル名) を渡す。
 * @param items 検索対象の制作物一覧。既定は `projects`。
 * @returns 一致した制作物。
 * @throws {Error} 一致する制作物が無い場合。
 */
export function requireProjectById(
  id: string,
  items: readonly ProjectItem[] = projects,
): ProjectItem {
  const found = items.find((item) => item.id === id);
  if (!found) {
    throw new Error(
      `制作物 '${id}' が src/data/projects.ts に見つかりません。記事のファイル名と制作物の id を一致させてください。`,
    );
  }
  return found;
}

/**
 * カテゴリ一覧の定義。
 * トップの絞り込みタブとターミナルの `--category=` の候補に使い、`ProjectCategory` 型の正でもある。
 * 先頭の `all` は絞り込み無しを表し、制作物のカテゴリには使わない。
 */
export const categories = [
  { id: 'all', label: 'All Works' },
  { id: 'systems', label: 'Systems & AI' },
  { id: 'cloud', label: 'Cloud & Web' },
  { id: 'productivity', label: 'Productivity & DX' },
] as const;
