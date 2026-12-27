/**
 * ターミナルの `fidelogic-vault` (エイリアス `fv`) のコマンド (`vaultCommands.tsx`) のテスト。
 * 状態遷移の網羅は `vaultSimulator.test.ts` が持つ。ここでは、引数の解釈、出力、ページ遷移を検査する。
 *
 * 擬似 Vault の状態はモジュールの変数に残るため、「擬似 Vault の CLI」の各テストは書いた順に依存する。
 * `node --test` はファイルごとに別のプロセスで動かすため、ほかのテストのファイルとは状態を共有しない。
 */
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { allCommands, executeCommand } from './registry';
import { resetVaultSession } from './vault/simulatorCli';
import { vaultFigures } from '../../../../data/projects';
import { VAULT_SDK_VERSION } from '../../vault/vaultSdk';
import {
  clickButton,
  createTestContext,
  findElements,
  runWithMockTimers,
  vnodeText,
  type TestContextRecord,
} from './terminalTestContext';

/** 入力を実行し、待ちを偽物の時計で進めて、記録を返す。 */
async function run(input: string): Promise<TestContextRecord> {
  const record = createTestContext();
  await runWithMockTimers(() => executeCommand(input, record.context));
  return record;
}

/** 1 行だけ出力したことを確かめ、その文字を返す。 */
function singleText(record: TestContextRecord): string {
  assert.equal(record.lines.length, 1);
  return record.lines[0].text;
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
});

