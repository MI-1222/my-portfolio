/**
 * ターミナルのコマンドの登録 (`registry.ts`) のテスト。
 * 実物の `allCommands` に対して、定義の一貫性、Tab 補完、ディスパッチを検査する。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allCommands, computeCompletion, executeCommand } from './registry';
import { createTestContext } from './terminalTestContext';
import { collectAliases } from './commandResolver';
import { projects } from '../../../../data/projects';
import { skills } from '../../../../data/skills';

/** コマンド名とエイリアスを、すべて小文字にして並べる。 */
function allTokens(): string[] {
  return allCommands.flatMap((command) =>
    [command.name, ...(command.aliases ?? [])].map((token) =>
      token.toLowerCase(),
    ),
  );
}

describe('allCommands の定義', () => {
  it('1 件以上のコマンドを持つ。', () => {
    assert.ok(allCommands.length > 0);
  });

  it('隠しコマンド以外は、help の一覧に添える説明 (summary) を持つ。', () => {
    for (const command of allCommands.filter((command) => !command.hidden)) {
      assert.ok(command.summary?.trim(), command.name);
    }
  });

  it('コマンド名とエイリアスは、互いに重複しない (大文字小文字を区別しない)。', () => {
    const tokens = allTokens();
    const duplicates = tokens.filter(
      (token, index) => tokens.indexOf(token) !== index,
    );
    assert.deepEqual(duplicates, []);
  });

  it('コマンド名とエイリアスは、空白を含まない小文字の語である。', () => {
    for (const token of allCommands.flatMap((command) => [
      command.name,
      ...(command.aliases ?? []),
    ])) {
      assert.match(token, /^[a-z][a-z0-9-]*$/, token);
    }
  });

  it('説明は空でなく、使い方はコマンド名で始まる。', () => {
    for (const command of allCommands) {
      assert.ok(command.description.trim().length > 0, command.name);
      if (command.usage !== undefined) {
        assert.ok(
          command.usage === command.name ||
            command.usage.startsWith(`${command.name} `),
          `${command.name}: ${command.usage}`,
        );
      }
    }
  });

  it('補完の候補は、コマンドごとに重複しない。', () => {
    for (const command of allCommands) {
      const subCommands = command.subCommands ?? [];
      assert.equal(
        new Set(subCommands.map((sub) => sub.toLowerCase())).size,
        subCommands.length,
        command.name,
      );
      for (const [key, nested] of Object.entries(
        command.subCommandArgs ?? {},
      )) {
        assert.equal(
          new Set(nested.map((arg) => arg.toLowerCase())).size,
          nested.length,
          `${command.name} ${key}`,
        );
      }
    }
  });

  it('第 3 引数の候補のキーは、第 2 引数の候補にある。', () => {
    for (const command of allCommands) {
      const subCommands = (command.subCommands ?? []).map((sub) =>
        sub.toLowerCase(),
      );
      for (const key of Object.keys(command.subCommandArgs ?? {})) {
        assert.ok(subCommands.includes(key), `${command.name} ${key}`);
      }
    }
  });
});

