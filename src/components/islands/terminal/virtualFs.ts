import type { VirtualFile } from './types';
import { profile } from '../../../data/profile';

/** 仮想ファイルシステムに格納される静的ファイル一覧。 */
export const VIRTUAL_FILES: Record<string, VirtualFile> = {
  'about.md': {
    name: 'about.md',
    description: 'プロフィールと設計思想の要約。',
    content: `# ${profile.handle} | Profile & Engineering Focus

- 所属: ${profile.affiliation}
- 領域: CLI Tooling, Web Development, Cloud Infrastructure
- 関心: 分かりやすい設計、型安全性、仕組みから理解して作ること
- 言語: ${profile.coreLanguages.join(', ')}
- 取り組んでいること: 日常や開発の不便を解消する小さなツールの制作、Rust / Go / TypeScript を用いた開発。
`,
  },
  'skills.txt': {
    name: 'skills.txt',
    description: '主要技術スタックと専門領域一覧。',
    content: `=====================================================
MI-1222 Technical Matrix
=====================================================

[Systems & Core]
- Rust: CLI Tools, CST/AST Parsers, Wasm
- Go: Cloud Run, API Servers, Concurrent Processing

[Web & Cloud Platform]
- Cloudflare: Workers, D1, R2, Pages (Edge-native SSG/SSR)
- ${profile.astroVersion}: Content-driven Architecture, Zero-JS by default
- TypeScript & Tailwind CSS v4: Strict Type Safety & Token Design

[Engineering Standards]
- Clean Architecture, Zero-copy Deserialization, AST/CST Manipulation
`,
  },
  'contact.txt': {
    name: 'contact.txt',
    description: '公開連絡先とリポジトリリンク。',
    content: `[GitHub] ${profile.githubUrl}
[Portfolio] ${profile.portfolioOriginLabel}
[Interactive] Use Command Palette (⌘K) or Terminal ([>_]) for fast navigation.
`,
  },
  '.secret': {
    name: '.secret',
    description: '隠しシステム設定ファイル。',
    content: `FLAG{RUST_MEMORY_SAFETY_AND_LEAN4_FORMAL_TRUTH}
Note: You found the hidden dotfile. No vulnerabilities here, only determinism!
`,
  },
  '.mishrc': {
    name: '.mishrc',
    description: 'mi-sh v1.0.0 起動設定およびエイリアス定義ファイル。',
    content: `# ~/.mishrc - mi-sh v1.0.0 runtime configuration

# Prompt & Environment
export SHELL="mi-sh"
export EDITOR="vim"

# Command Aliases
alias fv='fidelogic-vault'
alias sysinfo='neofetch'

# Hint: 'alias' コマンドでも登録済みの短縮コマンド一覧を確認できます。
`,
  },
};
