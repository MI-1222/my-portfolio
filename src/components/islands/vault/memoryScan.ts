/**
 * 線形メモリの走査の記録 (`node:test` の spec 形式の出力) を読み取る純粋関数。
 *
 * 記録は、題材のテストの出力をそのまま持つ。ここでは行を構造に分け、対照と「残らない」ことの確認を区別し、
 * 件数を数える。記録の加工や、ブラウザでの走査はしない。
 */

/** 出力の 1 行の種類。 */
export type SpecLineKind = 'suiteStart' | 'suiteEnd' | 'test' | 'summary';

/** 解析した出力の 1 行。 */
export interface SpecLine {
  /** 元の行。加工しない。 */
  readonly raw: string;
  readonly kind: SpecLineKind;
  /** 見出し。`summary` では項目の名前 (`tests` など)。 */
  readonly title: string;
  /** 成功か。`suiteStart` と `summary` では `undefined`。 */
  readonly passed?: boolean;
  /** 所要時間 (ミリ秒)。記録に無い行では `undefined`。 */
  readonly durationMs?: number;
  /** `summary` の値。 */
  readonly value?: number;
}

/** テストの役割。 */
export type TestRole = 'control' | 'absence' | 'setup';

/** 記録の集計。 */
export interface RecordSummary {
  readonly suites: number;
  readonly tests: number;
  readonly passed: number;
  readonly failed: number;
  /** 対照 (走査が値を検出できることの確認) の数。 */
  readonly controls: number;
  /** 値が残らないことの確認の数。 */
  readonly absences: number;
  /** 失敗した組の数。組の終了の行が `✖` のもの。 */
  readonly failedSuites: number;
  /** 出力の末尾の要約が宣べる、テストの数。要約が無い場合は `undefined`。 */
  readonly declaredTests?: number;
  /** 出力の末尾の要約が宣べる、成功の数。要約が無い場合は `undefined`。 */
  readonly declaredPassed?: number;
  /** 出力の末尾の要約が宣べる、失敗の数。要約が無い場合は `undefined`。 */
  readonly declaredFailed?: number;
  /** 出力の末尾の要約が宣べる、中止の数。要約が無い場合は `undefined`。 */
  readonly declaredCancelled?: number;
  /** 出力の末尾の要約が宣べる、スキップの数。要約が無い場合は `undefined`。 */
  readonly declaredSkipped?: number;
}

/** 末尾の要約の行 (`ℹ tests 15`)。 */
const SUMMARY_PATTERN = /^ℹ (\S+) (\d+(?:\.\d+)?)$/u;
/** 組の開始の行 (字下げ無しの `▶`)。 */
const SUITE_START_PATTERN = /^▶ (.+)$/u;
/** 組の終了またはテストの行。字下げの有無で区別し、末尾の括弧は所要時間である。 */
const RESULT_PATTERN = /^( *)([✔✖]) (.+) \((\d+(?:\.\d+)?)ms\)$/u;
/** 対照のテストの見出しの末尾。 */
const CONTROL_PATTERN = /対照\)$/u;
/** 値が残らないことの確認の見出しの語。 */
const ABSENCE_PATTERN = /が無い|残らない|ゼロ/u;

/**
 * 出力の 1 行を解析する。
 *
 * 先頭の `▶` は組の開始、字下げの無い `✔` と `✖` は組の終了、字下げのある `✔` と `✖` はテスト、
 * `ℹ 項目 数値` は末尾の要約である。入れ子の組は扱わない (字下げのある組の終了の行は、テストとして数える)。
 *
 * @param raw 出力の 1 行。
 * @returns 解析の結果。形式に合わない行は `undefined`。
 */
export function parseSpecLine(raw: string): SpecLine | undefined {
  const summary = SUMMARY_PATTERN.exec(raw);
  if (summary) {
    return {
      raw,
      kind: 'summary',
      title: summary[1]!,
      value: Number(summary[2]),
    };
  }
  const suiteStart = SUITE_START_PATTERN.exec(raw);
  if (suiteStart) {
    return { raw, kind: 'suiteStart', title: suiteStart[1]! };
  }
  const result = RESULT_PATTERN.exec(raw);
  if (result) {
    return {
      raw,
      kind: result[1] === '' ? 'suiteEnd' : 'test',
      title: result[3]!,
      passed: result[2] === '✔',
      durationMs: Number(result[4]),
    };
  }
  return undefined;
}

