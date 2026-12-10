/**
 * ターミナルの `skills` の検索と文書の生成 (`skillDocuments.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SkillItem } from '../../../data/skills';
import {
  findSkill,
  formatSkillDocument,
  formatSkillsSummary,
  searchSkills,
  type SkillProject,
} from './skillDocuments';

/** テスト用のスキルの一覧。 */
const sampleSkills: readonly SkillItem[] = [
  {
    name: 'rust-systems',
    description: 'Rust で CLI を作るとき',
    projectIds: ['sokuto', 'bihada'],
  },
  {
    name: 'webassembly',
    description: 'Wasm をブラウザで動かすとき',
    projectIds: ['fidelogic-vault'],
  },
  {
    name: 'typesetting',
    description: 'LaTeX で文書を組むとき',
    projectIds: ['latex-template', 'sokuto-docs'],
  },
];

/** テスト用の制作物の一覧。 */
const sampleProjects: readonly SkillProject[] = [
  { id: 'sokuto', subtitle: '高速な入力の補助' },
  { id: 'bihada', subtitle: '画像の処理' },
  { id: 'fidelogic-vault', subtitle: '検証された保管庫' },
];

/**
 * スキルの並びを名前の並びにする。
 *
 * @param list スキルの並び。
 * @returns 名前の並び。
 */
function names(list: readonly SkillItem[]): string[] {
  return list.map((skill) => skill.name);
}

describe('findSkill', () => {
  it('名前でスキルを引き、大文字と小文字を区別しない。', () => {
    assert.equal(findSkill('webassembly', sampleSkills), sampleSkills[1]);
    assert.equal(findSkill('Rust-Systems', sampleSkills), sampleSkills[0]);
  });

  it('一部だけの名前や、無い名前では見つからない。', () => {
    for (const name of ['rust', 'nosuch', '', 'constructor']) {
      assert.equal(findSkill(name, sampleSkills), undefined, name);
    }
  });
});

describe('searchSkills', () => {
  it('名前、説明、関連する制作物の id のどれかが語を含むスキルを返す。', () => {
    assert.deepEqual(names(searchSkills('rust', sampleSkills)), [
      'rust-systems',
    ]);
    assert.deepEqual(names(searchSkills('ブラウザ', sampleSkills)), [
      'webassembly',
    ]);
    assert.deepEqual(names(searchSkills('vault', sampleSkills)), [
      'webassembly',
    ]);
  });

  it('一致したスキルを一覧の順で返す。', () => {
    assert.deepEqual(names(searchSkills('sokuto', sampleSkills)), [
      'rust-systems',
      'typesetting',
    ]);
    assert.deepEqual(names(searchSkills('とき', sampleSkills)), [
      'rust-systems',
      'webassembly',
      'typesetting',
    ]);
  });

  it('大文字と小文字を区別せず、前後の空白を除く。', () => {
    assert.deepEqual(names(searchSkills('  WASM ', sampleSkills)), [
      'webassembly',
    ]);
    assert.deepEqual(names(searchSkills('latex', sampleSkills)), [
      'typesetting',
    ]);
  });

  it('一致しなければ空を返し、空の語では何も返さない。', () => {
    for (const query of ['nosuch', '', '   ']) {
      assert.deepEqual(searchSkills(query, sampleSkills), [], query);
    }
  });
});

describe('formatSkillDocument', () => {
  it('frontmatter に名前と説明を書き、本文に関連する制作物と副題を並べる。', () => {
    assert.equal(
      formatSkillDocument(sampleSkills[0], sampleProjects),
      [
        '---',
        'name: rust-systems',
        'description: Rust で CLI を作るとき',
        '---',
        '',
        '# rust-systems',
        '',
        'Rust で CLI を作るとき',
        '',
        '## 関連する制作物',
        '',
        '- sokuto: 高速な入力の補助',
        '- bihada: 画像の処理',
        '',
        "制作物の詳細は 'projects <id>' で表示できます。",
        '',
      ].join('\n'),
    );
  });

  it('一覧に無い制作物は、id だけを書く。', () => {
    const document = formatSkillDocument(sampleSkills[2], sampleProjects);
    assert.ok(document.includes('\n- latex-template\n'), document);
    assert.ok(document.includes('\n- sokuto-docs\n'), document);
  });
});

describe('formatSkillsSummary', () => {
  it('スキルの名前と説明を順に並べ、資格と操作のヒントを添える。', () => {
    assert.equal(
      formatSkillsSummary(sampleSkills.slice(0, 2), ['資格 A', '資格 B']),
      [
        '# Skills',
        '',
        'rust-systems',
        '  Rust で CLI を作るとき',
        'webassembly',
        '  Wasm をブラウザで動かすとき',
        '',
        '資格: 資格 A, 資格 B',
        '',
        "'skills show <name>' で SKILL.md の形式を、'skills grep <語>' で検索の結果を表示できます。",
        '',
      ].join('\n'),
    );
  });

  it('資格が 1 件でも、資格の行を書く。', () => {
    const summary = formatSkillsSummary(sampleSkills.slice(0, 1), ['資格 A']);
    assert.ok(summary.includes('\n資格: 資格 A\n'), summary);
  });

  it('資格が無ければ、資格の行を省く。', () => {
    const summary = formatSkillsSummary(sampleSkills.slice(0, 1), []);
    assert.ok(!summary.includes('資格:'), summary);
  });
});
