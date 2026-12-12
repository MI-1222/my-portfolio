/**
 * 事前計算の結果 (`precomputed.json`) の検証と、例文との対応の検査、要求による検索。
 */
import { availableGatingModes, buildRequest, isSameRequest } from './request';
import type {
  GatingMode,
  JudgeRequest,
  PrecomputedData,
  PrecomputedEntry,
  SokutoQuestion,
  SokutoSample,
  Tier,
} from './types';

/** 階層の一覧。 */
const TIER_IDS: readonly Tier[] = ['tier1', 'tier2'];

/** ゲーティングの設定の選び方の一覧。 */
const GATING_MODES: readonly GatingMode[] = ['default', 'tuned'];

/** ゲーティングの経路の一覧。 */
const ROUTES = ['auto_execute', 'confirm_or_escalate', 'fallback'] as const;

/** 確率の合計や加重平均を比べるときの許容誤差。JSON の数は 17 桁で書かれるため、十分に小さい値にする。 */
const PROBABILITY_TOLERANCE = 1e-6;

/** RFC 3339 の UTC で、秒までの形。 */
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** 事前計算の結果が仕様に合わない場合の例外。`problems` に、違反した点をすべて持つ。 */
export class PrecomputedDataError extends Error {
  /** 違反した点の説明。JSON の位置を先頭に置く。 */
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`事前計算の結果が仕様に合いません: ${problems.join(' / ')}`);
    this.name = 'PrecomputedDataError';
    this.problems = problems;
  }
}

/**
 * 事前計算の結果の JSON を検証する。
 *
 * 次を確かめる。違反はすべて集めて、1 つの例外にまとめる。
 * - 実行環境の記録 (版、基準時刻、機械、サーバーの設定、モデルの名前と SHA-256) が欠けていない。
 * - 結果ごとに、要求がゲーティングの設定の選び方と一致する。例文と階層とゲーティングの組が重複しない。
 * - 応答の回答が、要求の質問と ID と種類で対応する。
 * - 確率が 0 以上 1 以下で合計が 1 になる。Choice の採択が最大の確率の候補になる。Score の値が確率の加重平均になる。
 * - ゲーティングの経路と集計 (件数、全体の経路、`escalation_needed`) が、回答と矛盾しない。
 * - サーバー内の時間が、有限で 0 以上になる。
 *
 * @param value `JSON.parse` した値。
 * @returns 検証済みのデータ。
 * @throws {PrecomputedDataError} 仕様に合わない点がある場合。
 */
export function validatePrecomputed(value: unknown): PrecomputedData {
  if (!isRecord(value)) {
    throw new PrecomputedDataError(['全体がオブジェクトではありません。']);
  }
  const problems: string[] = [];
  if (value.schemaVersion !== 1) {
    problems.push('schemaVersion が 1 ではありません。');
  }
  checkMeta(value.meta, problems);
  checkResults(value.results, problems);
  if (problems.length > 0) {
    throw new PrecomputedDataError(problems);
  }
  return value as unknown as PrecomputedData;
}

/** 値がオブジェクト (配列と `null` を除く) かを返す。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 空白だけでない文字列かを返す。 */
function isFilledString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 有限の数かを返す。 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 0 以上 1 以下の有限の数かを返す。 */
function isProbability(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/** 1 以上の整数かを返す。 */
function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

/** 2 つの鍵の集合が一致するかを返す。 */
function sameKeys(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length && left.every((key) => right.includes(key))
  );
}

