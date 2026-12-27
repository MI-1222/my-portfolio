/**
 * ターミナルのコンテンツ系のコマンド (`contentCommands.tsx`) のテスト。
 * 期待値は `src/data/` の実データから求める。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeCommand } from './registry';
import { projects } from '../../../../data/projects';
import { timelineCommits } from '../../../../data/history';
import { profile } from '../../../../data/profile';
import { skills } from '../../../../data/skills';
import {
  formatSkillDocument,
  formatSkillsSummary,
  searchSkills,
} from '../skillDocuments';
import {
  clickButton,
  createTestContext,
  findElements,
  type TestContextRecord,
} from './terminalTestContext';

/** 入力を実行し、記録を返す。 */
async function run(input: string): Promise<TestContextRecord> {
  const record = createTestContext();
  await executeCommand(input, record.context);
  return record;
}

describe('whoami', () => {
  it('ハンドルと所属を含むプロフィールを 1 行で出す。', async () => {
    const { lines } = await run('whoami');
    assert.equal(lines.length, 1);
    assert.ok(lines[0].text.includes(profile.handle));
    assert.ok(lines[0].text.includes(profile.affiliation));
  });

  it('言語の札は、プロフィールの主要言語を順に出す。', async () => {
    const { lines } = await run('whoami');
    const tags = findElements(
      lines[0].raw.node,
      (type, props) => type === 'span' && typeof props.children === 'string',
    ).map((props) => props.children);
    assert.deepEqual(
      tags.filter((tag) => profile.coreLanguages.includes(tag as string)),
      profile.coreLanguages,
    );
  });
});

