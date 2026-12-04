/**
 * 攻撃者のパネルのうち、API を呼べる者の攻撃の結果を、集計して判定する純粋関数。
 *
 * セッションを動かす処理 (`apiScenarios.ts`) から切り離し、SDK の呼び出しの結果だけを入力に取る。
 * 判定は、観測から言える範囲に絞る。観測できなかったことを、止めた根拠にしない。
 */
import type { VaultSdk } from './vaultSdk';

/** 呼び出しが成功したことを表す、失敗の識別子の代わりの値。 */
export const SUCCEEDED = 'succeeded';

/** 失敗した層。 */
export type FailureSource =
  /** Wasm が状態コードで拒否した (`VaultError`。SDK の内部の不整合を除く)。 */
  | 'wasm'
  /** SDK の JS が拒否した (`SessionWorkerError`、`VaultLoadError`、`VaultError` の `internalError`)。 */
  | 'sdk'
  /** SDK のエラーではない。想定外の失敗。 */
  | 'other';

/** 分類した失敗。 */
export interface ClassifiedFailure {
  /** 失敗の識別子。SDK のエラーでない場合は `unexpected`。 */
  readonly code: string;
  /** SDK の固定の文、または例外のメッセージ。 */
  readonly message: string;
  /** 失敗した層。 */
  readonly source: FailureSource;
}

/**
 * 失敗を、識別子と、拒否した層に分ける。
 *
 * `VaultError` は Wasm の状態コードを写したもので、Wasm が拒否したとみなす。
 * ただし `internalError` は、SDK が取り決めの不整合を検知したときのエラーのため、SDK の JS とする。
 * `SessionWorkerError` と `VaultLoadError` は、Worker と取得の失敗で、SDK の JS とする。
 *
 * @param sdk 読み込んだ SDK。
 * @param error 捕捉した失敗。
 * @returns 分類した失敗。
 */
export function classifyFailure(
  sdk: Pick<VaultSdk, 'VaultError' | 'SessionWorkerError' | 'VaultLoadError'>,
  error: unknown,
): ClassifiedFailure {
  if (error instanceof sdk.VaultError) {
    return {
      code: error.code,
      message: error.message,
      source: error.code === 'internalError' ? 'sdk' : 'wasm',
    };
  }
  if (
    error instanceof sdk.SessionWorkerError ||
    error instanceof sdk.VaultLoadError
  ) {
    return { code: error.code, message: error.message, source: 'sdk' };
  }
  return {
    code: 'unexpected',
    message:
      error instanceof Error ? error.message : '予期しない失敗が起きました。',
    source: 'other',
  };
}

/** 標本の要約。 */
export interface SampleSummary {
  /** 標本の数。 */
  readonly count: number;
  readonly min: number;
  /** 中央値。標本が偶数個のときは、中央の 2 つの平均。 */
  readonly median: number;
  readonly max: number;
}

/**
 * 標本を、最小値、中央値、最大値に要約する。
 *
 * @param samples 標本。順序は問わない。引数は変更しない。
 * @returns 要約。標本が空の場合は `undefined`。
 */
export function summarizeSamples(
  samples: readonly number[],
): SampleSummary | undefined {
  if (samples.length === 0) {
    return undefined;
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    count: sorted.length,
    min: sorted[0],
    median,
    max: sorted[sorted.length - 1],
  };
}

/** 失敗した 1 回の試行。 */
export interface FailedAttempt {
  /** 失敗の識別子。成功した場合は {@link SUCCEEDED}。 */
  readonly code: string;
  /** 失敗の文。成功した場合は空文字列。 */
  readonly message: string;
  /** 呼び出しから決着までの時間 (ミリ秒)。 */
  readonly elapsedMs: number;
}

/** 失敗の種類 1 つ分の試行。 */
export interface FailureKind {
  /** 種類の識別子。 */
  readonly id: string;
  /** 表示名。 */
  readonly label: string;
  /** 試した順の試行。 */
  readonly attempts: readonly FailedAttempt[];
}

/** 失敗の一様性の判定。 */
export interface UniformityJudgement {
  /**
   * 全種類の全試行が、1 つの識別子と 1 つの文で失敗したか。
   * 種類が無い、試行が無い種類がある、成功した試行がある場合は偽。
   */
  readonly uniform: boolean;
  /** 現れた識別子 (重複なし、辞書順)。 */
  readonly codes: readonly string[];
  /** 現れた失敗の文 (重複なし、辞書順)。 */
  readonly messages: readonly string[];
}

/**
 * 失敗の識別子と文が、種類によらず 1 つに揃っているかを調べる。
 *
 * @param kinds 失敗の種類ごとの試行。
 * @returns 一様性の判定。
 */
export function judgeUniformity(
  kinds: readonly FailureKind[],
): UniformityJudgement {
  const attempts = kinds.flatMap((kind) => kind.attempts);
  const codes = [...new Set(attempts.map((attempt) => attempt.code))].sort();
  const messages = [
    ...new Set(attempts.map((attempt) => attempt.message)),
  ].sort();
  const uniform =
    kinds.length > 0 &&
    kinds.every((kind) => kind.attempts.length > 0) &&
    codes.length === 1 &&
    codes[0] !== SUCCEEDED &&
    messages.length === 1;
  return { uniform, codes, messages };
}

/** 時間差を判定する中央値の比の閾値。これ以上なら、時間差を観測したとする。 */
export const TIME_DIFFERENCE_RATIO = 2;

/**
 * 時間の計測の下限 (ミリ秒)。比を求めるときに、分子と分母の中央値の下限に使う。
 * 時計の粒度 (cross-origin isolated での 5 マイクロ秒) より小さい中央値で、比が過大にならないようにする。
 */
