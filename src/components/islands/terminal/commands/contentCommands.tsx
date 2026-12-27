import type { JSX } from 'preact';
import type { CommandDefinition, CommandContext } from '../types';
import { categories, projects } from '../../../../data/projects';
import { HISTORY_PATH } from '../../../../data/site';
import { timelineCommits } from '../../../../data/history';
import { profile } from '../../../../data/profile';
import { skills, type SkillItem } from '../../../../data/skills';
import {
  findSkill,
  formatSkillDocument,
  searchSkills,
  SKILLS_HINT,
  SKILLS_USAGE,
} from '../skillDocuments';

/** `--category=` に指定できる技術領域カテゴリの id 一覧 (絞り込み無しを表す `all` を除く)。 */
const categoryIds = categories
  .map((category) => category.id)
  .filter((id) => id !== 'all');

/** `whoami` の言語の札のうち、既定 (シアン) 以外の色にする言語。 */
const LANGUAGE_TAG_CLASSES: Readonly<Record<string, string>> = {
  TypeScript: 'text-accent-green',
};

/**
 * スキルの名前と説明を、1 つずつ行に並べる。
 * 部品ではなく JSX を返す関数として呼ぶ (テストの文字の取り出しが関数の部品を描画しないため)。
 *
 * @param list 並べるスキル。
 * @param showProjects 関連する制作物の id も添えるか。`grep` では、制作物の id で一致した理由が見えるように添える。
 * @returns スキルの行の並び。
 */
