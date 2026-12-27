/**
 * 制作物 (`projects.ts`)、記事 (`src/content/projects/*.mdx`)、経歴 (`history.ts`)、
 * スキル (`skills.ts`)、Playground の一覧 (`playgrounds.ts`)、ターミナルの仮想ファイル (`virtualFs.ts`) の間のデータの整合性のテスト。
 *
 * 型やビルドでは検出できず、片側だけを直すと画面で黙って崩れる約束を検査する。
 * 各テストは違反をすべて集めて一覧で比較し、失敗時にどの項目が崩れたかを示す。
 * 記事の frontmatter の型はビルド (`src/content.config.ts` の zod スキーマ) が検査するため、ここでは扱わない。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  readVirtualFile,
  VIRTUAL_FILES,
} from '../components/islands/terminal/virtualFs';
import { VAULT_SDK_VERSION } from '../components/islands/vault/vaultSdk';
import { isWasmPath } from '../lib/isolation/wasmPaths';
import {
  branchLanes,
  timelineCommits,
  type TimelineCommitItem,
} from './history';
import {
  PLAYGROUND_INDEX_PATH,
  playgroundPath,
  playgrounds,
} from './playgrounds';
import { profile } from './profile';
import { extractProjectSlug, projectPath, projects } from './projects';
import { skills } from './skills';

/** 記事の置き場所。`src/content.config.ts` の glob ローダーの `base` と同じである。 */
const ARTICLE_DIR = fileURLToPath(
  new URL('../content/projects/', import.meta.url),
);

/** Playground のページの置き場所。ファイル名がページのスラッグになる。 */
const PLAYGROUND_PAGE_DIR = fileURLToPath(
  new URL('../pages/playground/', import.meta.url),
);

/** Playground の目次ページのファイル。一覧の項目ではない。 */
const PLAYGROUND_INDEX_PAGE = 'index.astro';

/** 記事として読み込まれる拡張子。glob ローダーの pattern (`.md` と `.mdx`) に合わせる。 */
const ARTICLE_EXTENSIONS = new Set(['.md', '.mdx']);

/** 記事のファイルの情報。 */
interface ArticleFile {
  /** 記事の id。`ARTICLE_DIR` からの相対パスから拡張子を除いたもので、記事の URL のスラッグになる。 */
  id: string;
  /** frontmatter の最上位のスカラー値 (引用符を外した文字列)。 */
  frontmatter: Map<string, string>;
}

/**
 * frontmatter の最上位の `key: value` を読み出す。
 * 配列や入れ子、複数行の値は読まない。値を囲む引用符と行末のコメント (`# ...`) を外し、
 * 単一引用符の中の `''` を `'` に戻す。二重引用符の中のエスケープは戻さない。
 * YAML の完全な解釈は、ビルドの zod スキーマに任せる。
 *
 * @param source 記事のファイルの本文。
 * @returns キーと値の対応。frontmatter が無い場合は空である。
 */
function readFrontmatterScalars(source: string): Map<string, string> {
  const scalars = new Map<string, string>();
  const block = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (!block) {
    return scalars;
  }
  for (const line of block[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):[ \t]*(\S.*)$/.exec(line);
    if (!pair) {
      continue;
    }
    const raw = pair[2];
    const singleQuoted = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(raw);
    const doubleQuoted = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(raw);
    const value = singleQuoted
      ? singleQuoted[1].replaceAll("''", "'")
      : doubleQuoted
        ? doubleQuoted[1]
        : raw.replace(/\s+#.*$/, '').trim();
    scalars.set(pair[1], value);
  }
  return scalars;
}

/**
 * 記事のディレクトリを再帰的に走査し、記事のファイルを列挙する。
 *
 * @returns 記事の一覧。id の昇順である。
 */
function listArticles(): ArticleFile[] {
  return readdirSync(ARTICLE_DIR, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && ARTICLE_EXTENSIONS.has(extname(entry.name)),
    )
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      const id = relative(ARTICLE_DIR, path)
        .slice(0, -extname(entry.name).length)
        .split(sep)
        .join('/');
      return {
        id,
        frontmatter: readFrontmatterScalars(readFileSync(path, 'utf8')),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 現在の記事の一覧。 */
const articles = listArticles();

/** 制作物の id の一覧。 */
const projectIds = new Set(projects.map((project) => project.id));

/** PR のマージを表すグラフの種別。 */
const MERGE_GRAPH_TYPES: ReadonlySet<TimelineCommitItem['graphType']> = new Set(
  ['intermediate-pr-merge', 'final-pr-merge'],
);

/**
 * 配列のうち、2 回以上現れる値を返す。
 *
 * @param values 調べる値の一覧。
 * @returns 重複している値の一覧。出現順である。
 */
function findDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
    }
    seen.add(value);
  }
  return [...duplicates];
}