describe('案内と遷移', () => {
  it('引数が無いとき、help、--help、-h では、同じ概要を出す。', async () => {
    const overview = singleText(await run('fv'));
    assert.match(overview, /fv audit/);
    for (const input of ['fv help', 'fv --help', 'fv -h', 'fidelogic-vault']) {
      assert.equal(singleText(await run(input)), overview, input);
    }
  });

  it('audit と --audit は、処理中の印を立てて、6段の監査を再生する。', async () => {
    for (const input of ['fv audit', 'fv --audit', 'FV AUDIT']) {
      const record = await run(input);
      assert.deepEqual(record.busyChanges, [true, false], input);
      const text = record.lines.map((line) => line.text).join('\n');
      for (let step = 1; step <= 6; step += 1) {
        assert.ok(text.includes(`[${step}/6]`), `${input}: ${step}`);
      }
      // 本体の CI と同じ順で、検査のスクリプトを並べる。
      assert.deepEqual(
        text.match(/check_\w+\.sh/g),
        [
          'check_proofs.sh',
          'check_wasm_size.sh',
          'check_wasm_features.sh',
          'check_wasm_exports.sh',
          'check_zeroize_dse.sh',
          'check_dummy_slot_dce.sh',
          'check_constant_time.sh',
        ],
        input,
      );
      assert.doesNotMatch(text, /sound/, input);
    }
  });

  it('概要、監査の再生、保証範囲の値は、制作物の一覧と同じ値を出す。', async () => {
    const { auditedTheorems, rustTests, sdkTests, wasmSize } = vaultFigures;
    const overview = singleText(await run('fv'));
    assert.ok(
      overview.includes(
        `Rocq ${auditedTheorems} / Rust ${rustTests} / SDK ${sdkTests}`,
      ),
    );
    const audit = (await run('fv audit')).lines
      .map((line) => line.text)
      .join('\n');
    for (const expected of [
      `(${auditedTheorems}/${auditedTheorems} passed)`,
      `${auditedTheorems} / ${auditedTheorems} pass`,
      wasmSize,
      `Rust ${rustTests} / SDK ${sdkTests}`,
    ]) {
      assert.ok(audit.includes(expected), expected);
    }
    const scope = singleText(await run('fv scope'));
    assert.ok(scope.includes(`監査済み${auditedTheorems}定理`));
    assert.ok(scope.includes(`${rustTests}件`));
  });

  it('概要、監査の再生、保証範囲は、配布している SDK の版を表示する。', async () => {
    for (const input of ['fv', 'fv audit', 'fv scope']) {
      const output = (await run(input)).lines
        .map((line) => line.text)
        .join('\n');
      assert.ok(output.includes(`v${VAULT_SDK_VERSION}`), input);
    }
  });

  it('scope、--scope、matrix は、同じ保証範囲を出す。', async () => {
    const scope = singleText(await run('fv scope'));
    assert.match(scope, /L1/);
    // 検証の層の呼び名は、攻撃者レベル (L1〜L4) と混同しないものにする。
    assert.doesNotMatch(scope, /Layer \d/);
    assert.match(scope, /長さ隠蔽/);
    // 定数時間の確認は命令の形に限り、実行時間は保証しない。
    assert.match(scope, /決めた箇所の分岐の形に限って確認。実行時間は対象外/);
    for (const input of ['fv --scope', 'fv matrix']) {
      assert.equal(singleText(await run(input)), scope, input);
    }
  });

  it('playground は、再読み込みを伴う遷移で Playground へ移る。', async () => {
    for (const input of ['fv playground', 'fv --playground']) {
      const record = await run(input);
      assert.deepEqual(
        record.navigations,
        [{ url: '/playground/fidelogic-vault/', options: { reload: true } }],
        input,
      );
    }
  });

  it('article は、記事へ移る。', async () => {
    for (const input of ['fv article', 'fv --article']) {
      const record = await run(input);
      assert.deepEqual(
        record.navigations,
        [{ url: '/projects/fidelogic-vault/' }],
        input,
      );
    }
  });

  it('概要の「Playground を開く」と「記事を読む」で、それぞれのページへ移る。', async () => {
    const toPlayground = await run('fv');
    clickButton(toPlayground, 0, 'Playground を開く');
    assert.deepEqual(toPlayground.navigations, [
      { url: '/playground/fidelogic-vault/', options: { reload: true } },
    ]);
    const toArticle = await run('fv');
    clickButton(toArticle, 0, '記事を読む');
    assert.equal(toArticle.closeCount, 1);
    assert.deepEqual(toArticle.navigations, [
      { url: '/projects/fidelogic-vault/' },
    ]);
  });

  it('不明なサブコマンドでは、その名前を含む invalidArgs を出す。', async () => {
    for (const name of ['nosuch', 'constructor', '__proto__']) {
      const text = singleText(await run(`fv ${name}`));
      assert.match(text, /invalidArgs/, name);
      assert.ok(text.includes(`'${name}'`), name);
    }
  });

  it('概要の一覧は、登録されたサブコマンドをすべて載せる。', async () => {
    // 文字を連結した全文では、入力の形と説明の境目が分からないため、入力の形の要素を取り出して照合する。
    const record = await run('fv');
    const labels = findElements(
      record.lines[0].raw.node,
      (type, props) =>
        type === 'span' && String(props.class).includes('inline-block'),
    ).map((props) => vnodeText(props.children));
    const command = allCommands.find(({ name }) => name === 'fidelogic-vault');
    assert.ok(command?.subCommands?.length);
    for (const name of command.subCommands) {
      // 行にまとめたサブコマンド (`fv get / list`) は、`/ ` の後に現れる。
      const pattern = new RegExp(`(?:fv |/ )${name}\\b`);
      assert.ok(
        labels.some((label) => pattern.test(label)),
        name,
      );
    }
  });

  it('使用法と補完の候補は、決まった順に並べる。', () => {
    const command = allCommands.find(({ name }) => name === 'fidelogic-vault');
    assert.equal(
      command?.usage,
      'fidelogic-vault [audit|scope|init|unlock|set|get|list|lock|inspect|tamper|status|playground|article]',
    );
    assert.deepEqual(command.subCommandArgs, {
      tamper: ['record', 'version', 'magic', 'rollback', 'restore'],
    });
  });

  it('概要の一覧は、列ごとに決まった順で行を並べる。', async () => {
    const overview = singleText(await run('fv'));
    const labels = [
      'fv audit',
      'fv scope',
      'fv playground',
      'fv article',
      'fv init <pw>',
      'fv set <k> <v>',
      'fv get / list',
      'fv lock / unlock',
      'fv inspect',
      'fv tamper [種別]',
      'fv status',
    ];
    const positions = labels.map((label) => overview.indexOf(label));
    assert.ok(!positions.includes(-1), labels[positions.indexOf(-1)]);
    assert.deepEqual(
      positions,
      [...positions].sort((left, right) => left - right),
    );
    // 復元の `restore` は改ざんではないため、種別の例に載せない。
    assert.ok(overview.includes('record/version/magic/rollback'));
    assert.ok(!overview.includes('rollback/restore'));
  });

  it('playground と article は、移り先を 1 行で知らせる。', async () => {
    for (const [input, path] of [
      ['fv playground', '/playground/fidelogic-vault/'],
      ['fv article', '/projects/fidelogic-vault/'],
    ]) {
      assert.equal(
        singleText(await run(input)),
        `Navigating to ${path} ...`,
        input,
      );
    }
  });
});