export const TIMER_RESOLUTION_MS = 0.005;

/** 種類ごとの所要時間の中央値。 */
export interface KindMedian {
  readonly id: string;
  readonly label: string;
  readonly medianMs: number;
}

/** 失敗までの所要時間の差の判定。 */
export interface TimeDifference {
  /**
   * `differs`: 最も遅い種類の中央値が、最も速い種類の {@link TIME_DIFFERENCE_RATIO} 倍以上。
   * `undetermined`: それ未満、または比べられる種類が 2 つ未満。差が無いことは意味しない。
   */
  readonly verdict: 'differs' | 'undetermined';
  /** 中央値が最も小さい種類。比べられる種類が無い場合は `undefined`。 */
  readonly fastest: KindMedian | undefined;
  /** 中央値が最も大きい種類。比べられる種類が無い場合は `undefined`。 */
  readonly slowest: KindMedian | undefined;
  /** 最も遅い中央値を、最も速い中央値で割った比。比べられる種類が 2 つ未満の場合は `undefined`。 */
  readonly ratio: number | undefined;
}

/**
 * 失敗の種類ごとの所要時間の中央値を比べ、時間差を観測したかを調べる。
 *
 * 試行が無い種類は比べない。比は、両方の中央値に {@link TIMER_RESOLUTION_MS} の下限を適用して求める。
 * 同じ中央値の種類が複数ある場合、`fastest` と `slowest` は、先に現れた種類を選ぶ。
 *
 * @param kinds 失敗の種類ごとの試行。
 * @param threshold 時間差とみなす中央値の比。省略すると {@link TIME_DIFFERENCE_RATIO}。
 * @returns 時間差の判定。
 */
export function judgeTimeDifference(
  kinds: readonly FailureKind[],
  threshold: number = TIME_DIFFERENCE_RATIO,
): TimeDifference {
  const medians: KindMedian[] = [];
  for (const kind of kinds) {
    const summary = summarizeSamples(
      kind.attempts.map((attempt) => attempt.elapsedMs),
    );
    if (summary !== undefined) {
      medians.push({
        id: kind.id,
        label: kind.label,
        medianMs: summary.median,
      });
    }
  }
  if (medians.length === 0) {
    return {
      verdict: 'undetermined',
      fastest: undefined,
      slowest: undefined,
      ratio: undefined,
    };
  }
  // 同じ中央値なら、先に現れた種類を残すため、厳密に小さい (大きい) 場合だけ置き換える。
  let fastest = medians[0];
  let slowest = medians[0];
  for (const median of medians) {
    if (median.medianMs < fastest.medianMs) {
      fastest = median;
    }
    if (median.medianMs > slowest.medianMs) {
      slowest = median;
    }
  }
  if (medians.length < 2) {
    return { verdict: 'undetermined', fastest, slowest, ratio: undefined };
  }
  const ratio =
    Math.max(slowest.medianMs, TIMER_RESOLUTION_MS) /
    Math.max(fastest.medianMs, TIMER_RESOLUTION_MS);
  return {
    verdict: ratio >= threshold ? 'differs' : 'undetermined',
    fastest,
    slowest,
    ratio,
  };
}

/** 手順の 1 つ。 */
export interface ProbeStep {
  /** 手順の区分 (例: 「施錠中」)。 */
  readonly stage: string;
  /** 呼び出しの名前。 */
  readonly operation: string;
  /** 期待する結果。`rejected` は拒否されるべき呼び出し、`accepted` は成功するべき呼び出し。 */
  readonly expect: 'rejected' | 'accepted';
  /** 結果の識別子。成功した場合は {@link SUCCEEDED}。 */
  readonly code: string;
  /** 拒否した層。成功した場合は `undefined`。 */
  readonly source: FailureSource | undefined;
  /** 手順の起点からの経過時間 (ミリ秒)。起点が無い手順では `undefined`。 */
  readonly elapsedMs?: number;
}

/** 手順の列の判定。 */
export interface ProbeJudgement {
  /**
   * `blocked`: 拒否されるべき呼び出しがすべて拒否され、成功するべき呼び出しがすべて成功した。
   * `notBlocked`: 拒否されるべき呼び出しが、1 つでも成功した。
   * `undetermined`: 上のいずれでもない (手順が空、成功するべき呼び出しの失敗、SDK のエラーでない失敗)。
   */
  readonly verdict: 'blocked' | 'notBlocked' | 'undetermined';
  /** 拒否した層 (重複なし。現れた順)。 */
  readonly layers: readonly FailureSource[];
}

/**
 * 手順の列の結果から、攻撃を止めたかを判定する。
 *
 * 拒否されるべき呼び出しが成功した場合は、他の手順の結果によらず `notBlocked` とする。
 *
 * @param steps 手順の列。
 * @returns 判定。
 */
export function judgeProbe(steps: readonly ProbeStep[]): ProbeJudgement {
  const rejected = steps.filter((step) => step.expect === 'rejected');
  const accepted = steps.filter((step) => step.expect === 'accepted');
  const layers: FailureSource[] = [];
  for (const step of rejected) {
    if (step.source !== undefined && !layers.includes(step.source)) {
      layers.push(step.source);
    }
  }
  if (rejected.some((step) => step.code === SUCCEEDED)) {
    return { verdict: 'notBlocked', layers };
  }
  const settled =
    rejected.length > 0 &&
    rejected.every((step) => step.source === 'wasm' || step.source === 'sdk') &&
    accepted.every((step) => step.code === SUCCEEDED);
  return { verdict: settled ? 'blocked' : 'undetermined', layers };
}