/**
 * `YYYY-MM-DD` の形式で、暦に実在する日付かどうかを判定する。
 *
 * @param value 調べる文字列。
 * @returns 実在する日付なら `true`。
 */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

describe('制作物の一覧 (projects.ts)', () => {
  test('id は小文字の kebab-case で、重複しない。', () => {
    // id は記事の URL、パレットの DOM の id (`project-<id>`)、ターミナルの引数に使う。
    const malformed = projects
      .map((project) => project.id)
      .filter((id) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id));
    assert.deepEqual(malformed, []);
    assert.deepEqual(findDuplicates(projects.map((project) => project.id)), []);
  });

  test('画面に出す文字列 (title、subtitle、categoryLabel、summary) が空でない。', () => {
    const empty = projects.flatMap((project) =>
      (['title', 'subtitle', 'categoryLabel', 'summary'] as const)
        .filter((key) => project[key].trim() === '')
        .map((key) => `${project.id}: ${key}`),
    );
    assert.deepEqual(empty, []);
  });

  test('link は自身の記事のパス /projects/<id>/ を指す。', () => {
    // 記事ページは、記事のファイル名と同じ id の制作物を引く。link の slug が id と違うと、
    // カードの遷移先と、記事ページが表示する制作物が食い違う。末尾の `/` が無いと、配信の転送を経る。
    const mismatched = projects
      .filter(
        (project) =>
          project.link !== undefined &&
          project.link !== projectPath(project.id),
      )
      .map((project) => `${project.id}: ${project.link}`);
    assert.deepEqual(mismatched, []);
  });

  test('githubUrl は profile.ts の GitHub のアカウントの配下のリポジトリを指す。', () => {
    const repositoryUrl = new RegExp(
      `^${profile.githubUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[A-Za-z0-9._-]+$`,
    );
    const malformed = projects
      .filter(
        (project) =>
          project.githubUrl !== undefined &&
          !repositoryUrl.test(project.githubUrl),
      )
      .map((project) => `${project.id}: ${project.githubUrl}`);
    assert.deepEqual(malformed, []);
  });

  test('fidelogic-vault の監査の対象の版 (Verified Target) は、配布している SDK の版と一致する。', () => {
    // ターミナルは SDK の版を表示し、監査の値は指標と同じ定数を使う。版を上げるときに、値の見直しを漏らさないようにする。
    const target = projects
      .find((project) => project.id === 'fidelogic-vault')
      ?.metrics?.find((metric) => metric.label === 'Verified Target');
    assert.equal(target?.value, `v${VAULT_SDK_VERSION}`);
  });

  test('非公開の制作物は githubUrl を持たない。', () => {
    // カードは isPublic を見ずに GitHub へのリンクを出すため、非公開のリポジトリでは閲覧者に 404 を見せる。
    const exposed = projects
      .filter((project) => !project.isPublic && project.githubUrl !== undefined)
      .map((project) => project.id);
    assert.deepEqual(exposed, []);
  });
});

