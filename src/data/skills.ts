/**
 * ターミナルの `skills` と仮想ファイル `skills.txt` に載せる、技術のスキルの一覧。
 *
 * エージェントのスキル (`SKILL.md` の frontmatter) にならい、名前と「いつ使うか」を書いた説明を持つ。
 * 載せるのは、制作物 (`projects.ts`) の tags などサイトに既にある情報で裏付けられるものに限る。
 * 関連する制作物の id は `projects.ts` の id と一致させる (`dataIntegrity.test.ts` が検査する)。
 */

/** 1 つのスキルの定義。 */
export interface SkillItem {
  /** スキルの名前。小文字の英数字とハイフンで書く (例: `rust-systems`)。 */
  readonly name: string;
  /** いつ使うかを書いた説明。「〜するとき」の形で書く。 */
  readonly description: string;
  /** 関連する制作物の id (`projects.ts`)。 */
  readonly projectIds: readonly string[];
}

/** 技術のスキルの一覧。並びは表示の順である。 */
export const skills: readonly SkillItem[] = [
  {
    name: 'rust-systems',
    description:
      'Rust で CLI、パーサー (CST/AST)、画像処理、推論の組み込みを作るとき',
    projectIds: [
      'sokuto',
      'beamer-canvas',
      'bihada',
      'md-script-studio',
      'fidelogic-vault',
    ],
  },
  {
    name: 'go-cloud-run',
    description:
      'Go で API サーバーを書き、Docker で GCP Cloud Run に載せるとき',
    projectIds: ['tex-tikz-server'],
  },
  {
    name: 'cloudflare-edge',
    description: 'Cloudflare Workers と R2 で、Edge から配信するとき',
    projectIds: ['patto-md', 'my-portfolio'],
  },
  {
    name: 'astro-frontend',
    description:
      'Astro、TypeScript、Tailwind CSS v4 で静的サイトと Island を作るとき',
    projectIds: ['my-portfolio', 'patto-md'],
  },
  {
    name: 'typescript-tooling',
    description: 'TypeScript で Chrome 拡張や Obsidian のプラグインを作るとき',
    projectIds: ['auto-matrix-code', 'obsidian-md2pdf'],
  },
  {
    name: 'webassembly',
    description: 'Rust のコードを Wasm にして、ブラウザで動かすとき',
    projectIds: ['fidelogic-vault', 'md-script-studio'],
  },
  {
    name: 'formal-verification',
    description: 'Lean 4 や Rocq で、仕様や定理を機械で検証するとき',
    projectIds: [
      'lean4-skills',
      'my-lean',
      'fidelogic-vault',
      'lean-visualize',
    ],
  },
  {
    name: 'typesetting',
    description: 'LaTeX、TikZ、Typst で文書や図を組むとき',
    projectIds: [
      'latex-template',
      'tex-tikz-server',
      'beamer-canvas',
      'md-script-studio',
    ],
  },
];