describe('projects', () => {
  it('引数が無ければ、全件の題名と件数を出す。', async () => {
    const { lines } = await run('projects');
    assert.equal(lines.length, 1);
    const text = lines[0].text;
    assert.ok(text.includes(`全${projects.length}件`));
    for (const project of projects) {
      assert.ok(text.includes(project.title), project.id);
    }
  });

  it('--category= で、そのカテゴリの制作物だけを出す。', async () => {
    const category = projects[0].category;
    const { lines } = await run(`projects --category=${category}`);
    const text = lines[0].text;
    assert.ok(text.includes(`Category: ${category}`));
    for (const project of projects) {
      assert.equal(
        text.includes(project.title),
        project.category === category,
        project.id,
      );
    }
  });

  it('--category=all は、大文字小文字を問わず、絞り込まずに全件を出す。', async () => {
    const plain = await run('projects');
    for (const input of [
      'projects --category=all',
      'projects --category=ALL',
    ]) {
      const all = await run(input);
      assert.equal(all.lines[0].text, plain.lines[0].text, input);
    }
  });

  it('id と一緒に指定した不明なカテゴリも、エラーにする。', async () => {
    const { lines } = await run(`projects --category=nosuch ${projects[0].id}`);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.ok(lines[0].text.includes("'nosuch'"));
  });

  it('2 つ目の --category= の不明な値も、エラーにする。', async () => {
    const { lines } = await run(
      `projects --category=${projects[0].category} --category=nosuch`,
    );
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.ok(lines[0].text.includes("'nosuch'"));
  });

  it('= の無い --category は、値の書き方を案内するエラーにする。', async () => {
    const { lines } = await run('projects --category');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /--category=/);
  });

  for (const option of ['--categry=systems', '-x']) {
    it(`不明なオプション ${option} は、エラーにする。`, async () => {
      const { lines } = await run(`projects ${option}`);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].type, 'error');
      assert.ok(lines[0].text.includes(`'${option}'`), lines[0].text);
    });
  }

  it('存在しないカテゴリと空のカテゴリでは、指定できる値を示すエラーを出す。', async () => {
    for (const [input, value] of [
      ['projects --category=nosuch', 'nosuch'],
      ['projects --category=', ''],
    ]) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.ok(lines[0].text.includes(`'${value}'`), input);
      assert.ok(lines[0].text.includes(projects[0].category), input);
      assert.match(lines[0].text, /\ball\b/, input);
    }
  });

  it('--category= の値を引用符で囲んでも、囲まない場合と同じ一覧を出す。', async () => {
    const category = projects[0].category;
    const bare = await run(`projects --category=${category}`);
    const quoted = await run(`projects --category="${category}"`);
    assert.deepEqual(
      quoted.lines.map(({ type, text }) => ({ type, text })),
      bare.lines.map(({ type, text }) => ({ type, text })),
    );
  });

  it('--category= の値は、大文字小文字を区別しない。', async () => {
    const category = projects[0].category;
    const lower = await run(`projects --category=${category}`);
    const upper = await run(`projects --category=${category.toUpperCase()}`);
    for (const project of projects) {
      assert.equal(
        upper.lines[0].text.includes(project.title),
        lower.lines[0].text.includes(project.title),
        project.id,
      );
    }
  });

  it('id を渡すと、その制作物の詳細を出す。', async () => {
    for (const project of projects) {
      const { lines } = await run(`projects ${project.id}`);
      assert.equal(lines.length, 1, project.id);
      assert.ok(lines[0].text.includes(project.title), project.id);
      assert.ok(lines[0].text.includes(project.summary), project.id);
    }
  });

  it('id と題名は、大文字小文字を区別せずに探す。', async () => {
    const project = projects.find(
      (item) => item.title.toLowerCase() !== item.id,
    );
    assert.ok(project, '題名が id と異なる制作物が無い。');
    const byId = await run(`projects ${project.id.toUpperCase()}`);
    const byTitle = await run(`projects "${project.title.toLowerCase()}"`);
    assert.ok(byId.lines[0].text.includes(project.summary));
    assert.ok(byTitle.lines[0].text.includes(project.summary));
  });

  it('無い id では、その id を含むエラーを出す。', async () => {
    const { lines } = await run('projects nosuch');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /'nosuch'/);
  });

  it('詳細の「詳細ページへ移動」で、ターミナルを閉じて記事へ移る。', async () => {
    const project = projects.find((item) => item.link);
    assert.ok(project?.link);
    const record = await run(`projects ${project.id}`);
    clickButton(record, 0, '詳細ページへ移動');
    assert.equal(record.closeCount, 1);
    assert.deepEqual(record.navigations, [{ url: project.link }]);
  });

  it('記事の無い制作物の詳細には、記事へ移るボタンを出さない。', async () => {
    const project = projects.find((item) => !item.link);
    assert.ok(project);
    const record = await run(`projects ${project.id}`);
    const buttons = findElements(
      record.lines[0].raw.node,
      (type) => type === 'button',
    );
    assert.deepEqual(buttons, []);
  });

  it('一覧の題名を押すと、入力の行と、その制作物の詳細を足す。', async () => {
    const project = projects[1];
    const record = await run('projects');
    clickButton(record, 0, project.title);
    assert.deepEqual(
      record.lines.slice(1).map(({ type }) => type),
      ['input', 'output'],
    );
    assert.equal(record.lines[1].text, `projects ${project.id}`);
    assert.ok(record.lines[2].text.includes(project.summary));
  });
});

