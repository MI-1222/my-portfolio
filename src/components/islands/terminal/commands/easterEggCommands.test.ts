/**
 * ターミナルの隠しコマンドと演出のコマンド (`easterEggCommands.tsx`) のテスト。
 * 待ちを含むコマンドは、`setTimeout` を偽物の時計に差し替えて進める。
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { executeCommand } from './registry';
import { NEOFETCH_LOGO } from './neofetch';
import { sokutoFigures } from '../../../../data/projects';
import { profile } from '../../../../data/profile';
import {
  createTestContext,
  runWithMockTimers,
  type TestContextRecord,
} from './terminalTestContext';

/** 入力を実行し、待ちを偽物の時計で進めて、記録を返す。 */
async function run(input: string): Promise<TestContextRecord> {
  const record = createTestContext();
  await runWithMockTimers(() => executeCommand(input, record.context));
  return record;
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
});

describe('neofetch', () => {
  it('ロゴを含む表示を 1 行で出す。', async () => {
    const { lines } = await run('neofetch');
    assert.equal(lines.length, 1);
    for (const logoLine of NEOFETCH_LOGO) {
      assert.ok(lines[0].text.includes(logoLine), logoLine);
    }
  });

  it('エイリアスの sysinfo でも、同じ表示を出す。', async () => {
    const neofetch = await run('neofetch');
    const sysinfo = await run('sysinfo');
    assert.equal(sysinfo.lines[0].text, neofetch.lines[0].text);
  });
});

describe('lean の演出の表示', () => {
  it('演出であることを示し、検証した記録に読める表現を出さない。', async () => {
    const record = await run('lean');
    const text = record.lines.map((line) => line.text).join('\n');

    assert.match(record.lines[0]?.text ?? '', /^\[DEMO\]/);
    assert.match(record.lines.at(-1)?.text ?? '', /実際の証明ではありません。/);
    assert.doesNotMatch(text, /replay|trace|record|simulation|axiom|verif/i);
  });
});

describe('待ちを含む演出のコマンド', () => {
  const cases = [
    { input: 'sokuto', last: /Known limits/ },
    { input: 'lean', last: /Goals accomplished/ },
    { input: 'matrix', last: /Wake up, Neo/ },
  ];

  for (const { input, last } of cases) {
    it(`${input} は、処理中の印を立ててから下ろし、最後に結果を出す。`, async () => {
      const record = await run(input);
      assert.deepEqual(record.busyChanges, [true, false]);
      assert.ok(record.lines.length > 1);
      assert.match(record.lines.at(-1)?.text ?? '', last);
    });

    it(`${input} は、時計を進めるまで終わらない。`, async () => {
      const record = createTestContext();
      let settled = false;
      const pending = executeCommand(input, record.context).then(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(settled, false);
      assert.equal(record.context.isBusy(), true);
      await runWithMockTimers(() => pending);
      assert.equal(settled, true);
    });
  }

  it('sokuto は、benchmark と --bench でも同じ記録を出す。', async () => {
    const plain = await run('sokuto');
    for (const input of [
      'sokuto benchmark',
      'sokuto --bench',
      'sokuto BENCHMARK',
    ]) {
      const record = await run(input);
      assert.deepEqual(
        record.lines.map(({ text }) => text),
        plain.lines.map(({ text }) => text),
        input,
      );
    }
  });

  for (const [input, argument] of [
    ['sokuto unknown', 'unknown'],
    ['sokuto --help', '--help'],
    ['sokuto benchmark extra', 'extra'],
    ['sokuto --bench benchmark', 'benchmark'],
    ['sokuto ""', ''],
  ]) {
    it(`${input} は、記録を出さずに引数のエラーを出す。`, async () => {
      const record = await run(input);

      assert.equal(record.lines.length, 1);
      assert.equal(record.lines[0].type, 'error');
      assert.ok(record.lines[0].text.includes(`'${argument}'`));
      assert.ok(record.lines[0].text.includes('sokuto [benchmark | --bench]'));
      assert.deepEqual(record.busyChanges, []);
    });
  }

  it('sokuto は、記録の再現であることと、測定の値と限界を出す。', async () => {
    const { lines } = await run('sokuto');
    const output = lines.map(({ text }) => text).join('\n');
    assert.match(lines[0].text, /SIMULATION REPLAY/);
    for (const value of ['12.88 ms', '23.47 ms', '278.4 MiB', '27.2%']) {
      assert.ok(output.includes(value), value);
    }
  });

  it('sokuto の指標は、制作物の一覧と同じ値を、Tier 1、Tier 2 の順に出す。', async () => {
    const { lines } = await run('sokuto');
    const output = lines.map(({ text }) => text).join('\n');
    const { int8ModelMib, choiceP50Ms, choiceAccuracy, adaptiveEce } =
      sokutoFigures;
    assert.ok(
      output.includes(
        `Tier 1 (130M) ${int8ModelMib.tier1} MiB | Tier 2 (310M) ${int8ModelMib.tier2} MiB`,
      ),
    );
    assert.match(
      output,
      new RegExp(
        `${choiceP50Ms.tier1} ms \\(77\\.6 dec/s\\)\\s*${choiceP50Ms.tier2} ms \\(42\\.6 dec/s\\)`,
      ),
    );
    assert.ok(
      output.includes(
        `accuracy ${choiceAccuracy.tier1}% / ${choiceAccuracy.tier2}%, Adaptive ECE ${adaptiveEce.tier1}% / ${adaptiveEce.tier2}%`,
      ),
    );
  });

  it('sokuto は、撤回済みの値を出さない。', async () => {
    const { lines } = await run('sokuto');
    const output = lines.map(({ text }) => text).join('\n');
    for (const value of ['42.8 MB', '12.61', '2.08', 'req/s']) {
      assert.ok(!output.includes(value), value);
    }
  });

  it('matrix は、6 行の雨を出す。', async () => {
    const { lines } = await run('matrix');
    assert.equal(lines.filter(({ type }) => type === 'matrix').length, 6);
  });
});

describe('curl', () => {
  for (const target of ['resume', '/api/resume', '/resume', 'RESUME']) {
    it(`${target} で、略歴を出す。`, async () => {
      const { lines } = await run(`curl ${target}`);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].type, 'output');
      assert.match(lines[0].text, /RESUME BRIEF/);
    });
  }

  it('値を取るオプション (-X、-H など) は、その値も飛ばして対象を探す。', async () => {
    for (const input of [
      'curl -X GET resume',
      'curl --request GET /api/resume',
      'curl -H "Accept: text/plain" resume',
      'curl -s -X GET -H Accept:x resume',
      'curl --header Accept:x resume',
      'curl -d a=b resume',
      'curl --data-raw a=b resume',
      'curl -F a=b resume',
      'curl -o out.txt resume',
      'curl -sX GET resume',
      'curl -sLH Accept:x resume',
      'curl -XGET resume',
      'curl -HAccept:x resume',
      'curl -ub resume',
      'curl -m 5 resume',
      'curl --max-time 5 resume',
    ]) {
      const { lines } = await run(input);
      assert.match(lines[0].text, /RESUME BRIEF/, input);
    }
  });

  it('値を取るオプションしか無ければ、対象が無いエラーを出す。', async () => {
    const { lines } = await run('curl -X GET');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Could not resolve host: unknown/);
  });

  it('- で始まる引数を飛ばして、対象を探す。', async () => {
    const { lines } = await run('curl -sL resume');
    assert.match(lines[0].text, /RESUME BRIEF/);
  });

  it('それ以外の対象では、名前を含む解決のエラーを出す。', async () => {
    const { lines } = await run('curl example.com');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Could not resolve host: example\.com/);
  });

  it('対象が無ければ、unknown として解決のエラーを出す。', async () => {
    const { lines } = await run('curl');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Could not resolve host: unknown/);
  });
});