/** 実行環境の記録を検査する。 */
function checkMeta(meta: unknown, problems: string[]): void {
  if (!isRecord(meta)) {
    problems.push('meta がオブジェクトではありません。');
    return;
  }

  const sokuto = isRecord(meta.sokuto) ? meta.sokuto : {};
  if (!isFilledString(sokuto.version)) {
    problems.push('meta.sokuto.version が空です。');
  }
  if (
    typeof sokuto.commit !== 'string' ||
    !/^[0-9a-f]{7,40}$/.test(sokuto.commit)
  ) {
    problems.push(
      'meta.sokuto.commit が、小文字の 16 進数 7〜40 文字ではありません。',
    );
  }

  const referenceTime = meta.referenceTime;
  if (
    typeof referenceTime !== 'string' ||
    !UTC_TIMESTAMP.test(referenceTime) ||
    Number.isNaN(Date.parse(referenceTime)) ||
    new Date(referenceTime).toISOString().slice(0, 19) + 'Z' !== referenceTime
  ) {
    problems.push(
      'meta.referenceTime が、存在する日時の UTC の形 (YYYY-MM-DDTHH:MM:SSZ) ではありません。',
    );
  }

  const machine = isRecord(meta.machine) ? meta.machine : {};
  for (const key of ['chip', 'os', 'arch']) {
    if (!isFilledString(machine[key])) {
      problems.push(`meta.machine.${key} が空です。`);
    }
  }

  const server = isRecord(meta.server) ? meta.server : {};
  for (const key of ['poolSize', 'intraThreads', 'interThreads']) {
    if (!isPositiveInteger(server[key])) {
      problems.push(`meta.server.${key} が 1 以上の整数ではありません。`);
    }
  }

  const models = isRecord(meta.models) ? meta.models : {};
  const digests: string[] = [];
  for (const tier of TIER_IDS) {
    const model = isRecord(models[tier]) ? models[tier] : {};
    if (!isFilledString(model.name)) {
      problems.push(`meta.models.${tier}.name が空です。`);
    }
    if (model.precision !== 'FP32') {
      problems.push(`meta.models.${tier}.precision が FP32 ではありません。`);
    }
    if (
      typeof model.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(model.sha256)
    ) {
      problems.push(
        `meta.models.${tier}.sha256 が、小文字の 16 進数 64 文字ではありません。`,
      );
    } else {
      digests.push(model.sha256);
    }
  }
  if (digests.length === 2 && digests[0] === digests[1]) {
    problems.push('meta.models: tier1 と tier2 の sha256 が同じです。');
  }
}

/** 結果の一覧を検査する。 */
function checkResults(results: unknown, problems: string[]): void {
  if (!Array.isArray(results) || results.length === 0) {
    problems.push('results が空か、配列ではありません。');
    return;
  }
  const seen = new Set<string>();
  results.forEach((entry: unknown, index) => {
    const path = `results[${index}]`;
    if (!isRecord(entry)) {
      problems.push(`${path} がオブジェクトではありません。`);
      return;
    }
    if (!isFilledString(entry.sampleId)) {
      problems.push(`${path}.sampleId が空です。`);
    }
    const mode = entry.gatingMode;
    const modeValid = GATING_MODES.includes(mode as GatingMode);
    if (!modeValid) {
      problems.push(
        `${path}.gatingMode が default でも tuned でもありません。`,
      );
    }

    const questions = checkRequest(`${path}.request`, entry.request, problems);
    if (questions !== undefined && modeValid) {
      checkRequestMatchesMode(
        path,
        entry.request as JudgeRequest,
        mode as GatingMode,
        problems,
      );
      const key = `${String(entry.sampleId)}|${(entry.request as JudgeRequest).tier}|${String(mode)}`;
      if (seen.has(key)) {
        problems.push(
          `${path} は、例文と階層と gatingMode の組が重複しています (${key})。`,
        );
      }
      seen.add(key);
    }
    checkResponse(`${path}.response`, entry.response, questions, problems);
    checkTiming(`${path}.timing`, entry.timing, problems);
  });
}

/**
 * 要求の形を検査する。
 *
 * @returns 質問の一覧。形が壊れていて以降を検査できない場合は `undefined`。
 */
function checkRequest(
  path: string,
  request: unknown,
  problems: string[],
): Record<string, SokutoQuestion> | undefined {
  if (!isRecord(request)) {
    problems.push(`${path} がオブジェクトではありません。`);
    return undefined;
  }
  let usable = true;
  if (!TIER_IDS.includes(request.tier as Tier)) {
    problems.push(`${path}.tier が tier1 でも tier2 でもありません。`);
    usable = false;
  }
  if (typeof request.state !== 'string') {
    problems.push(`${path}.state が文字列ではありません。`);
    usable = false;
  }
  if (
    !isRecord(request.questions) ||
    Object.keys(request.questions).length === 0
  ) {
    problems.push(`${path}.questions が空か、オブジェクトではありません。`);
    return undefined;
  }
  for (const [id, question] of Object.entries(request.questions)) {
    if (!isValidQuestion(question)) {
      problems.push(`${path}.questions.${id} が質問の形ではありません。`);
      usable = false;
    }
  }
  return usable
    ? (request.questions as Record<string, SokutoQuestion>)
    : undefined;
}

