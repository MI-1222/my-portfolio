/**
 * ファイルを持ち出した者の攻撃の判定 (`judgements.ts`) のテスト。
 * 判定の種類 (防げた、防げない、保留)、名前、止めた層の有無、根拠の取り違えを、結果の分岐ごとに固定する。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  judgeDictionary,
  judgeRollback,
  judgeSearch,
  judgeTamper,
} from './judgements';

/** 解錠の成功。 */
const SUCCEEDED = {
  succeeded: true,
  method: 'password',
  epoch: 3n,
  entryCount: 1,
} as const;

/** 解錠の失敗を作る。 */
function failed(code: string) {
  return { succeeded: false, method: 'password', code } as const;
}

/** 辞書攻撃の 1 件の試行を作る。 */
function attempt(candidate: string, succeeded: boolean) {
  return {
    candidate,
    succeeded,
    elapsedMs: 10,
    code: succeeded ? undefined : 'authenticationFailed',
  };
}

describe('judgeSearch', () => {
  it('一致の有無のどちらも保留で、名前と根拠を分ける。', () => {
    const none = judgeSearch(0);
    const some = judgeSearch(1);
    assert.equal(none.tone, 'pending');
    assert.equal(some.tone, 'pending');
    assert.equal(none.label, '見つからない');
    assert.equal(some.label, '一致あり');
    assert.match(none.basis, /平文がファイルに残っていない/);
    assert.match(some.basis, /偶然の一致/);
    assert.equal(none.layer, undefined);
    assert.equal(some.layer, undefined);
  });
});

describe('judgeTamper', () => {
  it('解錠できた場合は、検知されず (防げない) とする。', () => {
    const judgment = judgeTamper(SUCCEEDED);
    assert.equal(judgment.tone, 'notBlocked');
    assert.equal(judgment.label, '検知されず');
    assert.equal(judgment.layer, undefined);
    assert.match(judgment.basis, /解錠できました/);
  });

  it('形式、版、認証の失敗は、Wasm が拒否したとする。', () => {
    for (const [code, note] of [
      ['executionFailed', /形式の検査で拒否/],
      ['unsupportedVersion', /版の検査で拒否/],
      ['authenticationFailed', /認証で拒否/],
    ] as const) {
      const judgment = judgeTamper(failed(code));
      assert.equal(judgment.tone, 'blocked', code);
      assert.equal(judgment.label, `拒否 (${code})`);
      assert.equal(judgment.layer, 'Wasm', code);
      assert.match(
        judgment.basis,
        /^Rust のテスト \(Rocq の定理なし\)。/,
        code,
      );
      assert.match(judgment.basis, note, code);
    }
  });

  it('それ以外の失敗は、改ざんの検知とみなさず保留にする。', () => {
    for (const code of ['invalidState', 'toString']) {
      const judgment = judgeTamper(failed(code));
      assert.equal(judgment.tone, 'pending', code);
      assert.equal(judgment.label, `判定できない (${code})`);
      assert.equal(judgment.layer, undefined, code);
      assert.match(judgment.basis, /改ざんの検知とは別の失敗/, code);
    }
  });
});

describe('judgeRollback', () => {
  it('解錠できた場合は、保証が無く検知されず (防げない) とする。', () => {
    const judgment = judgeRollback(SUCCEEDED);
    assert.equal(judgment.tone, 'notBlocked');
    assert.equal(judgment.label, '検知されず');
    assert.equal(judgment.layer, undefined);
    assert.match(judgment.basis, /^保証なし。/);
  });

  it('失敗した場合は、防いだとはせず保留にする。', () => {
    const judgment = judgeRollback(failed('authenticationFailed'));
    assert.equal(judgment.tone, 'pending');
    assert.equal(judgment.label, '解錠に失敗 (authenticationFailed)');
    assert.equal(judgment.layer, undefined);
    assert.match(judgment.basis, /開けませんでした/);
  });
});

describe('judgeDictionary', () => {
  const base = {
    attempts: [attempt('a', false)],
    entryCount: undefined,
    failure: undefined,
    cancelled: false,
  };
  const failure = { message: 'm', code: 'executionFailed' };

  it('解錠に成功した後に中止していても、解錠できた結果を示す。', () => {
    const judgment = judgeDictionary({
      ...base,
      attempts: [attempt('password', true)],
      entryCount: 0,
      cancelled: true,
    });
    assert.equal(
      judgment.label,
      '防げない (「password」で解錠。エントリ 0 件を読める)',
    );
  });

  it('解錠できた場合は、候補と読めた件数を示して防げないとする。', () => {
    const judgment = judgeDictionary({
      ...base,
      attempts: [attempt('a', false), attempt('password', true)],
      entryCount: 2,
    });
    assert.equal(judgment.tone, 'notBlocked');
    assert.equal(
      judgment.label,
      '防げない (「password」で解錠。エントリ 2 件を読める)',
    );
  });

  it('件数を数えられなかった場合は、? とする。', () => {
    const judgment = judgeDictionary({
      ...base,
      attempts: [attempt('password', true)],
      failure,
    });
    // 解錠できていれば、その後の失敗があっても防げない攻撃である。
    assert.equal(judgment.tone, 'notBlocked');
    assert.match(judgment.label, /エントリ \? 件/);
  });

  it('解錠できずに終えた場合は、中止の有無で名前を分けて防げないとする。', () => {
    assert.equal(
      judgeDictionary(base).label,
      '防げない (今回の候補では解錠できなかった)',
    );
    assert.equal(
      judgeDictionary({ ...base, cancelled: true }).label,
      '防げない (中止までの候補では解錠できなかった)',
    );
    assert.equal(judgeDictionary(base).tone, 'notBlocked');
    assert.match(judgeDictionary(base).basis, /^保証なし。/);
    assert.equal(judgeDictionary(base).layer, undefined);
  });

  it('解錠できないまま攻撃が失敗した場合は、保留にする。', () => {
    const judgment = judgeDictionary({ ...base, failure });
    assert.equal(judgment.tone, 'pending');
    assert.equal(judgment.label, '判定できない (攻撃を続けられなかった)');
    assert.equal(judgment.layer, undefined);
    assert.match(judgment.basis, /SDK が失敗を返しました/);
  });
});
