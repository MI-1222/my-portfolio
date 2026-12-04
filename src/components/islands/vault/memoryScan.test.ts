/**
 * `memoryScan.ts` の純粋関数のテスト。
 *
 * 期待値は、各関数の doc の約束から手で決める。記録そのものの整合は `memoryScanRecord.test.ts` で確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTest,
  judgeRecord,
  parseSpecLine,
  summarizeRecord,
  visibleLines,
} from './memoryScan';

describe('parseSpecLine', () => {
  const cases = [
    {
      name: '組の開始',
      raw: '▶ 線形メモリとヒープの残留',
      expected: { kind: 'suiteStart', title: '線形メモリとヒープの残留' },
    },
    {
      name: '組の終了 (成功)',
      raw: '✔ 線形メモリとヒープの残留 (1614.3085ms)',
      expected: {
        kind: 'suiteEnd',
        title: '線形メモリとヒープの残留',
        passed: true,
        durationMs: 1614.3085,
      },
    },
    {
      name: '組の終了 (失敗)',
      raw: '✖ 故障した Worker の線形メモリ (305.5ms)',
      expected: {
        kind: 'suiteEnd',
        title: '故障した Worker の線形メモリ',
        passed: false,
        durationMs: 305.5,
      },
    },
    {
      name: 'テスト (成功)',
      raw: '  ✔ 解錠中の線形メモリでは DEK を検出 (走査の対照) (44.4585ms)',
      expected: {
        kind: 'test',
        title: '解錠中の線形メモリでは DEK を検出 (走査の対照)',
        passed: true,
        durationMs: 44.4585,
      },
    },
    {
      name: 'テスト (失敗)',
      raw: '  ✖ 作成の後の線形メモリに、秘密と鍵の断片が無い (77ms)',
      expected: {
        kind: 'test',
        title: '作成の後の線形メモリに、秘密と鍵の断片が無い',
        passed: false,
        durationMs: 77,
      },
    },
    {
      name: '見出しが括弧を含むテスト',
      raw: '  ✔ A (B) と C (0.479125ms)',
      expected: {
        kind: 'test',
        title: 'A (B) と C',
        passed: true,
        durationMs: 0.479125,
      },
    },
    {
      name: '末尾の要約',
      raw: 'ℹ tests 15',
      expected: { kind: 'summary', title: 'tests', value: 15 },
    },
    {
      name: '小数の要約',
      raw: 'ℹ duration_ms 2024.6635',
      expected: { kind: 'summary', title: 'duration_ms', value: 2024.6635 },
    },
  ] as const;

  for (const { name, raw, expected } of cases) {
    test(`${name}を解析できる。`, () => {
      const line = parseSpecLine(raw);
      assert.ok(line, `${raw} を解析できませんでした。`);
      assert.equal(line.raw, raw);
      assert.equal(line.kind, expected.kind);
      assert.equal(line.title, expected.title);
      assert.equal(
        line.passed,
        'passed' in expected ? expected.passed : undefined,
      );
      assert.equal(
        line.durationMs,
        'durationMs' in expected ? expected.durationMs : undefined,
      );
      assert.equal(
        line.value,
        'value' in expected ? expected.value : undefined,
      );
    });
  }

  const unparsable = [
    { name: '空行', raw: '' },
    { name: '記号の無い行', raw: 'ただの文章' },
    { name: '所要時間の無いテスト', raw: '  ✔ 所要時間が無い' },
    { name: '数値でない要約', raw: 'ℹ tests abc' },
    { name: '項目名だけの要約', raw: 'ℹ tests' },
    { name: '字下げのある組の開始', raw: '  ▶ 入れ子の組' },
  ];

  for (const { name, raw } of unparsable) {
    test(`${name}は解析せず、undefined を返す。`, () => {
      assert.equal(parseSpecLine(raw), undefined);
    });
  }
});

describe('classifyTest', () => {
  const cases = [
    {
      title: '解錠中の線形メモリでは DEK を検出 (走査の対照)',
      role: 'control',
    },
    { title: '鍵の計算は Vault の DEK の包みに一致 (対照)', role: 'control' },
    {
      title: '解錠中のヒープでは、文字列を検出 (ヒープの検査の対照)',
      role: 'control',
    },
    { title: '作成の後の線形メモリに、秘密と鍵の断片が無い', role: 'absence' },
    {
      title: '施錠と停止の後のヒープに、カナリアの文字列が残らない',
      role: 'absence',
    },
    {
      title: '故障した Worker は、停止の直前に線形メモリの全体がゼロ',
      role: 'absence',
    },
    {
      title: '3 つの Worker が停止し、停止の直前の線形メモリを複製済み',
      role: 'setup',
    },
    { title: '', role: 'setup' },
  ] as const;

  for (const { title, role } of cases) {
    test(`「${title}」は ${role} に分類。`, () => {
      assert.equal(classifyTest(title), role);
    });
  }

  test('見出しの途中の「対照」は、対照にしない。', () => {
    assert.equal(classifyTest('対照を使わず、秘密が残らない'), 'absence');
  });
});

describe('summarizeRecord', () => {
  const record = [
    '▶ 組 A',
    '  ✔ 準備 (1ms)',
    '  ✔ 値を検出 (走査の対照) (2ms)',
    '  ✔ 断片が無い (3ms)',
    '✔ 組 A (6ms)',
    '▶ 組 B',
    '  ✖ 全体がゼロ (4ms)',
    '✖ 組 B (4ms)',
    'ℹ tests 4',
    'ℹ suites 2',
    'ℹ pass 3',
    'ℹ fail 1',
  ];

  test('組、テスト、成功、失敗、役割ごとの件数を数える。', () => {
    const summary = summarizeRecord(record);
    assert.equal(summary.suites, 2);
    assert.equal(summary.tests, 4);
    assert.equal(summary.passed, 3);
    assert.equal(summary.failed, 1);
    assert.equal(summary.controls, 1);
    assert.equal(summary.absences, 2);
  });

  test('出力の末尾の要約が宣べる件数を、別に持つ。', () => {
    const summary = summarizeRecord(record);
    assert.equal(summary.declaredTests, 4);
    assert.equal(summary.declaredPassed, 3);
  });

  test('末尾の要約が無い記録では、宣べる件数が undefined になる。', () => {
    const summary = summarizeRecord(record.slice(0, 5));
    assert.equal(summary.declaredTests, undefined);
    assert.equal(summary.declaredPassed, undefined);
    assert.equal(summary.tests, 3);
  });

  test('解析できない行を無視する。', () => {
    const summary = summarizeRecord(['', 'ただの文章', ...record]);
    assert.equal(summary.tests, 4);
  });

  test('空の記録は、全て 0 で、宣べる件数が undefined になる。', () => {
    assert.deepEqual(summarizeRecord([]), {
      suites: 0,
      tests: 0,
      passed: 0,
      failed: 0,
      controls: 0,
      absences: 0,
      failedSuites: 0,
      declaredTests: undefined,
      declaredPassed: undefined,
      declaredFailed: undefined,
      declaredCancelled: undefined,
      declaredSkipped: undefined,
    });
  });

  test('失敗した組の終了の行を数える。', () => {
    const summary = summarizeRecord(['▶ 組', '  ✔ 準備 (1ms)', '✖ 組 (2ms)']);
    assert.equal(summary.failedSuites, 1);
    assert.equal(summary.failed, 0);
  });

  test('末尾の要約の失敗、中止、スキップの件数を持つ。', () => {
    const summary = summarizeRecord([
      'ℹ fail 2',
      'ℹ cancelled 3',
      'ℹ skipped 4',
    ]);
    assert.equal(summary.declaredFailed, 2);
    assert.equal(summary.declaredCancelled, 3);
    assert.equal(summary.declaredSkipped, 4);
  });

  test('組の終了の行は、テストの数に入れない。', () => {
    assert.equal(summarizeRecord(['▶ 組', '✔ 組 (1ms)']).tests, 0);
  });
});

describe('visibleLines', () => {
  const lines = ['a', 'b', 'c'];

  const cases = [
    { name: '0 行', step: 0, expected: [] },
    { name: '途中まで', step: 2, expected: ['a', 'b'] },
    { name: '全行', step: 3, expected: ['a', 'b', 'c'] },
    { name: '行数を超える値', step: 99, expected: ['a', 'b', 'c'] },
    { name: '負数', step: -1, expected: [] },
    { name: '小数は切り捨て', step: 1.9, expected: ['a'] },
    { name: 'NaN', step: Number.NaN, expected: [] },
    {
      name: '無限大',
      step: Number.POSITIVE_INFINITY,
      expected: ['a', 'b', 'c'],
    },
  ];

  for (const { name, step, expected } of cases) {
    test(`${name}を指定したときの行を返す。`, () => {
      assert.deepEqual(visibleLines(lines, step), expected);
    });
  }

  test('空の配列は、どの値でも空を返す。', () => {
    assert.deepEqual(visibleLines([], 5), []);
  });
});

describe('judgeRecord', () => {
  const sound = {
    suites: 2,
    tests: 4,
    passed: 4,
    failed: 0,
    controls: 1,
    absences: 2,
    failedSuites: 0,
    declaredTests: 4,
    declaredPassed: 4,
    declaredFailed: 0,
    declaredCancelled: 0,
    declaredSkipped: 0,
  };

  const cases = [
    {
      name: '失敗が無く、対照があり、要約と一致',
      summary: sound,
      expected: 'sound',
    },
    {
      name: '失敗がある',
      summary: { ...sound, passed: 3, failed: 1, declaredPassed: 3 },
      expected: 'failed',
    },
    {
      name: '失敗があり、対照も無い (失敗を優先)',
      summary: { ...sound, passed: 3, failed: 1, controls: 0 },
      expected: 'failed',
    },
    {
      name: 'テストが 0 件',
      summary: {
        ...sound,
        tests: 0,
        passed: 0,
        controls: 0,
        absences: 0,
        declaredTests: 0,
        declaredPassed: 0,
      },
      expected: 'inconclusive',
    },
    {
      name: '対照が 0 件',
      summary: { ...sound, controls: 0 },
      expected: 'inconclusive',
    },
    {
      name: '値が残らないことの確認が 0 件',
      summary: { ...sound, absences: 0 },
      expected: 'inconclusive',
    },
    {
      name: '末尾の要約が無い',
      summary: {
        ...sound,
        declaredTests: undefined,
        declaredPassed: undefined,
      },
      expected: 'inconclusive',
    },
    {
      name: '要約のテスト数が、行から数えた数と合わない',
      summary: { ...sound, declaredTests: 5 },
      expected: 'inconclusive',
    },
    {
      name: '要約の成功数が、行から数えた数と合わない',
      summary: { ...sound, declaredPassed: 3 },
      expected: 'inconclusive',
    },
    {
      name: '失敗した組がある (テストは全て成功)',
      summary: { ...sound, failedSuites: 1 },
      expected: 'failed',
    },
    {
      name: '要約が失敗を宣べる (行からは見えない)',
      summary: { ...sound, declaredFailed: 1 },
      expected: 'failed',
    },
    {
      name: '要約が中止を宣べる',
      summary: { ...sound, declaredCancelled: 1 },
      expected: 'failed',
    },
    {
      name: '要約がスキップを宣べる',
      summary: { ...sound, declaredSkipped: 1 },
      expected: 'inconclusive',
    },
    {
      name: '要約が失敗、中止、スキップの項目を持たない',
      summary: {
        ...sound,
        declaredFailed: undefined,
        declaredCancelled: undefined,
        declaredSkipped: undefined,
      },
      expected: 'sound',
    },
  ] as const;

  for (const { name, summary, expected } of cases) {
    test(`${name}場合は ${expected} を返す。`, () => {
      assert.equal(judgeRecord(summary), expected);
    });
  }
});