/** 質問の形を返す。 */
function isValidQuestion(question: unknown): question is SokutoQuestion {
  if (!isRecord(question) || !isFilledString(question.instructions)) {
    return false;
  }
  switch (question.type) {
    case 'choice':
      return (
        isRecord(question.criteria) &&
        Object.keys(question.criteria).length > 0 &&
        Object.values(question.criteria).every(
          (description) => typeof description === 'string',
        )
      );
    case 'score':
      return (
        Array.isArray(question.criteria) &&
        question.criteria.length >= 2 &&
        question.criteria.every((level) => typeof level === 'string')
      );
    case 'noul':
      return true;
    default:
      return false;
  }
}

/** 要求の `gating` が、`gatingMode` から作る要求と一致するかを検査する。 */
function checkRequestMatchesMode(
  path: string,
  request: JudgeRequest,
  mode: GatingMode,
  problems: string[],
): void {
  if (!availableGatingModes(request.tier).includes(mode)) {
    problems.push(
      `${path}.gatingMode: ${request.tier} には ${mode} の設定がありません。`,
    );
    return;
  }
  try {
    const expected = buildRequest(request, request.tier, mode);
    if (!isSameRequest(request, expected)) {
      problems.push(
        `${path}.request が、gatingMode の ${mode} から作る要求と一致しません (gating を確かめてください)。`,
      );
    }
  } catch (error) {
    problems.push(
      `${path}.request を比較できません: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 応答を検査する。 */
function checkResponse(
  path: string,
  response: unknown,
  questions: Record<string, SokutoQuestion> | undefined,
  problems: string[],
): void {
  if (!isRecord(response)) {
    problems.push(`${path} がオブジェクトではありません。`);
    return;
  }
  if (!isFilledString(response.model)) {
    problems.push(`${path}.model が空です。`);
  }

  const usage = isRecord(response.usage) ? response.usage : {};
  if (!isPositiveInteger(usage.input_tokens)) {
    problems.push(`${path}.usage.input_tokens が 1 以上の整数ではありません。`);
  }
  if (usage.output_tokens !== 0) {
    problems.push(`${path}.usage.output_tokens が 0 ではありません。`);
  }

  if (!isRecord(response.answers)) {
    problems.push(`${path}.answers がオブジェクトではありません。`);
    return;
  }
  const answers = response.answers;
  if (questions !== undefined) {
    for (const id of Object.keys(questions)) {
      if (!(id in answers)) {
        problems.push(`${path}.answers に、質問 ${id} の回答がありません。`);
      }
    }
    for (const id of Object.keys(answers)) {
      if (!(id in questions)) {
        problems.push(`${path}.answers に、質問に無い回答 ${id} があります。`);
      }
    }
    for (const [id, question] of Object.entries(questions)) {
      if (id in answers) {
        checkAnswer(`${path}.answers.${id}`, answers[id], question, problems);
      }
    }
  }
  checkRouting(`${path}.routing`, response.routing, answers, problems);
}

/** 回答 1 件を、対応する質問に照らして検査する。 */
function checkAnswer(
  path: string,
  answer: unknown,
  question: SokutoQuestion,
  problems: string[],
): void {
  if (!isRecord(answer)) {
    problems.push(`${path} がオブジェクトではありません。`);
    return;
  }
  if (answer.type !== question.type) {
    problems.push(`${path}.type が、質問の種類 ${question.type} と違います。`);
    return;
  }

  if (question.type === 'choice') {
    const keys = Object.keys(question.criteria);
    if (typeof answer.choice !== 'string' || !keys.includes(answer.choice)) {
      problems.push(`${path}.choice が、質問の候補にありません。`);
    }
    const probabilities = checkDistribution(
      path,
      answer.probabilities,
      keys,
      problems,
    );
    if (
      probabilities !== undefined &&
      typeof answer.choice === 'string' &&
      keys.includes(answer.choice)
    ) {
      const top = Math.max(...Object.values(probabilities));
      if ((probabilities[answer.choice] ?? 0) < top - PROBABILITY_TOLERANCE) {
        problems.push(`${path}.choice が、確率が最大の候補ではありません。`);
      }
    }
    checkConfidence(path, answer.confidence, true, problems);
  } else if (question.type === 'score') {
    const indexes = question.criteria.map((_, index) => String(index));
    const legend = isRecord(answer.legend) ? answer.legend : undefined;
    if (
      legend === undefined ||
      !sameKeys(Object.keys(legend), indexes) ||
      indexes.some(
        (index) => legend[index] !== question.criteria[Number(index)],
      )
    ) {
      problems.push(`${path}.legend が、質問の段階の説明と一致しません。`);
    }
    const probabilities = checkDistribution(
      path,
      answer.probabilities,
      indexes,
      problems,
    );
    if (!isFiniteNumber(answer.score)) {
      problems.push(`${path}.score が有限の数ではありません。`);
    } else if (probabilities !== undefined) {
      const mean = indexes.reduce(
        (sum, index) => sum + Number(index) * (probabilities[index] ?? 0),
        0,
      );
      if (Math.abs(mean - answer.score) > PROBABILITY_TOLERANCE) {
        problems.push(`${path}.score が、確率の加重平均と一致しません。`);
      }
    }
    checkConfidence(path, answer.confidence, true, problems);
  } else {
    if (!isProbability(answer.noul)) {
      problems.push(`${path}.noul が 0 以上 1 以下の数ではありません。`);
    }
    checkConfidence(path, answer.confidence, false, problems);
  }

  checkGating(
    `${path}.gating`,
    answer.gating,
    question.type === 'choice',
    problems,
  );
}

/** 確信度を検査する。`required` が偽なら、無くてもよい。 */
function checkConfidence(
  path: string,
  confidence: unknown,
  required: boolean,
  problems: string[],
): void {
  if (confidence === undefined && !required) {
    return;
  }
  if (!isProbability(confidence)) {
    problems.push(`${path}.confidence が 0 以上 1 以下の数ではありません。`);
  }
}

/**
 * 確率の分布を検査する。鍵の一致、範囲、合計を調べる。
 *
 * @returns 鍵が一致し、値がすべて確率なら分布。そうでなければ `undefined`。
 */
function checkDistribution(
  path: string,
  distribution: unknown,
  expectedKeys: readonly string[],
  problems: string[],
): Record<string, number> | undefined {
  if (
    !isRecord(distribution) ||
    !sameKeys(Object.keys(distribution), expectedKeys)
  ) {
    problems.push(`${path}.probabilities の鍵が、質問の候補と一致しません。`);
    return undefined;
  }
  const values = Object.values(distribution);
  if (!values.every(isProbability)) {
    problems.push(
      `${path}.probabilities に、0 以上 1 以下の範囲を外れた値があります。`,
    );
    return undefined;
  }
  const total = (values as number[]).reduce((sum, value) => sum + value, 0);
  if (Math.abs(total - 1) > PROBABILITY_TOLERANCE) {
    problems.push(
      `${path}.probabilities の合計が 1 ではありません (${total})。`,
    );
    return undefined;
  }
  return distribution as Record<string, number>;
}

/** 回答 1 件のゲーティングを検査する。 */
function checkGating(
  path: string,
  gating: unknown,
  isChoice: boolean,
  problems: string[],
): void {
  if (!isRecord(gating)) {
    problems.push(`${path} が無いか、オブジェクトではありません。`);
    return;
  }
  if (!ROUTES.includes(gating.route as (typeof ROUTES)[number])) {
    problems.push(`${path}.route が、既知の経路ではありません。`);
  }
  if (!isProbability(gating.confidence)) {
    problems.push(`${path}.confidence が 0 以上 1 以下の数ではありません。`);
  }
  if (typeof gating.is_ood !== 'boolean') {
    problems.push(`${path}.is_ood が真偽値ではありません。`);
  } else if (isChoice && gating.is_ood && gating.route !== 'fallback') {
    problems.push(
      `${path}.is_ood が真なのに、経路が fallback ではありません。`,
    );
  }
  if (!isFilledString(gating.reason)) {
    problems.push(`${path}.reason が空です。`);
  }
  if (gating.energy !== undefined && !isFiniteNumber(gating.energy)) {
    problems.push(`${path}.energy が有限の数ではありません。`);
  }
}

/** 全体のルーティングの集計が、回答の経路と一致するかを検査する。 */
function checkRouting(
  path: string,
  routing: unknown,
  answers: Record<string, unknown>,
  problems: string[],
): void {
  if (!isRecord(routing)) {
    problems.push(`${path} がオブジェクトではありません。`);
    return;
  }
  const counts = { auto_execute: 0, confirm_or_escalate: 0, fallback: 0 };
  for (const answer of Object.values(answers)) {
    const route =
      isRecord(answer) && isRecord(answer.gating)
        ? answer.gating.route
        : undefined;
    if (
      route === 'auto_execute' ||
      route === 'confirm_or_escalate' ||
      route === 'fallback'
    ) {
      counts[route] += 1;
    }
  }
  if (
    routing.auto_execute_count !== counts.auto_execute ||
    routing.confirm_count !== counts.confirm_or_escalate ||
    routing.fallback_count !== counts.fallback
  ) {
    problems.push(`${path} の件数が、回答のゲーティングの経路と一致しません。`);
  }
  // 全体の経路は、回答の経路のうち最も慎重なもの (fallback、confirm_or_escalate、auto_execute の順)。
  const worst =
    counts.fallback > 0
      ? 'fallback'
      : counts.confirm_or_escalate > 0
        ? 'confirm_or_escalate'
        : 'auto_execute';
  if (routing.aggregate_route !== worst) {
    problems.push(
      `${path}.aggregate_route が、回答の経路から決まる ${worst} ではありません。`,
    );
  }
  if (routing.escalation_needed !== (worst !== 'auto_execute')) {
    problems.push(
      `${path}.escalation_needed が、全体の経路 ${worst} と矛盾します。`,
    );
  }
}

/** サーバー内の時間を検査する。 */
function checkTiming(path: string, timing: unknown, problems: string[]): void {
  if (!isRecord(timing)) {
    problems.push(`${path} がオブジェクトではありません。`);
    return;
  }
  const { httpMs, inferenceMs, runs } = timing;
  if (!isFiniteNumber(httpMs) || httpMs < 0) {
    problems.push(`${path}.httpMs が 0 以上の有限の数ではありません。`);
  }
  if (!isFiniteNumber(inferenceMs) || inferenceMs < 0) {
    problems.push(`${path}.inferenceMs が 0 以上の有限の数ではありません。`);
  } else if (isFiniteNumber(httpMs) && inferenceMs > httpMs) {
    problems.push(`${path}.inferenceMs が、httpMs を超えています。`);
  }
  if (!isPositiveInteger(runs)) {
    problems.push(`${path}.runs が 1 以上の整数ではありません。`);
  }
}

/**
 * 結果と例文の対応を調べる。
 *
 * 例文ごとに、階層と選べるゲーティングの設定の組のすべてに結果が 1 件あり、
 * 結果の要求が、例文から作る要求と一致することを確かめる。例文を直して結果を作り直し忘れると、一致しなくなる。
 * 例文に無い結果も、違反とする。
 *
 * @param data 検証済みの結果。
 * @param samples 例文の一覧。
 * @returns 違反した点の説明。問題が無ければ空の配列。
 */
export function checkCorrespondence(
  data: PrecomputedData,
  samples: readonly SokutoSample[],
): string[] {
  const problems: string[] = [];
  const knownIds = new Set(samples.map((sample) => sample.id));

  for (const sample of samples) {
    for (const tier of TIER_IDS) {
      for (const mode of availableGatingModes(tier)) {
        const label = `例文 ${sample.id} の ${tier} / ${mode}`;
        const entries = data.results.filter(
          (entry) =>
            entry.sampleId === sample.id &&
            entry.request.tier === tier &&
            entry.gatingMode === mode,
        );
        if (entries.length === 0) {
          problems.push(`${label} の結果がありません。`);
        } else if (
          !isSameRequest(entries[0]!.request, buildRequest(sample, tier, mode))
        ) {
          problems.push(
            `${label} の結果が、今の例文と一致しません。結果を作り直してください。`,
          );
        }
      }
    }
  }
  for (const entry of data.results) {
    if (!knownIds.has(entry.sampleId)) {
      problems.push(
        `結果 ${entry.sampleId} の ${entry.request.tier} / ${entry.gatingMode} に、対応する例文がありません。`,
      );
    }
  }
  return problems;
}

/**
 * 要求に一致する結果を探す。
 *
 * @param data 検証済みの結果。
 * @param request 判定の要求。
 * @returns 一致した結果。無ければ `undefined`。
 */
export function findEntry(
  data: PrecomputedData,
  request: JudgeRequest,
): PrecomputedEntry | undefined {
  return data.results.find((entry) => isSameRequest(entry.request, request));
}
