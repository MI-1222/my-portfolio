/**
 * ターミナルの `neofetch` の表示の組み立て (`neofetch.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNeofetchInfoLines,
  formatNeofetchOutput,
  NEOFETCH_COLUMN_GAP,
  NEOFETCH_LOGO,
  type NeofetchProfile,
} from './neofetch';

/** テスト用のプロフィール。 */
const SAMPLE_PROFILE: NeofetchProfile = {
  handle: 'MI-1222',
  astroVersion: 'Astro 7.x',
  coreLanguages: ['Rust', 'Go', 'TypeScript'],
};

describe('NEOFETCH_LOGO', () => {
  it('MI の字形の 5 行を、バックスラッシュを残して持つ。', () => {
    assert.deepEqual(NEOFETCH_LOGO, [
      ' __  __ ___',
      '|  \\/  |_ _|',
      '| |\\/| || |',
      '| |  | || |',
      '|_|  |_|___|',
    ]);
  });

  it('行末に空白を持たない。', () => {
    for (const line of NEOFETCH_LOGO) {
      assert.equal(line, line.trimEnd(), `行末の空白: ${JSON.stringify(line)}`);
    }
  });
});

describe('buildNeofetchInfoLines', () => {
  it('見出し、下線、根拠のある 6 行を、この順で返す。', () => {
    assert.deepEqual(buildNeofetchInfoLines(SAMPLE_PROFILE), [
      'MI-1222',
      '-------',
      'OS: Static site on Cloudflare Workers',
      'Kernel: Astro 7.x + Preact 11',
      'Uptime: 2004-12-22 ~ Present',
      'Shell: mi-sh',
      'Languages: Rust, Go, TypeScript',
      'Terminal: Interactive Web CLI [>_]',
    ]);
  });

  it('下線の長さはハンドル名の長さに従う。', () => {
    const cases = [
      { name: '1 文字', handle: 'a', underline: '-' },
      { name: '10 文字', handle: 'abcdefghij', underline: '----------' },
    ];
    for (const { name, handle, underline } of cases) {
      const lines = buildNeofetchInfoLines({ ...SAMPLE_PROFILE, handle });
      assert.equal(lines[0], handle, name);
      assert.equal(lines[1], underline, name);
    }
  });

  it('言語の名前は、データの順に `, ` でつなぐ。1 つだけなら区切りを入れない。', () => {
    const cases = [
      { languages: ['Go'], expected: 'Languages: Go' },
      {
        languages: ['TypeScript', 'Rust'],
        expected: 'Languages: TypeScript, Rust',
      },
    ];
    for (const { languages, expected } of cases) {
      const lines = buildNeofetchInfoLines({
        ...SAMPLE_PROFILE,
        coreLanguages: languages,
      });
      assert.ok(
        lines.includes(expected),
        `${expected} が無い: ${lines.join(' / ')}`,
      );
    }
  });
});

describe('formatNeofetchOutput', () => {
  it('情報の列を、ロゴの最も長い行の幅と間の空白の後から始める。', () => {
    const output = formatNeofetchOutput(['ab', 'abcd'], ['x', 'y']);
    assert.equal(NEOFETCH_COLUMN_GAP, 3);
    assert.equal(output, 'ab     x\nabcd   y');
  });

  it('情報の行が多い場合は、ロゴの無い行も同じ列にそろえる。', () => {
    const output = formatNeofetchOutput(['ab'], ['x', 'y', 'z']);
    assert.equal(output, 'ab   x\n     y\n     z');
  });

  it('ロゴの行が多い場合は、情報の無い行の行末の空白を取り除く。', () => {
    const output = formatNeofetchOutput(['ab', 'abcd', 'a'], ['x']);
    assert.equal(output, 'ab     x\nabcd\na');
  });

  it('情報の行が空の場合は、ロゴだけを返す。', () => {
    assert.equal(formatNeofetchOutput(['ab', 'c'], []), 'ab\nc');
  });

  it('ロゴが空の場合は、字下げをせず情報の行だけを返す。', () => {
    assert.equal(formatNeofetchOutput([], ['x', 'y']), 'x\ny');
  });

  it('両方が空の場合は、空の文字列を返す。', () => {
    assert.equal(formatNeofetchOutput([], []), '');
  });

  it('情報の行の中の空白は残し、行末の空白だけを取り除く。', () => {
    const output = formatNeofetchOutput(['a'], ['x  y  ']);
    assert.equal(output, 'a   x  y');
  });

  it('実際のロゴと情報では、情報の行がすべて同じ列から始まる。', () => {
    const infoLines = buildNeofetchInfoLines(SAMPLE_PROFILE);
    const lines = formatNeofetchOutput(NEOFETCH_LOGO, infoLines).split('\n');
    const column =
      Math.max(...NEOFETCH_LOGO.map((line) => line.length)) +
      NEOFETCH_COLUMN_GAP;
    assert.equal(lines.length, infoLines.length);
    lines.forEach((line, index) => {
      assert.equal(line.slice(column), infoLines[index], `${index} 行目`);
      assert.equal(
        line.slice(0, column).trimEnd(),
        NEOFETCH_LOGO[index] ?? '',
        `${index} 行目`,
      );
    });
  });
});