describe('プロフィール (profile.ts)', () => {
  test('資格の英語表記は、日本語の一覧と同じ件数である。', () => {
    // 片方にだけ資格を足すと、英語で出力する略歴から黙って抜ける。
    assert.equal(profile.credentialsEn.length, profile.credentials.length);
  });

  test('関心領域は 1 件以上で、英語表記は日本語の一覧と同じ件数である。', () => {
    assert.ok(profile.focusAreas.length > 0, 'focusAreas が空。');
    assert.equal(profile.focusAreasEn.length, profile.focusAreas.length);
  });

  test('about.md の領域は、プロフィールの関心領域を並べる。', () => {
    const about = VIRTUAL_FILES['about.md']?.content;
    assert.ok(typeof about === 'string', 'about.md の本文が文字列ではない。');
    assert.ok(about.includes(`- 領域: ${profile.focusAreas.join('、')}\n`));
  });
});

describe('記事 (MDX) と制作物の一覧', () => {
  test('記事のディレクトリから記事を 1 件以上読み込める。', () => {
    // 走査の誤りで記事が 0 件になると、以降の検査が空のまま成功するため、先に確かめる。
    assert.ok(articles.length > 0, `${ARTICLE_DIR} に記事が見つからない。`);
  });

  test('記事の id に一致する制作物がある。', () => {
    // 記事ページは requireProjectById で共通情報を引くため、一致しないとビルドが失敗する。
    const orphaned = articles
      .map((article) => article.id)
      .filter((id) => !projectIds.has(id));
    assert.deepEqual(orphaned, []);
  });

  test('記事のある制作物は、link で記事を指す。', () => {
    // link が無いと、トップのカードやパレットから記事へ入れない。
    const unlinked = articles
      .map((article) => projects.find((project) => project.id === article.id))
      .filter((project) => project !== undefined)
      .filter((project) => extractProjectSlug(project.link) !== project.id)
      .map((project) => `${project.id}: ${project.link ?? '(link 無し)'}`);
    assert.deepEqual(unlinked, []);
  });

  test('frontmatter の cliCommand が projects <id> の場合、その id の制作物がある。', () => {
    // 記事の見出しのボタンが、このコマンドをターミナルで実行する。id が無いとエラーを表示する。
    const unresolved = articles.flatMap((article) => {
      const command = article.frontmatter.get('cliCommand');
      const target = command
        ? /^projects\s+(?!--)(\S+)/.exec(command)?.[1]
        : undefined;
      return target !== undefined && !projectIds.has(target)
        ? [`${article.id}: ${command}`]
        : [];
    });
    assert.deepEqual(unresolved, []);
  });
});

