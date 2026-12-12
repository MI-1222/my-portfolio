/**
 * Playground の画面に出す値を、応答から作る関数群。DOM に触れない。
 */
import type { LiveState } from './liveApi';
import type { WasmRuntimeProgress } from './wasmRuntime';
import type {
  GatingRoute,
  PhaseTiming,
  ServerTiming,
  SokutoAnswer,
  SokutoQuestion,
  Tier,
} from './types';

/** ゲーティングの経路の表示。 */
export const ROUTE_INFO: Readonly<
  Record<GatingRoute, { readonly label: string; readonly description: string }>
> = {
  auto_execute: {
    label: '自動実行',
    description: '確信度が高く、判定をそのまま使える。',
  },
  confirm_or_escalate: {
    label: '確認・二次検証',
    description: '確信度が中ほどで、確認か二次検証を挟む。',
  },
  fallback: {
    label: 'フォールバック',
    description: '判定を採用せず、別の手段に回す。',
  },
};

/** 階層の表示名。 */
export const TIER_LABELS: Readonly<Record<Tier, string>> = {
  tier1: 'Tier 1 (130M)',
  tier2: 'Tier 2 (310M)',
};

/** 確率の棒グラフの 1 行。 */
export interface ProbabilityRow {
  /** 候補の識別子、または段階の添字。 */
  readonly key: string;
  /** 候補や段階の説明文。無ければ空。 */
  readonly caption: string;
  /** 確率 (0 以上 1 以下)。 */
  readonly probability: number;
  /** 確率が最大の行か。同率なら、並びの早い行だけ。 */
  readonly isTop: boolean;
}

/**
 * 確率を百分率の文字列にする。小数第 1 位まで。
 *
 * @param probability 確率 (0 以上 1 以下)。
 * @returns `74.1%` の形。
 */