describe('history', () => {
  /** 出力に含まれるコミットの hash の数を数える。 */
  const countHashes = (text: string): number =>
    timelineCommits.filter((commit) => text.includes(commit.hash)).length;

  it('引数が無ければ、6 件と全件の数を出す。', async () => {
    const { lines } = await run('history');
    assert.equal(countHashes(lines[0].text), 6);
    assert.ok(lines[0].text.includes('Recent 6 commits'));
    assert.ok(
      lines[0].text.includes(`全コミット数は ${timelineCommits.length} 件`),
    );
  });

  it('-n で件数を変える。', async () => {
    const { lines } = await run('history -n 3');
    assert.equal(countHashes(lines[0].text), 3);
  });

  it('直近のコミットを、新しい順に並べる。', async () => {
    const { lines } = await run('history -n 3');
    const expected = timelineCommits.slice(-3).reverse();
    const positions = expected.map((commit) =>
      lines[0].text.indexOf(
        `${commit.hash}[${commit.timestamp}]${commit.commitMessage}`,
      ),
    );

    assert.ok(
      positions.every((position) => position >= 0),
      lines[0].text,
    );
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b),
    );
  });

  for (const [input, value] of [
    ['history -n 0', '0'],
    ['history -n -3', '-3'],
    ['history -n abc', 'abc'],
    ['history -n 5abc', '5abc'],
    ['history -n 1.5', '1.5'],
    ['history -n', ''],
  ]) {
    it(`${input} は、指定した値を示して件数のエラーを出す。`, async () => {
      const { lines } = await run(input);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].type, 'error');
      assert.match(lines[0].text, /-n/);
      assert.ok(lines[0].text.includes(`'${value}'`), lines[0].text);
    });
  }

  for (const [input, argument] of [
    ['history 5', '5'],
    ['history -N 5', '-N'],
    ['history foo', 'foo'],
  ]) {
    it(`${input} は、不明な引数のエラーを出す。`, async () => {
      const { lines } = await run(input);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].type, 'error');
      assert.ok(lines[0].text.includes(`'${argument}'`), lines[0].text);
    });
  }

  it('-n の先頭の 0 は、10 進の数として読む。', async () => {
    const { lines } = await run('history -n 03');
    assert.equal(countHashes(lines[0].text), 3);
  });

  it('-n が全件より多ければ、全件を出す。', async () => {
    const { lines } = await run(`history -n ${timelineCommits.length + 5}`);
    assert.equal(countHashes(lines[0].text), timelineCommits.length);
  });

  it('「/history ページを開く」で、ターミナルを閉じて経歴へ移る。', async () => {
    const record = await run('history');
    clickButton(record, 0, '/history ページを開く');
    assert.equal(record.closeCount, 1);
    assert.deepEqual(record.navigations, [{ url: '/history/' }]);
  });
});

