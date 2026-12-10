/**
 * ターミナルの `skills` の検索と、`SKILL.md` の形式・`skills.txt` の本文の生成を、DOM に依存しない純粋な関数で表す。
 */
import type { SkillItem } from '../../../data/skills';
import type { ProjectItem } from '../../../data/projects';

/** `skills` の使い方。エラーの案内に使う。 */
export const SKILLS_USAGE = 'skills [show <name> | grep <語>]';

/** `skills` のサブコマンドの案内。一覧の末尾と `skills.txt` に添える。 */
export const SKILLS_HINT =
  "'skills show <name>' で SKILL.md の形式を、'skills grep <語>' で検索の結果を表示できます。";

/** 文書の生成に使う、制作物の一部。 */
export type SkillProject = Pick<ProjectItem, 'id' | 'subtitle'>;

/**
 * 名前からスキルを引く。大文字と小文字は区別しない。
 *
 * @param name スキルの名前。
 * @param skillList スキルの一覧。
 * @returns 見つかったスキル。無ければ `undefined`。
 */
export function findSkill(
  name: string,
  skillList: readonly SkillItem[],
): SkillItem | undefined {
  const normalized = name.toLowerCase();
  return skillList.find((skill) => skill.name.toLowerCase() === normalized);
}

/**
 * 名前、説明、関連する制作物の id のどれかに語を含むスキルを、一覧の順で返す。大文字と小文字は区別しない。
 *
 * @param query 検索する語。前後の空白は除く。
 * @param skillList スキルの一覧。
 * @returns 一致したスキル。語が空なら空の配列。
 */
export function searchSkills(
  query: string,
  skillList: readonly SkillItem[],
): readonly SkillItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }
  return skillList.filter((skill) =>
    [skill.name, skill.description, ...skill.projectIds].some((field) =>
      field.toLowerCase().includes(normalized),
    ),
  );
}

/**
 * スキルを `SKILL.md` の形式 (frontmatter に名前と説明、本文に関連する制作物) の文字列にする。
 *
 * @param skill 対象のスキル。
 * @param projectList 制作物の一覧。関連する制作物の副題を引くのに使う。
 * @returns `SKILL.md` の本文。
 */
export function formatSkillDocument(
  skill: SkillItem,
  projectList: readonly SkillProject[],
): string {
  const projectLines = skill.projectIds.map((id) => {
    const project = projectList.find((item) => item.id === id);
    return project ? `- ${id}: ${project.subtitle}` : `- ${id}`;
  });
  return [
    '---',
    `name: ${skill.name}`,
    `description: ${skill.description}`,
    '---',
    '',
    `# ${skill.name}`,
    '',
    skill.description,
    '',
    '## 関連する制作物',
    '',
    ...projectLines,
    '',
    "制作物の詳細は 'projects <id>' で表示できます。",
    '',
  ].join('\n');
}

/**
 * 仮想ファイル `skills.txt` の本文を作る。スキルの名前と説明の一覧に、資格と操作のヒントを添える。
 *
 * @param skillList スキルの一覧。
 * @param credentials 資格の一覧 (`profile.credentials`)。
 * @returns `skills.txt` の本文。
 */
export function formatSkillsSummary(
  skillList: readonly SkillItem[],
  credentials: readonly string[],
): string {
  const skillLines = skillList.flatMap((skill) => [
    skill.name,
    `  ${skill.description}`,
  ]);
  const credentialLines =
    credentials.length > 0 ? [`資格: ${credentials.join(', ')}`, ''] : [];
  return [
    '# Skills',
    '',
    ...skillLines,
    '',
    ...credentialLines,
    SKILLS_HINT,
    '',
  ].join('\n');
}