function renderSkillRows(
  list: readonly SkillItem[],
  showProjects = false,
): JSX.Element {
  return (
    <div class="space-y-1">
      {list.map((skill) => (
        <div key={skill.name} data-skill={skill.name}>
          <span class="inline-block w-40 font-bold text-accent-green">
            {skill.name}
          </span>
          <span class="text-text-primary">{skill.description}</span>
          {showProjects && (
            <div class="pl-4 text-[11px] text-text-muted">
              関連: {skill.projectIds.join(', ')}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * プロジェクト・経歴・プロフィールなどのコンテンツ系コマンド群。
 */
export const contentCommands: CommandDefinition[] = [
  {
    name: 'whoami',
    summary: '制作者のプロフィール要約',
    description: '制作者のプロフィールとエンジニアリング思想を表示する。',
    usage: 'whoami',
    handler: (_args: string[], context: CommandContext) => {
      context.addLine({
        type: 'output',
        node: (
          <div class="space-y-1.5 py-1 text-xs">
            <div class="text-sm font-bold tracking-wide text-accent-cyan">
              {profile.handle} | {profile.role}
            </div>
            <div class="text-text-secondary">{profile.affiliation}。</div>
            <div class="leading-relaxed text-text-primary">
              Rust を使った CLI やパーサー、Go / Cloud Run
              によるバックエンド、TypeScript での Web
              ツールなどをマイペースに作っています。
            </div>
            <div class="flex flex-wrap gap-2 pt-1 text-[11px]">
              {profile.coreLanguages.map((language) => (
                <span
                  key={language}
                  class={`rounded border border-border-subtle bg-surface px-2 py-0.5 ${LANGUAGE_TAG_CLASSES[language] ?? 'text-accent-cyan'}`}
                >
                  {language}
                </span>
              ))}
              <span class="rounded border border-border-subtle bg-surface px-2 py-0.5 text-accent-coral">
                Cloudflare Workers
              </span>
              <span class="rounded border border-border-subtle bg-surface px-2 py-0.5 text-text-secondary">
                {profile.astroVersion}
              </span>
            </div>
            <div class="pt-1 text-[11px] text-text-muted">
              関連コマンド: 'skills', 'projects', 'history', 'cat about.md'
            </div>
          </div>
        ),
      });
    },
  },
  {
    name: 'projects',
    summary: '制作物一覧・詳細の探査',
    description: '制作物の一覧または指定作品の詳細を表示する。',
    usage: `projects [--category=<${['all', ...categoryIds].join('|')}>] [project-id]`,
    subCommands: [
      ...['all', ...categoryIds].map((id) => `--category=${id}`),
      ...projects.map((project) => project.id),
    ],
    handler: (args: string[], context: CommandContext) => {
      // 不明なオプションと不明なカテゴリは、id の指定より先に弾く。
      if (args.includes('--category')) {
        context.addLine({
          type: 'error',
          text: `projects: --category には値が必要です (例: --category=${categoryIds[0]})。`,
        });
        return;
      }
      const unknownOption = args.find(
        (arg) => arg.startsWith('-') && !arg.startsWith('--category='),
      );
      if (unknownOption) {
        context.addLine({
          type: 'error',
          text: `projects: 不明なオプション '${unknownOption}'。使用方法: projects [--category=<${['all', ...categoryIds].join('|')}>] [project-id]`,
        });
        return;
      }

      // カテゴリ絞り込みの値を検証する。複数あればすべて検証し、最後の値で絞り込む。`all` は絞り込まない。
      const categoryValues = args
        .filter((arg) => arg.startsWith('--category='))
        .map((arg) => arg.slice('--category='.length));
      const unknownCategory = categoryValues.find(
        (value) =>
          value.toLowerCase() !== 'all' &&
          !categoryIds.some((id) => id.toLowerCase() === value.toLowerCase()),
      );
      if (unknownCategory !== undefined) {
        context.addLine({
          type: 'error',
          text: `projects: 不明なカテゴリ '${unknownCategory}'。指定できる値: ${['all', ...categoryIds].join(', ')}`,
        });
        return;
      }
      const categoryValue = categoryValues.at(-1) ?? null;
      const targetCategory =
        categoryValue !== null && categoryValue.toLowerCase() !== 'all'
          ? categoryValue
          : null;

      // 特定IDの直接指定があるか判定する。
      const targetId = args.find((arg) => !arg.startsWith('-'));
      if (targetId) {
        const found = projects.find(
          (p) =>
            p.id.toLowerCase() === targetId.toLowerCase() ||
            p.title.toLowerCase() === targetId.toLowerCase(),
        );

        if (!found) {
          context.addLine({
            type: 'error',
            text: `制作物 '${targetId}' が見つかりませんでした。'projects' で一覧を確認してください。`,
          });
          return;
        }

        context.addLine({
          type: 'output',
          node: (
            <div class="space-y-2 py-1 text-xs">
              <div class="flex items-center gap-2">
                <span class="text-sm font-bold text-accent-cyan">
                  {found.title}
                </span>
                <span class="rounded border border-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-text-muted uppercase">
                  {found.status}
                </span>
                {found.featured && (
                  <span class="rounded border border-accent-coral/30 bg-accent-coral/10 px-1.5 py-0.5 font-mono text-[10px] text-accent-coral">
                    Featured
                  </span>
                )}
              </div>
              <div class="text-text-secondary">{found.subtitle}</div>
              <div class="leading-relaxed text-text-primary">
                {found.summary}
              </div>

              {found.metrics && found.metrics.length > 0 && (
                <div class="grid grid-cols-2 gap-2 py-1 sm:grid-cols-3">
                  {found.metrics.map((m) => (
                    <div class="rounded border border-border-subtle bg-surface/60 p-1.5">
                      <div class="text-[10px] text-text-muted">{m.label}</div>
                      <div class="font-mono font-bold text-accent-green">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div class="flex flex-wrap gap-1.5 pt-1">
                {found.tags.map((tag) => (
                  <span class="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                    #{tag}
                  </span>
                ))}
              </div>

              <div class="flex gap-4 pt-1 text-[11px]">
                {found.link && (
                  <button
                    type="button"
                    class="flex cursor-pointer items-center gap-1 text-accent-cyan hover:underline"
                    onClick={() => {
                      context.closeTerminal();
                      context.navigateTo(found.link!);
                    }}
                  >
                    <span>詳細ページへ移動 →</span>
                  </button>
                )}
                {found.githubUrl && (
                  <a
                    href={found.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-text-secondary hover:text-text-primary hover:underline"
                  >
                    GitHub を開く ↗
                  </a>
                )}
              </div>
            </div>
          ),
        });
        return;
      }

      const filtered = targetCategory
        ? projects.filter(
            (p) => p.category.toLowerCase() === targetCategory.toLowerCase(),
          )
        : projects;

      context.addLine({
        type: 'output',
        node: (
          <div class="space-y-2 py-1 text-xs">
            <div class="font-semibold text-accent-cyan">
              制作物一覧{' '}
              {targetCategory
                ? `(Category: ${targetCategory})`
                : `(全${projects.length}件)`}
              :
            </div>
            <div class="space-y-1">
              {filtered.map((item, idx) => (
                <div class="flex flex-col justify-between gap-1 border-b border-border-subtle/40 py-1 last:border-0 sm:flex-row sm:items-center">
                  <div class="flex items-center gap-2">
                    <span class="w-6 font-mono text-text-muted">
                      [{String(idx + 1).padStart(2, '0')}]
                    </span>
                    <button
                      type="button"
                      class="cursor-pointer text-left font-bold text-accent-green hover:underline"
                      onClick={() => {
                        context.addLine({
                          type: 'input',
                          text: `projects ${item.id}`,
                        });
                        contentCommands
                          .find((c) => c.name === 'projects')
                          ?.handler([item.id], context);
                      }}
                    >
                      {item.title}
                    </button>
                    {item.featured && (
                      <span class="rounded border border-accent-coral/20 bg-accent-coral/10 px-1 py-0.5 text-[9px] text-accent-coral">
                        Top
                      </span>
                    )}
                  </div>
                  <div class="truncate text-[11px] text-text-secondary sm:max-w-md">
                    {item.subtitle}
                  </div>
                </div>
              ))}
            </div>
            <div class="pt-1 text-[11px] text-text-muted">
              ヒント: 'projects &lt;id&gt;' で詳細表示、または 'projects
              --category=&lt;{['all', ...categoryIds].join('|')}&gt;'
              で絞り込めます。
            </div>
          </div>
        ),
      });
    },
  },
  {
    name: 'history',
    summary: 'Git風タイムラインコミットログ',
    description: 'Git風タイムラインの直近コミットログを表示する。',
    usage: 'history [-n <count>]',
    subCommands: ['-n'],
    subCommandArgs: { '-n': ['5', '10'] },
    handler: (args: string[], context: CommandContext) => {
      let count = 6;
      for (let index = 0; index < args.length; index += 1) {
        if (args[index] !== '-n') {
          context.addLine({
            type: 'error',
            text: `history: 不明な引数 '${args[index]}'。使用方法: history [-n <count>]`,
          });
          return;
        }
        const value = args[index + 1];
        if (
          value === undefined ||
          !/^[0-9]+$/.test(value) ||
          Number(value) < 1
        ) {
          context.addLine({
            type: 'error',
            text: `history: -n には 1 以上の整数を指定してください (指定: '${value ?? ''}')。`,
          });
          return;
        }
        count = Number(value);
        index += 1;
      }

      // `timelineCommits` は古い順のため、末尾から取り、`/history` と同じ新しい順に並べる。
      const recentCommits = timelineCommits.slice(-count).reverse();

      context.addLine({
        type: 'output',
        node: (
          <div class="space-y-1.5 py-1 font-mono text-xs">
            <div class="font-bold text-accent-cyan">
              Git Commit Graph (Recent {recentCommits.length} commits):
            </div>
            <div class="space-y-1">
              {recentCommits.map((c) => (
                <div class="flex items-start gap-2">
                  <span class="font-bold text-accent-green select-none">*</span>
                  <span class="text-accent-coral">{c.hash}</span>
                  <span class="text-text-muted">[{c.timestamp}]</span>
                  <span class="flex-1 text-text-primary">
                    {c.commitMessage}
                  </span>
                  <span class="text-[11px] text-accent-purple">
                    ({c.branch})
                  </span>
                </div>
              ))}
            </div>
            <div class="flex items-center justify-between pt-2 text-[11px]">
              <span class="text-text-muted">
                全コミット数は {timelineCommits.length} 件です。
              </span>
              <button
                type="button"
                class="cursor-pointer text-accent-cyan hover:underline"
                onClick={() => {
                  context.closeTerminal();
                  context.navigateTo(HISTORY_PATH);
                }}
              >
                /history ページを開く →
              </button>
            </div>
          </div>
        ),
      });
    },
  },
  {
    name: 'skills',
    summary: 'スキルの一覧・SKILL.md の表示・検索',
    description:
      '技術のスキルを、名前といつ使うかの説明で一覧表示する。show で SKILL.md の形式を表示し、grep で検索する。',
    usage: SKILLS_USAGE,
    subCommands: ['show', 'grep'],
    subCommandArgs: { show: skills.map((skill) => skill.name) },
    handler: (args: string[], context: CommandContext) => {
      const [subCommand, ...rest] = args;
      if (subCommand === undefined) {
        context.addLine({
          type: 'output',
          node: (
            <div class="space-y-2 py-1 text-xs">
              <div class="text-sm font-bold text-accent-cyan">Skills:</div>
              {renderSkillRows(skills)}
              {profile.credentials.length > 0 && (
                <div>
                  <span class="font-bold text-accent-green">資格: </span>
                  <span class="text-text-primary">
                    {profile.credentials.join(', ')}
                  </span>
                </div>
              )}
              <div class="pt-1 text-[11px] text-text-muted">{SKILLS_HINT}</div>
            </div>
          ),
        });
        return;
      }

      const normalizedSubCommand = subCommand.toLowerCase();
      if (normalizedSubCommand === 'show') {
        if (rest.length !== 1) {
          context.addLine({
            type: 'error',
            text:
              rest.length === 0
                ? "使用方法: skills show <name> (例: 'skills show rust-systems')"
                : 'skills show: 名前は 1 つだけ指定できます。',
          });
          return;
        }
        const found = findSkill(rest[0], skills);
        if (!found) {
          context.addLine({
            type: 'error',
            text: `skills: スキル '${rest[0]}' が見つかりませんでした。'skills' で一覧を確認してください。`,
          });
          return;
        }
        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 border-l-2 border-accent-cyan/40 py-1 pl-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-text-primary">
              {formatSkillDocument(found, projects)}
            </div>
          ),
        });
        return;
      }

      if (normalizedSubCommand === 'grep') {
        if (rest.length !== 1 || rest[0].trim() === '') {
          context.addLine({
            type: 'error',
            text:
              rest.length <= 1
                ? "使用方法: skills grep <語> (例: 'skills grep wasm')"
                : 'skills grep: 語は 1 つだけ指定できます。空白を含む語は引用符で囲んでください。',
          });
          return;
        }
        const matched = searchSkills(rest[0], skills);
        if (matched.length === 0) {
          context.addLine({
            type: 'output',
            text: `skills grep: '${rest[0]}' に一致するスキルはありません。`,
          });
          return;
        }
        context.addLine({
          type: 'output',
          node: (
            <div class="py-1 text-xs">{renderSkillRows(matched, true)}</div>
          ),
        });
        return;
      }

      context.addLine({
        type: 'error',
        text: `skills: 不明なサブコマンド '${subCommand}'。使用方法: ${SKILLS_USAGE}`,
      });
    },
  },
];