describe('skills', () => {
  /** skills.txt の本文と同じ形式の、一覧の文字列。 */
  const summary = formatSkillsSummary(skills, profile.credentials);

  it('引数が無ければ、すべてのスキルの名前と説明、資格を 1 行で出す。', async () => {
    const { lines } = await run('skills');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'output');
    const text = lines[0].text;
    for (const skill of skills) {
      assert.ok(text.includes(skill.name), skill.name);
      assert.ok(text.includes(skill.description), skill.description);
    }
    for (const credential of profile.credentials) {
      assert.ok(text.includes(credential), credential);
    }
  });

  it('cat skills.txt は、skills と同じデータから作った一覧を出す。', async () => {
    const { lines } = await run('cat skills.txt');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, summary);
    assert.ok(
      summary.startsWith('# Skills\n\nrust-systems\n  Rust で'),
      summary,
    );
  });

  it('根拠の無い技術を、一覧にも SKILL.md にも載せない。', async () => {
    const outputs = [summary, (await run('skills')).lines[0].text];
    for (const skill of skills) {
      outputs.push((await run(`skills show ${skill.name}`)).lines[0].text);
    }
    for (const word of [
      'Terraform',
      'D1',
      'Cloudflare Pages',
      'Clean Architecture',
      'Zero-copy Deserialization',
      'Concurrent Processing',
    ]) {
      for (const output of outputs) {
        assert.ok(!output.includes(word), word);
      }
    }
  });

  it('show <name> で、SKILL.md の形式の文書を出す。名前の大文字と小文字は区別しない。', async () => {
    const skill = skills[0];
    for (const name of [skill.name, skill.name.toUpperCase()]) {
      const { lines } = await run(`skills show ${name}`);
      assert.equal(lines.length, 1, name);
      assert.equal(lines[0].type, 'output', name);
      assert.equal(lines[0].text, formatSkillDocument(skill, projects), name);
    }
  });

  it('show の文書は、実データの名前・説明・制作物の副題を SKILL.md の形で並べる。', async () => {
    const { lines } = await run('skills show go-cloud-run');
    const texSubtitle = projects.find(
      (project) => project.id === 'tex-tikz-server',
    )?.subtitle;
    assert.ok(texSubtitle);
    assert.ok(
      lines[0].text.startsWith(
        '---\nname: go-cloud-run\ndescription: Go で API サーバーを書き、Docker で GCP Cloud Run に載せるとき\n---\n\n# go-cloud-run\n',
      ),
      lines[0].text,
    );
    assert.ok(
      lines[0].text.includes(`\n- tex-tikz-server: ${texSubtitle}\n`),
      lines[0].text,
    );
  });

  it('show の名前が無い、多い、見つからないときはエラーにする。', async () => {
    const cases = [
      { input: 'skills show', pattern: /使用方法: skills show <name>/ },
      {
        input: `skills show ${skills[0].name} ${skills[1].name}`,
        pattern: /1 つだけ/,
      },
      { input: 'skills show nosuch', pattern: /'nosuch' が見つかりません/ },
      { input: 'skills show constructor', pattern: /'constructor'/ },
    ];
    for (const { input, pattern } of cases) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(lines[0].text, pattern, input);
    }
  });

  it('grep <語> で、名前、説明、関連する制作物の id に語を含むスキルだけを出す。', async () => {
    const cases = [
      { query: 'wasm', expected: ['webassembly'] },
      { query: 'Cloud Run', expected: ['go-cloud-run'] },
      { query: 'sokuto', expected: ['rust-systems', 'webassembly'] },
      {
        query: 'my-portfolio',
        expected: ['cloudflare-edge', 'astro-frontend'],
      },
      { query: 'lean', expected: ['formal-verification'] },
    ];
    for (const { query, expected } of cases) {
      assert.deepEqual(
        searchSkills(query, skills).map((skill) => skill.name),
        expected,
        query,
      );
      const { lines } = await run(`skills grep "${query}"`);
      assert.equal(lines.length, 1, query);
      assert.equal(lines[0].type, 'output', query);
      const shown = findElements(
        lines[0].raw.node,
        (_type, props) => 'data-skill' in props,
      ).map((props) => props['data-skill']);
      assert.deepEqual(shown, expected, query);
    }
  });

  it('grep の結果には関連する制作物の id を添え、制作物で一致した理由が分かる。', async () => {
    const { lines } = await run('skills grep sokuto');
    const rustSystems = skills.find((skill) => skill.name === 'rust-systems');
    assert.ok(rustSystems);
    assert.ok(
      lines[0].text.includes(`関連: ${rustSystems.projectIds.join(', ')}`),
      lines[0].text,
    );
    assert.ok(!(await run('skills')).lines[0].text.includes('関連:'));
  });

  it('grep で一致するスキルが無ければ、その旨を出す。', async () => {
    const { lines } = await run('skills grep nosuch');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, 'output');
    assert.match(lines[0].text, /'nosuch' に一致するスキルはありません/);
  });

  it('grep の語が無い、多いときはエラーにする。', async () => {
    const cases = [
      { input: 'skills grep', pattern: /使用方法: skills grep <語>/ },
      { input: 'skills grep rust wasm', pattern: /1 つだけ.*引用符/ },
      { input: 'skills grep ""', pattern: /使用方法: skills grep <語>/ },
      { input: "skills grep '   '", pattern: /使用方法: skills grep <語>/ },
    ];
    for (const { input, pattern } of cases) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(lines[0].text, pattern, input);
    }
  });

  it('サブコマンドの大文字と小文字は区別しない。', async () => {
    const shown = await run(`skills SHOW ${skills[0].name}`);
    assert.equal(shown.lines[0].text, formatSkillDocument(skills[0], projects));
    const searched = await run('skills Grep nosuch');
    assert.match(searched.lines[0].text, /一致するスキルはありません/);
  });

  it('不明なサブコマンドはエラーにし、使い方を示す。', async () => {
    for (const input of ['skills list', 'skills --all', 'skills rust']) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(
        lines[0].text,
        /使用方法: skills \[show <name> \| grep <語>\]/,
        input,
      );
    }
  });
});
