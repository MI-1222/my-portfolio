/**
 * sokuto の事前計算を作るスクリプト (`scripts/generate-sokuto-precomputed.mjs`) が使う、純粋な関数群。
 *
 * サーバーの起動、HTTP の送受信、ファイルの書き込みは呼び出し側が行い、ここでは文字列と数だけを扱う。
 */

/**
 * Prometheus のテキスト形式から、Summary の合計と件数を読む。
 *
 * `<名前>_sum` と `<名前>_count` の行のうち、ラベルが `labels` と完全に一致するものを使う。
 * `quantile` のラベルを持つ行は、名前の末尾が違うため対象にならない。
 *
 * @param {string} text `/metrics` の本文。
 * @param {string} name Summary の名前 (`_sum`、`_count` を除く)。
 * @param {Readonly<Record<string, string>>} [labels] 一致させるラベル。省略するとラベルの無い行。
 * @returns {{ sum: number, count: number }} 合計と件数。
 * @throws {Error} 該当する行が無い場合、または数として読めない場合。
 */
export function readSummary(text, name, labels = {}) {
  return {
    sum: readSeriesValue(text, `${name}_sum`, labels),
    count: readSeriesValue(text, `${name}_count`, labels),
  };
}

/**
 * 指標の 1 行を探して、値を数で返す。
 *
 * @param {string} text `/metrics` の本文。
 * @param {string} seriesName 行の名前 (`_sum` や `_count` を含む)。
 * @param {Readonly<Record<string, string>>} labels 完全に一致させるラベル。
 * @returns {number} 値。
 * @throws {Error} 該当する行が無い場合、または数として読めない場合。
 */
function readSeriesValue(text, seriesName, labels) {
  const wanted = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  for (const line of text.split('\n')) {
    if (!line.startsWith(seriesName)) {
      continue;
    }
    const rest = line.slice(seriesName.length);
    const match = /^(?:\{([^}]*)\})?\s+(\S+)\s*$/.exec(rest);
    if (match === null) {
      continue;
    }
    const found = [...(match[1] ?? '').matchAll(/(\w+)="([^"]*)"/g)]
      .map(([, key, value]) => [key, value])
      .sort(([a], [b]) => a.localeCompare(b));
    if (JSON.stringify(found) !== JSON.stringify(wanted)) {
      continue;
    }
    const value = Number(match[2]);
    if (!Number.isFinite(value)) {
      throw new Error(`${seriesName} の値 ${match[2]} が数として読めません。`);
    }
    return value;
  }
  throw new Error(
    `${seriesName}${wanted.length > 0 ? JSON.stringify(Object.fromEntries(wanted)) : ''} の行が見つかりません。`,
  );
}

/**
 * 2 回の `/metrics` の読み取りの差から、1 回の要求にかかったサーバー内の時間を求める。
 *
 * @param {{ http: { sum: number, count: number }, inference: { sum: number, count: number } }} before 要求の前の値。
 * @param {{ http: { sum: number, count: number }, inference: { sum: number, count: number } }} after 要求の後の値。
 * @returns {{ httpMs: number, inferenceMs: number }} ミリ秒。小数第 3 位に丸める。
 * @throws {Error} 件数の増分がちょうど 1 でない場合。ほかの要求が混ざった測定は使えない。
 */
export function timingBetween(before, after) {
  const httpCount = after.http.count - before.http.count;
  const inferenceCount = after.inference.count - before.inference.count;
  if (httpCount !== 1 || inferenceCount !== 1) {
    throw new Error(
      `要求 1 回の測定のはずが、件数の増分が HTTP ${httpCount}、推論 ${inferenceCount} でした。`,
    );
  }
  return {
    httpMs: toMilliseconds(after.http.sum - before.http.sum),
    inferenceMs: toMilliseconds(after.inference.sum - before.inference.sum),
  };
}

/**
 * 秒をミリ秒にし、小数第 3 位に丸める。
 *
 * @param {number} seconds 秒。
 * @returns {number} ミリ秒。
 */
function toMilliseconds(seconds) {
  return Math.round(seconds * 1000 * 1000) / 1000;
}

/**
 * 数の中央値を返す。偶数個なら、中央の 2 つの平均。
 *
 * @param {readonly number[]} values 数の並び。
 * @returns {number} 中央値。
 * @throws {RangeError} 空の場合、または有限でない数がある場合。
 */
export function medianOf(values) {
  if (values.length === 0) {
    throw new RangeError('空の並びの中央値は求められません。');
  }
  if (!values.every((value) => Number.isFinite(value))) {
    throw new RangeError('有限でない数が含まれています。');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * 応答から、System 2 用の長い指示文 (`prompt_template`) を取り除いた複製を返す。
 * 画面で使わず、結果のファイルを大きくするだけのため。元の応答は変えない。
 *
 * @param {any} response `/v1/systemone` の応答。
 * @returns {any} `answers.*.gating.escalation.prompt_template` を除いた応答。
 */
export function stripPromptTemplates(response) {
  const copy = structuredClone(response);
  for (const answer of Object.values(copy.answers ?? {})) {
    const escalation = answer?.gating?.escalation;
    if (escalation !== undefined) {
      delete escalation.prompt_template;
    }
  }
  return copy;
}