describe('経歴 (history.ts)', () => {
  test('経歴とレーンの定義が 1 件以上ある。', () => {
    // 空の配列では、以降の検査がループを回らずに成功するため、先に確かめる。
    assert.ok(timelineCommits.length > 0, 'timelineCommits が空。');
    assert.ok(branchLanes.length > 0, 'branchLanes が空。');
  });

  test('hash は 8 桁の小文字の 16 進数で、重複しない。', () => {
    // hash はパレットの DOM の id (`commit-<hash>`) と aria-activedescendant に使う。
    const malformed = timelineCommits
      .map((commit) => commit.hash)
      .filter((hash) => !/^[0-9a-f]{8}$/.test(hash));
    assert.deepEqual(malformed, []);
    assert.deepEqual(
      findDuplicates(timelineCommits.map((commit) => commit.hash)),
      [],
    );
  });

  test('timestamp は実在する YYYY-MM-DD の日付で、古い順に並ぶ。', () => {
    const invalid = timelineCommits
      .filter((commit) => !isCalendarDate(commit.timestamp))
      .map((commit) => `${commit.hash}: ${commit.timestamp}`);
    assert.deepEqual(invalid, []);

    const reversed = timelineCommits
      .slice(1)
      .filter(
        (commit, index) => commit.timestamp < timelineCommits[index].timestamp,
      )
      .map((commit) => `${commit.hash}: ${commit.timestamp}`);
    assert.deepEqual(reversed, []);
  });

  test('branchLanes のレーン番号と id は重複しない。', () => {
    assert.deepEqual(
      findDuplicates(branchLanes.map((lane) => String(lane.lane))),
      [],
    );
    assert.deepEqual(findDuplicates(branchLanes.map((lane) => lane.id)), []);
  });

  test('commitLane と activeLanes は branchLanes に定義されたレーンで、activeLanes は commitLane を含む。', () => {
    // 描画は branchLanes に無いレーンを既定の色で描き、列の幅を超えると SVG からはみ出す。
    const definedLanes = new Set(branchLanes.map((lane) => lane.lane));
    const violations = timelineCommits.flatMap((commit) => {
      const found: string[] = [];
      for (const lane of [commit.commitLane, ...commit.activeLanes]) {
        if (!definedLanes.has(lane)) {
          found.push(`${commit.hash}: 未定義のレーン ${lane}`);
        }
      }
      if (!commit.activeLanes.includes(commit.commitLane)) {
        found.push(`${commit.hash}: activeLanes に commitLane が無い`);
      }
      if (findDuplicates(commit.activeLanes.map(String)).length > 0) {
        found.push(`${commit.hash}: activeLanes が重複する`);
      }
      return found;
    });
    assert.deepEqual(violations, []);
  });

  test('branchAccent は commitLane のレーンの accent と一致する。', () => {
    // レーンの線の色は branchLanes、ノードとバッジの色は branchAccent で決まるため、食い違うと色がずれる。
    const mismatched = timelineCommits.flatMap((commit) => {
      const lane = branchLanes.find(
        (entry) => entry.lane === commit.commitLane,
      );
      return lane && lane.accent !== commit.branchAccent
        ? [
            `${commit.hash}: ${commit.branchAccent} (レーン ${lane.lane} は ${lane.accent})`,
          ]
        : [];
    });
    assert.deepEqual(mismatched, []);
  });

  test('graphType と分岐・合流の項目が対応する。', () => {
    const violations = timelineCommits.flatMap((commit, index) => {
      const found: string[] = [];
      const isMerge = MERGE_GRAPH_TYPES.has(commit.graphType);
      if ((commit.graphType === 'root') !== (index === 0)) {
        found.push(`${commit.hash}: root は先頭の 1 件だけに置く`);
      }
      if (commit.graphType === 'root' && commit.commitLane !== 0) {
        // 描画は root の始点の線をレーン 0 にしか引かない。
        found.push(`${commit.hash}: root はレーン 0 に置く`);
      }
      if (commit.branch.trim() === '') {
        found.push(`${commit.hash}: branch が空`);
      }
      if (
        (commit.forkFromLane !== undefined) !==
        (commit.graphType === 'fork')
      ) {
        found.push(`${commit.hash}: forkFromLane は fork だけが持つ`);
      }
      if ((commit.mergeFromLane !== undefined) !== isMerge) {
        found.push(`${commit.hash}: mergeFromLane は PR のマージだけが持つ`);
      }
      if ((commit.isPrMerge === true) !== isMerge) {
        found.push(`${commit.hash}: isPrMerge は PR のマージだけに立てる`);
      }
      if (isMerge && commit.mergeFromLane === commit.commitLane) {
        found.push(`${commit.hash}: 自身のレーンから合流している`);
      }
      return found;
    });
    assert.deepEqual(violations, []);
  });

  test('レーンは fork で開き、final-pr-merge の次の行で閉じる。', () => {
    // activeLanes は行ごとに手書きのため、前の行からの連続性を検査する。
    // 開いたままのレーンを落とすと線が途切れ、開いていないレーンを足すと線が宙から始まる。
    const violations: string[] = [];
    let openLanes = new Set<number>();
    for (const commit of timelineCommits) {
      const expected = new Set(openLanes);
      if (commit.graphType === 'root' || commit.graphType === 'fork') {
        if (openLanes.has(commit.commitLane)) {
          violations.push(
            `${commit.hash}: 開いているレーン ${commit.commitLane} を開き直している`,
          );
        }
        expected.add(commit.commitLane);
      }
      if (
        commit.graphType === 'fork' &&
        !openLanes.has(commit.forkFromLane ?? -1)
      ) {
        violations.push(
          `${commit.hash}: 開いていないレーン ${commit.forkFromLane} から分岐している`,
        );
      }
      if (
        MERGE_GRAPH_TYPES.has(commit.graphType) &&
        !openLanes.has(commit.mergeFromLane ?? -1)
      ) {
        violations.push(
          `${commit.hash}: 開いていないレーン ${commit.mergeFromLane} から合流している`,
        );
      }
      const actual = [...commit.activeLanes].sort((a, b) => a - b);
      const wanted = [...expected].sort((a, b) => a - b);
      if (actual.join(',') !== wanted.join(',')) {
        violations.push(
          `${commit.hash}: activeLanes が [${actual.join(', ')}] で、[${wanted.join(', ')}] であるべき`,
        );
      }
      openLanes = new Set(commit.activeLanes);
      if (
        commit.graphType === 'final-pr-merge' &&
        commit.mergeFromLane !== undefined
      ) {
        openLanes.delete(commit.mergeFromLane);
      }
    }
    assert.deepEqual(violations, []);
  });

  test('branch-commit の branch は、そのレーンを開いた fork の branch と同じ。', () => {
    const laneBranches = new Map<number, string>();
    const violations: string[] = [];
    for (const commit of timelineCommits) {
      if (commit.graphType === 'root' || commit.graphType === 'fork') {
        laneBranches.set(commit.commitLane, commit.branch);
      } else if (
        commit.graphType === 'branch-commit' &&
        laneBranches.get(commit.commitLane) !== commit.branch
      ) {
        violations.push(
          `${commit.hash}: ${commit.branch} (レーン ${commit.commitLane} は ${laneBranches.get(commit.commitLane) ?? '未分岐'})`,
        );
      }
      if (
        commit.graphType === 'final-pr-merge' &&
        commit.mergeFromLane !== undefined
      ) {
        // 閉じたレーンへのコミットを、閉じる前のブランチ名で通さない。
        laneBranches.delete(commit.mergeFromLane);
      }
    }
    assert.deepEqual(violations, []);
  });

  test('PR のマージは、番号が 1 から連番で、合流元のブランチ名とコミットメッセージが一致する。', () => {
    const laneBranches = new Map<number, string>();
    const violations: string[] = [];
    let expectedNumber = 1;
    for (const commit of timelineCommits) {
      if (commit.graphType === 'root' || commit.graphType === 'fork') {
        laneBranches.set(commit.commitLane, commit.branch);
        continue;
      }
      if (!MERGE_GRAPH_TYPES.has(commit.graphType)) {
        continue;
      }
      const label = `${commit.hash} (PR #${commit.prNumber})`;
      if (commit.prNumber !== expectedNumber) {
        violations.push(`${label}: 番号は #${expectedNumber} であるべき`);
      }
      expectedNumber = (commit.prNumber ?? expectedNumber) + 1;
      const sourceBranch = laneBranches.get(commit.mergeFromLane ?? -1);
      if (commit.sourceBranch !== sourceBranch) {
        violations.push(
          `${label}: sourceBranch ${commit.sourceBranch} は、合流元のレーンの ${sourceBranch} であるべき`,
        );
      }
      if (commit.targetBranch !== commit.branch) {
        violations.push(
          `${label}: targetBranch ${commit.targetBranch} は、自身の branch ${commit.branch} であるべき`,
        );
      }
      const message = `Merge pull request #${commit.prNumber} from ${commit.sourceBranch} into ${commit.targetBranch}`;
      if (commit.commitMessage !== message) {
        violations.push(`${label}: commitMessage は '${message}' であるべき`);
      }
      if (!commit.prTitle?.trim()) {
        violations.push(`${label}: prTitle が空`);
      }
    }
    assert.deepEqual(violations, []);
  });
});

