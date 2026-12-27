import type { CommandDefinition, VirtualFile } from './types';
import { collectAliases } from './commands/commandResolver';
import { profile } from '../../../data/profile';
import { skills } from '../../../data/skills';
import { formatSkillsSummary } from './skillDocuments';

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
- 取り組んでいること: 日常や開発の不便を解消する小さなツールの制作、${profile.coreLanguages.join(' / ')} を用いた開発。
`,
  },
  'skills.txt': {
    name: 'skills.txt',
    description: '技術のスキル (名前と、いつ使うか) の一覧。',
    content: formatSkillsSummary(skills, profile.credentials),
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
    description: 'mi-shの起動設定およびエイリアス定義ファイル。',
    content: (commands) => `# ~/.mishrc - mi-sh runtime configuration

# Prompt & Environment
export SHELL="mi-sh"

# Command Aliases
${collectAliases(commands)
  .map(({ alias, target }) => `alias ${alias}='${target}'`)
  .join('\n')}

# Hint: 'alias' コマンドでも登録済みの短縮コマンド一覧を確認できます。
`,
  },
};

/**
 * 仮想ファイルの本文を返す。
 *
 * @param file 読むファイル。
 * @param commands 登録済みのコマンド一覧。コマンドから作る本文で使う。
 * @returns ファイルの本文。
 */
export function readVirtualFile(
  file: VirtualFile,
  commands: readonly CommandDefinition[],
): string {
  return typeof file.content === 'function'
    ? file.content(commands)
    : file.content;
}