describe('computeCompletion (実物の allCommands)', () => {
  it('空白だけの入力では、すべてのコマンド名とエイリアスが候補になる。', () => {
    const { completedInput, candidates } = computeCompletion(' ');
    assert.equal(completedInput, undefined);
    assert.deepEqual(
      candidates.map((candidate) => candidate.toLowerCase()).sort(),
      allTokens().sort(),
    );
  });

  it('各コマンド名とエイリアスは、全体を打てば一意に補完される。', () => {
    for (const token of allTokens()) {
      const others = allTokens().filter(
        (other) => other !== token && other.startsWith(token),
      );
      const result = computeCompletion(token);
      if (others.length === 0) {
        assert.equal(result.completedInput, `${token} `, token);
      } else {
        assert.equal(result.completedInput, undefined, token);
        assert.ok(result.candidates.includes(token), token);
      }
    }
  });

  it('前方一致する候補が複数あれば、補完せずに候補を返す。', () => {
    const result = computeCompletion('h');
    assert.equal(result.completedInput, undefined);
    assert.deepEqual(result.candidates, ['help', 'history']);
  });

  it('一致しない 1 単語目では、候補を返さない。', () => {
    assert.deepEqual(computeCompletion('zzz'), { candidates: [] });
  });

  it('コマンド名とエイリアスの後の空白では、そのコマンドの第 2 引数の候補をすべて返す。', () => {
    for (const command of allCommands) {
      const subCommands = command.subCommands ?? [];
      for (const token of [command.name, ...(command.aliases ?? [])]) {
        const result = computeCompletion(`${token} `);
        if (subCommands.length === 1) {
          assert.equal(
            result.completedInput,
            `${token} ${subCommands[0]} `,
            token,
          );
        } else {
          assert.deepEqual(result.candidates, subCommands, token);
        }
      }
    }
  });

  it('1 単語目と 2 単語目は、大文字小文字を区別せずに候補を引く。', () => {
    assert.deepEqual(computeCompletion('FV au').candidates, ['audit']);
    assert.deepEqual(computeCompletion('fv TAMPER ma').candidates, ['magic']);
    assert.deepEqual(computeCompletion('ls -L').candidates, ['-la']);
  });

  it('エイリアスでも、正規のコマンドと同じ第 2 引数の候補を返す。', () => {
    assert.deepEqual(
      computeCompletion('fv ').candidates,
      computeCompletion('fidelogic-vault ').candidates,
    );
    assert.deepEqual(computeCompletion('fv au'), {
      completedInput: 'fv audit ',
      candidates: ['audit'],
    });
  });

  it('第 3 引数は、第 2 引数ごとの候補から補完する。', () => {
    assert.deepEqual(computeCompletion('fv tamper '), {
      candidates: ['record', 'version', 'magic', 'rollback', 'restore'],
    });
    assert.deepEqual(computeCompletion('fv tamper ma'), {
      completedInput: 'fv tamper magic ',
      candidates: ['magic'],
    });
    assert.deepEqual(computeCompletion('fv tamper r'), {
      candidates: ['record', 'rollback', 'restore'],
    });
    assert.deepEqual(computeCompletion('fv tamper zz'), { candidates: [] });
  });

  it('ハンドラが解釈しない引数は、補完の候補に出さない。', () => {
    assert.deepEqual(computeCompletion('neofetch '), { candidates: [] });
    assert.deepEqual(computeCompletion('sysinfo -'), { candidates: [] });
    assert.deepEqual(computeCompletion('lean '), { candidates: [] });
    assert.deepEqual(computeCompletion('sokuto -'), {
      completedInput: 'sokuto --bench ',
      candidates: ['--bench'],
    });
  });

  it('2 単語目が Object.prototype の名前でも、例外を投げずに候補を返さない。', () => {
    for (const input of [
      'history constructor ',
      'fv constructor ',
      'fv __proto__ r',
      'history toString ',
    ]) {
      assert.deepEqual(computeCompletion(input), { candidates: [] }, input);
    }
  });

  it('projects の候補は、カテゴリの指定と、制作物の id の過不足ない一覧である。', () => {
    const { candidates } = computeCompletion('projects ');
    assert.deepEqual(
      candidates.filter((candidate) => !candidate.startsWith('--category=')),
      projects.map((project) => project.id),
    );
  });

  it('alias の候補は、登録されたエイリアスと一致する。', () => {
    const aliases = collectAliases(allCommands).map((entry) => entry.alias);
    assert.ok(aliases.length > 1);
    assert.deepEqual(computeCompletion('alias ').candidates, aliases);
  });

  it('skills の候補はサブコマンドで、show の後はスキルの名前である。', () => {
    assert.deepEqual(computeCompletion('skills ').candidates, ['show', 'grep']);
    assert.deepEqual(
      computeCompletion('skills show ').candidates,
      skills.map((skill) => skill.name),
    );
    assert.deepEqual(computeCompletion('skills grep ').candidates, []);
  });

  it('history の件数は、-n の後の 3 単語目で補完する。', () => {
    assert.deepEqual(computeCompletion('history '), {
      completedInput: 'history -n ',
      candidates: ['-n'],
    });
    assert.deepEqual(computeCompletion('history -n '), {
      candidates: ['5', '10'],
    });
  });

  it('候補の定義が無い位置では、候補を返さない。', () => {
    assert.deepEqual(computeCompletion('echo he'), { candidates: [] });
    assert.deepEqual(computeCompletion('fv set ke'), { candidates: [] });
    assert.deepEqual(computeCompletion('unknown ar'), { candidates: [] });
  });
});