describe('スキル (skills.ts)', () => {
  test('スキルが 1 件以上あり、名前が重複しない。', () => {
    assert.ok(skills.length > 0, 'skills が空。');
    assert.deepEqual(findDuplicates(skills.map((skill) => skill.name)), []);
  });

  test('名前は小文字の英数字とハイフンで、説明は「〜するとき」の形の YAML の値として読める文である。', () => {
    // skills show は空白で区切った引数を名前として引くため、名前は 1 語に限る。
    const violations = skills.flatMap((skill) => {
      const found: string[] = [];
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name)) {
        found.push(`${skill.name}: 名前の形式`);
      }
      if (!skill.description.endsWith('とき')) {
        found.push(`${skill.name}: description が「〜するとき」の形でない`);
      }
      // SKILL.md の frontmatter に引用符無しで書くため、YAML の値として読めない形を禁じる。
      if (/: |\s#|^[-?:,[\]{}#&*!|>'"%@`]/.test(skill.description)) {
        found.push(`${skill.name}: description が YAML の値として読めない`);
      }
      return found;
    });
    assert.deepEqual(violations, []);
  });

  test('関連する制作物が 1 件以上あり、どれも projects.ts にあり、重複しない。', () => {
    const violations = skills.flatMap((skill) => [
      ...(skill.projectIds.length === 0 ? [`${skill.name}: 制作物が無い`] : []),
      ...skill.projectIds
        .filter((id) => !projectIds.has(id))
        .map((id) => `${skill.name}: ${id} が projects.ts に無い`),
      ...findDuplicates(skill.projectIds).map(
        (id) => `${skill.name}: ${id} が重複`,
      ),
    ]);
    assert.deepEqual(violations, []);
  });
});