export function formatPercent(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`;
}

/**
 * 回答から、確率の棒グラフの行を作る。
 *
 * - Choice は、確率の高い順に並べる。同率は、候補の元の並びを保つ。
 * - Score は、段階の順 (添字の昇順) に並べる。
 * - Noul は、候補ごとの確率を持たないため、空の配列。
 *
 * @param question 回答に対応する質問。
 * @param answer 回答。種類は質問と一致していること。
 * @returns 棒グラフの行。
 */
export function probabilityRows(
  question: SokutoQuestion,
  answer: SokutoAnswer,
): ProbabilityRow[] {
  if (question.type === 'choice' && answer.type === 'choice') {
    const keys = Object.keys(question.criteria);
    const ordered = keys
      .map((key, index) => ({
        key,
        index,
        probability: answer.probabilities[key] ?? 0,
      }))
      .sort(
        (left, right) =>
          right.probability - left.probability || left.index - right.index,
      );
    return ordered.map(({ key, probability }, position) => ({
      key,
      caption: question.criteria[key] ?? '',
      probability,
      isTop: position === 0,
    }));
  }
  if (question.type === 'score' && answer.type === 'score') {
    const rows = question.criteria.map((caption, index) => ({
      key: String(index),
      caption,
      probability: answer.probabilities[String(index)] ?? 0,
    }));
    const top = rows.reduce(
      (best, row, index) =>
        row.probability > (rows[best]?.probability ?? -1) ? index : best,
      0,
    );
    return rows.map((row, index) => ({ ...row, isTop: index === top }));
  }
  return [];
}

/**
 * 回答の要点を 1 行の文にする。
 *
 * - Choice: `採択: <候補>`
 * - Score: `期待値<値>(0〜<最大の添字>)`。値は小数第 2 位まで。
 * - Noul: `真である確率<百分率>`
 *
 * @param question 回答に対応する質問。
 * @param answer 回答。
 * @returns 要点の文。
 */
export function summarizeAnswer(
  question: SokutoQuestion,
  answer: SokutoAnswer,
): string {
  if (answer.type === 'choice') {
    return `採択: ${answer.choice}`;
  }
  if (answer.type === 'score') {
    const last = question.type === 'score' ? question.criteria.length - 1 : 0;
    return `期待値${answer.score.toFixed(2)}(0〜${last})`;
  }
  return `真である確率${formatPercent(answer.noul)}`;
}

/**
 * サーバー内の時間を表示用の文にする。
 *
 * @param timing サーバー内の時間。測っていなければ `null`。
 * @returns `HTTP 37.2 ms (うち推論37.1 ms)` の形。`null` なら `未計測`。
 */
export function formatTiming(timing: ServerTiming | null): string {
  if (timing === null) {
    return '未計測';
  }
  return `HTTP ${timing.httpMs.toFixed(1)} ms (うち推論${timing.inferenceMs.toFixed(1)} ms)`;
}

/**
 * バイト数を、2 進接頭辞 (KiB、MiB、GiB) の表示用の文にする。
 *
 * @param bytes バイト数 (0 以上)。
 * @returns `512.1 MiB` の形。1 KiB 未満は `999 B`、1 GiB 以上は小数 2 桁。
 */
export function formatBytes(bytes: number): string {
  const KIB = 1024;
  if (bytes < KIB) {
    return `${bytes} B`;
  }
  // 丸めた結果が 1024 に届く値は、次の単位で示す (`1024.0 KiB` と書かない)。
  const kib = bytes / KIB;
  if (Number(kib.toFixed(1)) < KIB) {
    return `${kib.toFixed(1)} KiB`;
  }
  const mib = kib / KIB;
  if (Number(mib.toFixed(1)) < KIB) {
    return `${mib.toFixed(1)} MiB`;
  }
  return `${(mib / KIB).toFixed(2)} GiB`;
}

/** WASM モードの準備の進捗の表示。 */
export interface WasmProgressView {
  /** いま行っていることを示す文。 */
  readonly label: string;
  /** 進み具合 (0 以上 1 以下)。割合で示せない段階では `undefined`。 */
  readonly ratio: number | undefined;
  /** 受け取った量の文。示せない段階では `undefined`。 */
  readonly detail: string | undefined;
}

/**
 * WASM モードの準備の進捗を、表示用の値にする。
 *
 * @param progress 準備の最新の進捗。通知がまだ無ければ `undefined`。
 * @returns 文と、進み具合。割合は、ダウンロードと検証のときだけ持つ。
 */
export function describeWasmProgress(
  progress: WasmRuntimeProgress | undefined,
): WasmProgressView {
  if (progress === undefined) {
    return {
      label: '準備を始めています。',
      ratio: undefined,
      detail: undefined,
    };
  }
  switch (progress.phase) {
    case 'manifest':
      return {
        label: '配布物の情報 (マニフェスト) を確認しています。',
        ratio: undefined,
        detail: undefined,
      };
    case 'libraries':
      return {
        label: '推論のライブラリを読み込んでいます。',
        ratio: undefined,
        detail: undefined,
      };
    case 'session':
      return {
        label: '推論のセッションを作っています。',
        ratio: undefined,
        detail: undefined,
      };
    case 'download':
    case 'verify': {
      const label =
        progress.phase === 'download'
          ? 'モデルを取得しています。'
          : 'モデルの SHA-256 を検証しています。';
      const { loadedBytes, totalBytes } = progress;
      if (
        loadedBytes === undefined ||
        totalBytes === undefined ||
        !Number.isFinite(loadedBytes) ||
        !Number.isFinite(totalBytes) ||
        totalBytes <= 0
      ) {
        return { label, ratio: undefined, detail: undefined };
      }
      return {
        label,
        ratio: Math.min(1, Math.max(0, loadedBytes / totalBytes)),
        detail: `${formatBytes(Math.max(0, loadedBytes))} / ${formatBytes(totalBytes)}`,
      };
    }
  }
}

/**
 * ブラウザの WASM で推論したときの、段階ごとの時間を表示用の文にする。
 *
 * @param phases 段階ごとの時間。測っていなければ `undefined`。
 * @returns `前処理 12.3 ms / 推論 456.8 ms / 後処理 1.2 ms` の形。`undefined` なら `未計測`。
 */
export function formatPhaseTiming(phases: PhaseTiming | undefined): string {
  if (phases === undefined) {
    return '未計測';
  }
  return `前処理 ${phases.prepareMs.toFixed(1)} ms / 推論 ${phases.forwardMs.toFixed(1)} ms / 後処理 ${phases.finishMs.toFixed(1)} ms`;
}

/** ライブ推論の状態の表示。`tone` は、色の系統を選ぶ。 */
export const LIVE_STATE_INFO: Readonly<
  Record<
    LiveState,
    {
      readonly label: string;
      readonly description: string;
      readonly tone: 'neutral' | 'progress' | 'ok' | 'warn';
    }
  >
> = {
  stopped: {
    label: '停止中',
    description:
      '判定のサーバーは停止しています。「実行の準備」を押すと起動します。',
    tone: 'neutral',
  },
  starting: {
    label: '起動中',
    description: 'サーバーを起動しています。1分ほどかかることがあります。',
    tone: 'progress',
  },
  ready: {
    label: '準備完了',
    description: '判定を実行できます。',
    tone: 'ok',
  },
  restarting: {
    label: '再起動中',
    description:
      'サーバーが再起動しています。準備完了になるまで、判定は実行できません。',
    tone: 'progress',
  },
  limit: {
    label: '上限に達した',
    description:
      '判定の回数の上限に達しました。事前計算の結果は、引き続き見られます。',
    tone: 'warn',
  },
  paused: {
    label: '一時停止中',
    description:
      'ライブ推論は一時停止中です。事前計算の結果は、引き続き見られます。',
    tone: 'warn',
  },
};