/**
 * テストの見出しから、役割を求める。
 *
 * 見出しが `対照)` で終わるものは対照、「が無い」「残らない」「ゼロ」を含むものは値が残らないことの確認、
 * それ以外は準備の確認である。
 *
 * @param title 所要時間を除いたテストの見出し。
 * @returns テストの役割。
 */
export function classifyTest(title: string): TestRole {
  if (CONTROL_PATTERN.test(title)) {
    return 'control';
  }
  if (ABSENCE_PATTERN.test(title)) {
    return 'absence';
  }
  return 'setup';
}

/**
 * 記録を集計する。
 *
 * @param lines 出力の行。解析できない行は無視する。
 * @returns 集計。
 */
export function summarizeRecord(lines: readonly string[]): RecordSummary {
  let suites = 0;
  let tests = 0;
  let passed = 0;
  let failed = 0;
  let controls = 0;
  let absences = 0;
  let failedSuites = 0;
  let declaredTests: number | undefined;
  let declaredPassed: number | undefined;
  let declaredFailed: number | undefined;
  let declaredCancelled: number | undefined;
  let declaredSkipped: number | undefined;

  for (const raw of lines) {
    const line = parseSpecLine(raw);
    if (line === undefined) {
      continue;
    }
    if (line.kind === 'suiteStart') {
      suites += 1;
    } else if (line.kind === 'suiteEnd') {
      if (!line.passed) {
        failedSuites += 1;
      }
    } else if (line.kind === 'test') {
      tests += 1;
      if (line.passed) {
        passed += 1;
      } else {
        failed += 1;
      }
      const role = classifyTest(line.title);
      if (role === 'control') {
        controls += 1;
      } else if (role === 'absence') {
        absences += 1;
      }
    } else if (line.kind === 'summary') {
      if (line.title === 'tests') {
        declaredTests = line.value;
      } else if (line.title === 'pass') {
        declaredPassed = line.value;
      } else if (line.title === 'fail') {
        declaredFailed = line.value;
      } else if (line.title === 'cancelled') {
        declaredCancelled = line.value;
      } else if (line.title === 'skipped') {
        declaredSkipped = line.value;
      }
    }
  }

  return {
    suites,
    tests,
    passed,
    failed,
    controls,
    absences,
    failedSuites,
    declaredTests,
    declaredPassed,
    declaredFailed,
    declaredCancelled,
    declaredSkipped,
  };
}

/**
 * 再生の途中で見せる行を返す。
 *
 * @param lines 記録の全行。
 * @param step 見せる行数。負数は 0、行数を超える値は全行として扱う。小数は切り捨てる。
 * @returns 先頭から `step` 行。
 */
export function visibleLines<T>(
  lines: readonly T[],
  step: number,
): readonly T[] {
  if (Number.isNaN(step) || step <= 0) {
    return [];
  }
  return lines.slice(0, Math.trunc(step));
}

/** 記録から言える結論。 */
export type RecordJudgement = 'sound' | 'failed' | 'inconclusive';

/**
 * 記録の集計から、「値が残らない」と言えるかを判定する。
 *
 * - `failed`: 失敗したテストまたは組がある。末尾の要約が失敗または中止を宣べる場合も含む。
 * - `inconclusive`: 結論の根拠が足りない。テストが 0 件、対照が 0 件 (走査が値を検出できることを確かめていない)、
 *   値が残らないことの確認が 0 件、末尾の要約が無い、行から数えた件数と合わない、または要約がスキップを宣べる場合。
 * - `sound`: 上のいずれでもない。
 *
 * 失敗の有無を先に見る。失敗があれば、ほかの条件によらず `failed` である。
 *
 * @param summary {@link summarizeRecord} の結果。
 * @returns 判定。
 */
export function judgeRecord(summary: RecordSummary): RecordJudgement {
  if (
    summary.failed > 0 ||
    summary.failedSuites > 0 ||
    (summary.declaredFailed ?? 0) > 0 ||
    (summary.declaredCancelled ?? 0) > 0
  ) {
    return 'failed';
  }
  const consistent =
    summary.declaredTests === summary.tests &&
    summary.declaredPassed === summary.passed;
  if (
    summary.tests === 0 ||
    summary.controls === 0 ||
    summary.absences === 0 ||
    (summary.declaredSkipped ?? 0) > 0 ||
    !consistent
  ) {
    return 'inconclusive';
  }
  return 'sound';
}