describe('executeCommand', () => {
  it('空の入力と空白だけの入力では、何も出力しない。', async () => {
    for (const input of ['', '   ', '\t']) {
      const record = createTestContext();
      await executeCommand(input, record.context);
      assert.deepEqual(record.lines, [], JSON.stringify(input));
    }
  });

  it('閉じていない引用符では、コマンドを実行せず、引用符を示すエラーを 1 行出す。', async () => {
    for (const [input, quote] of [
      ['echo "hello world', '"'],
      ["fv set key 'value", "'"],
    ] as const) {
      const record = createTestContext();
      await executeCommand(input, record.context);
      assert.equal(record.lines.length, 1, input);
      assert.equal(record.lines[0].type, 'error', input);
      assert.ok(record.lines[0].text.includes(quote), input);
      assert.match(record.lines[0].text, /閉じていません/, input);
    }
  });

  it('語の途中の引用符は、つなげた 1 語として引数に渡す。', async () => {
    const record = createTestContext();
    // 空白を 2 つ挟む。別の語に分かれると、echo が空白 1 つでつなぐため違う出力になる。
    await executeCommand('echo --tag="a  b"c', record.context);
    assert.equal(record.lines[0].text, '--tag=a  bc');
  });

  it('正規名、エイリアス、大文字の混ざった名前で、同じコマンドを実行する。', async () => {
    for (const input of ['echo hi', 'ECHO hi', '  Echo   hi  ']) {
      const record = createTestContext();
      await executeCommand(input, record.context);
      assert.deepEqual(
        record.lines.map(({ type, text }) => ({ type, text })),
        [{ type: 'output', text: 'hi' }],
        input,
      );
    }
    const byName = createTestContext();
    await executeCommand('neofetch', byName.context);
    for (const input of ['sysinfo', 'SysInfo']) {
      const byAlias = createTestContext();
      await executeCommand(input, byAlias.context);
      assert.equal(byAlias.lines[0]?.text, byName.lines[0]?.text, input);
    }
  });

  it('未知のコマンドでは、入力した名前 (小文字) を含むエラーを 1 行出す。', async () => {
    const record = createTestContext();
    await executeCommand('NoSuchCommand --flag', record.context);
    assert.equal(record.lines.length, 1);
    assert.equal(record.lines[0].type, 'error');
    assert.match(record.lines[0].text, /'nosuchcommand'/);
    assert.match(record.lines[0].text, /help/);
  });

  it('ハンドラが投げた例外を捕まえ、エラーの行にする。', async () => {
    const record = createTestContext({
      navigateTo: () => {
        throw new Error('boom');
      },
    });
    await executeCommand('fv article', record.context);
    const last = record.lines.at(-1);
    assert.equal(last?.type, 'error');
    assert.match(last?.text ?? '', /boom/);
  });

  it('Error 以外の値が投げられても、文字列にしてエラーの行にする。', async () => {
    const record = createTestContext({
      navigateTo: () => {
        throw 'plain-value';
      },
    });
    await executeCommand('fv article', record.context);
    assert.equal(record.lines.at(-1)?.type, 'error');
    assert.match(record.lines.at(-1)?.text ?? '', /plain-value/);
  });

  it('ハンドラに、登録されている全コマンドを渡す。', async () => {
    const record = createTestContext();
    await executeCommand('alias', record.context);
    for (const command of allCommands) {
      for (const alias of command.aliases ?? []) {
        assert.ok(record.lines[0].text.includes(alias), alias);
      }
    }
  });
});