describe('Playground の一覧 (playgrounds.ts)', () => {
  test('Playground が 1 件以上あり、id は小文字の kebab-case で、重複しない。', () => {
    assert.ok(playgrounds.length > 0);
    const malformed = playgrounds
      .map((playground) => playground.id)
      .filter((id) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id));
    assert.deepEqual(malformed, []);
    assert.deepEqual(
      findDuplicates(playgrounds.map((playground) => playground.id)),
      [],
    );
  });

  test('画面に出す文字列と、tags, searchKeywords の各要素が空でない。', () => {
    const empty = playgrounds.flatMap((playground) => [
      ...(
        [
          'title',
          'summary',
          'releaseLabel',
          'paletteLabel',
          'paletteSummary',
        ] as const
      )
        .filter((key) => playground[key].trim() === '')
        .map((key) => `${playground.id}: ${key}`),
      ...(['tags', 'searchKeywords'] as const).flatMap((key) =>
        playground[key]
          .filter((value) => value.trim() === '')
          .map(() => `${playground.id}: ${key}`),
      ),
    ]);
    assert.deepEqual(empty, []);
  });

  test('一覧の項目と、src/pages/playground/ のページ (目次を除く) が一対一に対応する。', () => {
    // 項目だけを足すと目次のリンクが 404 になり、ページだけを足すと目次に載らない。
    // Astro がページにしない名前 (`_` や `.` で始まるもの) は除く。`.astro` のファイル以外
    // (下位のディレクトリ、`.md` のページなど) は名前のまま残し、一覧と食い違わせて知らせる。
    const pageIds = readdirSync(PLAYGROUND_PAGE_DIR, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.name !== PLAYGROUND_INDEX_PAGE && !/^[._]/.test(entry.name),
      )
      .map((entry) =>
        entry.isFile() && extname(entry.name) === '.astro'
          ? entry.name.slice(0, -'.astro'.length)
          : entry.name,
      )
      .sort();
    const listedIds = playgrounds.map((playground) => playground.id).sort();
    assert.deepEqual(listedIds, pageIds);
  });

  test('段階の表示 (releaseLabel) は、SDK の版が beta のときに限り beta で始まる。', () => {
    // fidelogic-vault のページは、段階の表示を一覧から引く。SDK を正式版に上げたときに、表示が古いまま残らないようにする。
    const playground = playgrounds.find(
      (item) => item.id === 'fidelogic-vault',
    );
    assert.ok(playground);
    assert.equal(
      /^beta\b/.test(playground.releaseLabel),
      /-beta\./.test(VAULT_SDK_VERSION),
    );
  });

  test('目次と各ページのパスは、Worker が Wasm 用のヘッダーを付けるパスである。', () => {
    // 目次にも同じヘッダーが付くため、目次から各ページへの遷移は、文書を読み込み直さない。
    assert.equal(PLAYGROUND_INDEX_PATH, '/playground/');
    const paths = [
      PLAYGROUND_INDEX_PATH,
      ...playgrounds.map((playground) => playgroundPath(playground.id)),
    ];
    assert.deepEqual(
      paths.filter((path) => !isWasmPath(path)),
      [],
    );
  });

  test('題 (title) に「Playground」を含む。', () => {
    // トップのカードのリンクは「Playground」と表示し、名前を題から作る。名前は見える文言を含む必要がある。
    assert.deepEqual(
      playgrounds
        .filter((playground) => !playground.title.includes('Playground'))
        .map((playground) => playground.id),
      [],
    );
  });

  test('題材の制作物 (projectId) が、Playground の間で重ならない。', () => {
    // 制作物のカードは、対応する Playground を 1 件だけ出す。
    assert.deepEqual(
      findDuplicates(playgrounds.map((playground) => playground.projectId)),
      [],
    );
  });

  test('記事の demoUrl と、制作物の Playground のページが、両方向で一致する。', () => {
    // 記事の冒頭と末尾のリンクは記事の demoUrl を、制作物のカードは一覧を見る。食い違うと行き先がずれる。
    const violations: string[] = [];
    for (const article of articles) {
      const playground = playgrounds.find(
        (item) => item.projectId === article.id,
      );
      const demoUrl = article.frontmatter.get('demoUrl');
      const expected = playground && playgroundPath(playground.id);
      // Playground の無い制作物の記事は、サイトの外のデモは指せるが、ほかの Playground は指せない。
      const isForeignPlayground =
        !playground && demoUrl?.startsWith(PLAYGROUND_INDEX_PATH);
      if ((playground && demoUrl !== expected) || isForeignPlayground) {
        violations.push(`${article.id}: ${demoUrl ?? '(demoUrl 無し)'}`);
      }
    }
    for (const playground of playgrounds) {
      if (!articles.some((item) => item.id === playground.projectId)) {
        violations.push(`${playground.id}: 記事が無い`);
      }
    }
    assert.deepEqual(violations, []);
  });

  test('題材の制作物 (projectId) が projects.ts にあり、公開済みの記事へのリンクを持つ。', () => {
    // 目次のカードは、制作物の link を「記事を読む」の遷移先に使う。記事が未公開だと、準備中のページへ飛ぶ。
    const articleIds = new Set(articles.map((article) => article.id));
    const missing = playgrounds
      .filter((playground) => {
        const project = projects.find(
          (item) => item.id === playground.projectId,
        );
        const slug = extractProjectSlug(project?.link);
        return slug === null || !articleIds.has(slug);
      })
      .map((playground) => `${playground.id}: ${playground.projectId}`);
    assert.deepEqual(missing, []);
  });
});

describe('ターミナルの仮想ファイル (virtualFs.ts)', () => {
  test('仮想ファイルが 1 件以上ある。', () => {
    assert.ok(Object.keys(VIRTUAL_FILES).length > 0, 'VIRTUAL_FILES が空。');
  });

  test('キーと name が一致し、ファイル名は空白と / を含まない。', () => {
    // ls はキーを並べ、cat は空白で区切った引数をキーとして引くため、空白や / を含む名前は開けない。
    const violations = Object.entries(VIRTUAL_FILES).flatMap(([key, file]) => {
      const found: string[] = [];
      if (file.name !== key) {
        found.push(`${key}: name が ${file.name}`);
      }
      if (/[\s/]/.test(key)) {
        found.push(`${key}: 空白か / を含む`);
      }
      return found;
    });
    assert.deepEqual(violations, []);
  });

  test('description と content が空でない。', () => {
    const empty = Object.entries(VIRTUAL_FILES).flatMap(([key, file]) =>
      Object.entries({
        description: file.description,
        content: readVirtualFile(file, []),
      })
        .filter(([, value]) => value.trim() === '')
        .map(([field]) => `${key}: ${field}`),
    );
    assert.deepEqual(empty, []);
  });
});
