/**
 * ターミナルの隠しコマンドと演出のコマンド (`easterEggCommands.tsx`) のテスト。
 * 待ちを含むコマンドは、`setTimeout` を偽物の時計に差し替えて進める。
 */
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { executeCommand } from './registry';
import { NEOFETCH_LOGO } from './neofetch';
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

describe('待ちを含む演出のコマンド', () => {
  const cases = [
    { input: 'sokuto', last: /Inference Benchmark Results/ },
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

describe('sudo', () => {
  it('引数によらず、権限のエラーを出す。', async () => {
    for (const input of ['sudo', 'sudo rm -rf /']) {
      const { lines } = await run(input);
      assert.equal(lines.length, 1, input);
      assert.equal(lines[0].type, 'error', input);
      assert.match(lines[0].text, /^Permission denied/, input);
    }
  });
});

describe('rm', () => {
  for (const input of ['rm -rf /', 'rm /', 'rm .']) {
    it(`${input} は、削除を拒むエラーを出す。`, async () => {
      const { lines } = await run(input);
      assert.equal(lines[0].type, 'error');
      assert.match(lines[0].text, /refusing to remove/);
    });
  }

  it('それ以外は、読み取り専用のエラーを出す。', async () => {
    const { lines } = await run('rm about.md');
    assert.equal(lines[0].type, 'error');
    assert.match(lines[0].text, /Read-only/);
  });
});