describe('擬似 Vault の CLI (書いた順に依存する)', () => {
  before(() => {
    resetVaultSession();
  });

  it('作成前は、状態が未作成で、操作は notInitialized になる。', async () => {
    assert.match(singleText(await run('fv status')), /none \(closed\)/);
    for (const input of ['fv list', 'fv get k', 'fv lock', 'fv inspect']) {
      assert.match(singleText(await run(input)), /notInitialized/, input);
    }
  });

  it('init にパスフレーズが無ければ、invalidArgs になる。', async () => {
    assert.match(singleText(await run('fv init')), /invalidArgs/);
  });

  it('init で作成して解錠し、リカバリーコードを出す。', async () => {
    const text = singleText(await run('fv init first-pass'));
    assert.match(text, /Recovery Code/);
  });

  it('作成済みでの init は拒み、--force と -f では作り直す。', async () => {
    assert.match(singleText(await run('fv init other')), /invalidState/);
    const created = /擬似 Vault を作成し/;
    assert.match(singleText(await run('fv init --force second')), created);
    assert.match(singleText(await run('fv lock')), /施錠/);
    assert.match(singleText(await run('fv unlock second')), /解錠に成功/);
    assert.match(singleText(await run('fv init third -f')), created);
  });

  it('set はキーと値の両方を求め、値は残りの引数を空白で連結する。', async () => {
    assert.match(singleText(await run('fv set only-key')), /invalidArgs/);
    assert.match(singleText(await run('fv set')), /invalidArgs/);
    assert.match(singleText(await run('fv set token hello world')), /追加/);
    assert.ok(
      singleText(await run('fv get token')).endsWith('token = "hello world"'),
    );
    assert.match(singleText(await run('fv set token "a  b"')), /更新/);
    assert.equal(
      singleText(await run('fv get token')).endsWith('token = "a  b"'),
      true,
    );
  });

  it('get で無いキーは notFound、list は保存したキーを並べる。', async () => {
    assert.match(singleText(await run('fv get nosuch')), /notFound/);
    assert.match(singleText(await run('fv list')), /Stored keys .*: token/);
  });

  it('解錠中の tamper は invalidState、lock で施錠する。', async () => {
    assert.match(singleText(await run('fv tamper')), /invalidState/);
    assert.match(singleText(await run('fv lock')), /施錠/);
    assert.match(singleText(await run('fv get token')), /closed/);
  });

  it('誤ったパスフレーズの unlock は authenticationFailed になる。', async () => {
    assert.match(
      singleText(await run('fv unlock wrong')),
      /authenticationFailed/,
    );
    assert.match(singleText(await run('fv unlock')), /invalidArgs/);
  });

  it('正しいパスフレーズで解錠すると、エントリが戻る。', async () => {
    assert.match(singleText(await run('fv unlock third')), /entries: 1 件/);
    assert.match(singleText(await run('fv lock')), /施錠/);
  });

  it('tamper は既定で record を壊し、inspect と unlock に表れる。', async () => {
    assert.match(singleText(await run('fv tamper')), /L1 ATTACK/);
    assert.match(singleText(await run('fv inspect')), /tampered: record/);
    assert.match(
      singleText(await run('fv unlock third')),
      /authenticationFailed/,
    );
  });

  it('未知の改ざんの種別は、invalidArgs になる。', async () => {
    const text = singleText(await run('fv tamper bogus'));
    assert.match(text, /invalidArgs/);
    assert.match(text, /'bogus'/);
  });

  it('tamper restore で戻すと、解錠できる。', async () => {
    assert.match(singleText(await run('fv tamper RESTORE')), /RESTORED/);
    assert.match(
      singleText(await run('fv inspect')),
      /integrity tag untouched/,
    );
    assert.match(singleText(await run('fv unlock third')), /解錠に成功/);
  });

  it('tamper rollback の後の解錠では、巻き戻しを検知できないことを表示する。', async () => {
    assert.match(singleText(await run('fv set extra value')), /追加/);
    assert.match(singleText(await run('fv lock')), /施錠/);
    assert.match(singleText(await run('fv tamper rollback')), /L1 ATTACK/);
    const text = singleText(await run('fv unlock third'));
    assert.match(text, /解錠に成功/);
    assert.match(text, /L1 限界の再現/);
  });

  it('resetVaultSession で、作成前の状態に戻る。', async () => {
    assert.doesNotMatch(singleText(await run('fv status')), /none \(closed\)/);
    resetVaultSession();
    assert.match(singleText(await run('fv status')), /none \(closed\)/);
    assert.match(singleText(await run('fv list')), /notInitialized/);
  });
});