describe('curl resume の内容', () => {
  it('所属、関心領域、主要言語、資格は、プロフィールの値を出す。', async () => {
    const { lines } = await run('curl resume');
    assert.ok(lines[0].text.includes(profile.affiliationEn));
    assert.ok(lines[0].text.includes(profile.focusAreasEn.join(', ')));
    assert.ok(lines[0].text.includes(profile.coreLanguages.join(', ')));
    assert.ok(lines[0].text.includes(profile.credentialsEn.join(', ')));
  });
});

describe('sudo', () => {
  it('引数によらず、権限のエラーを出す。', async () => {
    for (const input of ['sudo', 'sudo rm -rf /']) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(lines[0].text, /^Permission denied/, input);
      assert.match(lines[0].text, /sudoers file\. This incident/, input);
    }
  });
});

describe('rm', () => {
  for (const [input, target] of [
    ['rm -rf /', '/'],
    ['rm /', '/'],
    ['rm .', '.'],
    ['rm -rf .', '.'],
    ['rm ..', '..'],
    ['rm -rf /*', '/*'],
    ['rm -rf ~', '~'],
  ]) {
    it(`${input} は、対象を示して削除を拒むエラーを出す。`, async () => {
      const { lines } = await run(input);
      assert.equal(lines[0].type, 'error');
      assert.ok(
        lines[0].text.includes(`refusing to remove '${target}'`),
        lines[0].text,
      );
    });
  }

  it('-rf を付けても、/ と . 以外は読み取り専用のエラーを出す。', async () => {
    const { lines } = await run('rm -rf about.md');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Read-only/);
    assert.doesNotMatch(lines[0].text, /refusing/);
  });

  it('対象が無ければ、対象が無いエラーを出す。', async () => {
    for (const input of ['rm', 'rm -rf']) {
      const { lines } = await run(input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(lines[0].text, /missing operand/, input);
    }
  });

  it('それ以外は、読み取り専用のエラーを出す。', async () => {
    const { lines } = await run('rm about.md');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Read-only/);
  });
});
