/**
 * sokuto の判定 (`POST /v1/systemone`) の入出力と、Playground が扱う型。
 *
 * 応答の形は、sokuto の API の仕様 (`docs/api/systemone.md`) に合わせる。
 * 項目名は応答の JSON のとおり (`snake_case`) にし、変換せずに扱う。
 */

/** モデルの階層。Tier 1 は 130M、Tier 2 は 310M のエンコーダ。 */
export type Tier = 'tier1' | 'tier2';

/** 判定の閾値 (ゲーティング) の設定の選び方。`default` はサーバーの既定値、`tuned` は調整後の値。 */
export type GatingMode = 'default' | 'tuned';

/** 質問の種類。 */
export type QuestionType = 'choice' | 'score' | 'noul';

/** ゲーティングの経路。 */
export type GatingRoute = 'auto_execute' | 'confirm_or_escalate' | 'fallback';

/** 候補選択の質問。`criteria` は、候補の識別子から説明文への対応。 */
export interface ChoiceQuestion {
  readonly type: 'choice';
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string>>;
}

/** 順序尺度の質問。`criteria` は、低い段階から高い段階へ並べた説明文。 */
export interface ScoreQuestion {
  readonly type: 'score';
  readonly instructions: string;
  readonly criteria: readonly string[];
}

/** 真偽確率の質問。 */
export interface NoulQuestion {
  readonly type: 'noul';
  readonly instructions: string;
}

/** 質問。 */
export type SokutoQuestion = ChoiceQuestion | ScoreQuestion | NoulQuestion;

/** 質問の ID から質問への対応。 */
export type SokutoQuestions = Readonly<Record<string, SokutoQuestion>>;

/**
 * サーバーの既定値を部分的に置き換えるゲーティングの設定。
 * 省略した項目は、サーバーの既定値になる。
 */
export interface GatingOverride {
  /** 正規化自由エネルギーの閾値。超えた Choice の回答は、OOD として `fallback` になる。 */
  readonly energy_threshold?: number;
  /** OOD の判定を有効にするか。 */
  readonly ood_enabled?: boolean;
}

/**
 * 判定の要求。事前計算、ライブ推論、WASM のエンジンが共通で受け取る。
 * `gating` を省略すると、サーバーの既定値で判定する。
 */
export interface JudgeRequest {
  readonly tier: Tier;
  readonly state: string;
  readonly questions: SokutoQuestions;
  readonly gating?: GatingOverride;
}

/** 上位の候補。 */
export interface TopCandidate {
  readonly candidate: string;
  readonly probability: number;
}

/** 回答 1 つ分のゲーティングの詳細。 */
export interface GatingDetail {
  readonly route: GatingRoute;
  readonly confidence: number;
  readonly entropy?: number;
  readonly margin?: number;
  /** 正規化自由エネルギー。Choice の回答だけに付く。 */
  readonly energy?: number;
  readonly is_ood: boolean;
  readonly reason: string;
  readonly escalation?: {
    readonly top_candidates: readonly TopCandidate[];
    readonly margin?: number;
    readonly uncertainty_reason: string;
  };
}

/** Choice の回答。 */
export interface ChoiceAnswer {
  readonly type: 'choice';
  readonly choice: string;
  readonly probabilities: Readonly<Record<string, number>>;
  readonly confidence: number;
  readonly gating?: GatingDetail;
}

/** Score の回答。`probabilities` と `legend` の鍵は、段階の添字 (`"0"`, `"1"`, ...)。 */
export interface ScoreAnswer {
  readonly type: 'score';
  readonly score: number;
  readonly legend: Readonly<Record<string, string>>;
  readonly probabilities: Readonly<Record<string, number>>;
  readonly confidence: number;
  readonly gating?: GatingDetail;
}

/** Noul の回答。`noul` は、言明が真である確率。 */
export interface NoulAnswer {
  readonly type: 'noul';
  readonly noul: number;
  readonly confidence?: number;
  readonly gating?: GatingDetail;
}

/** 回答。 */
export type SokutoAnswer = ChoiceAnswer | ScoreAnswer | NoulAnswer;

/** 全体のルーティングの集計。 */
export interface RoutingSummary {
  readonly aggregate_route: GatingRoute;
  readonly auto_execute_count: number;
  readonly confirm_count: number;
  readonly fallback_count: number;
  readonly escalation_needed: boolean;
}

/** 判定の応答。 */
export interface SystemOneResponse {
  readonly model: string;
  readonly answers: Readonly<Record<string, SokutoAnswer>>;
  readonly usage: {
    readonly input_tokens: number;
    readonly output_tokens: number;
  };
  readonly routing?: RoutingSummary;
}

/** サーバーの中で測った時間。応答には含まれないため、サーバーの指標から求める。 */
export interface ServerTiming {
  /** HTTP の処理の時間 (ミリ秒)。JSON の読み取り、前処理、推論、応答の組み立てを含む。 */
  readonly httpMs: number;
  /** 推論の処理の時間 (ミリ秒)。トークナイズ、ONNX の実行、後処理、ゲーティングを含む。 */
  readonly inferenceMs: number;
  /** 中央値を求めた測定の回数。 */
  readonly runs: number;
}

/** ブラウザの WASM で推論したときの、段階ごとの時間 (ミリ秒)。 */
export interface PhaseTiming {
  /** 前処理 (トークナイズと入力の組み立て)。 */
  readonly prepareMs: number;
  /** モデルの forward。質問の数だけ繰り返した合計。 */
  readonly forwardMs: number;
  /** 後処理 (確率の算出とゲーティング)。 */
  readonly finishMs: number;
}

/** エンジンが返す判定の結果。 */
export interface JudgeResult {
  readonly response: SystemOneResponse;
  /** サーバーの中の時間。測っていないエンジンでは `null`。 */
  readonly timing: ServerTiming | null;
  /** 段階ごとの時間。ブラウザの WASM のエンジンだけが付ける。 */
  readonly phases?: PhaseTiming;
}

/** 例文の分類。想定内、境界、想定外。 */
export type SampleKind = 'in-scope' | 'boundary' | 'out-of-scope';

/**
 * 例文の質問 1 つ分の、想定する答え。正解データではなく、結果を読むための目安である。
 * 想定の根拠は、例文の設計と、文と質問だけを見て独立に答えた複数の注釈の一致である。
 */
export type ExpectedAnswer =
  /**
   * 候補のうち、妥当とみなすもの。`best` は最も妥当なもの。
   * `hedge` が真なら、迷うべき入力として、高確信 (経路が `auto_execute`) で答えないことを想定する。
   * `hedge` は Choice 専用で、真のときは `best` を使わない (Score などは、従来の範囲の比較のまま)。
   */
  | {
      readonly kind: 'choice';
      readonly acceptable: readonly string[];
      readonly best?: string;
      readonly hedge?: boolean;
    }
  /** どの候補にも当てはまらない。モデルが候補を選ばず、経路が `fallback` になることを想定する。 */
  | { readonly kind: 'no-fit' }
  /** 妥当とみなす段階の範囲 (添字、両端を含む)。 */
  | { readonly kind: 'score'; readonly min: number; readonly max: number }
  /** State の記述から決められない。注釈が割れた場合や、State に根拠が無い場合。 */
  | { readonly kind: 'undetermined'; readonly reason: string };

/** 判定を試す例文。`state` と `questions` が、そのまま要求の本文になる。 */
export interface SokutoSample {
  /** 例文の ID。小文字の英数字とハイフン。 */
  readonly id: string;
  readonly kind: SampleKind;
  /** 一覧に出す題。 */
  readonly title: string;
  /** この例文で見てほしい点。 */
  readonly note: string;
  readonly state: string;
  readonly questions: SokutoQuestions;
  /** 質問の ID ごとの、想定する答え。想定を載せない質問は省く。 */
  readonly expected?: Readonly<Record<string, ExpectedAnswer>>;
}

/** 事前計算を行った環境の記録。 */
export interface PrecomputedMeta {
  readonly sokuto: {
    /** `sokuto-server` の版。 */
    readonly version: string;
    /** ビルドしたソースのコミットの ID。 */
    readonly commit: string;
  };
  /** 前処理の基準時刻 (`SOKUTO_REFERENCE_TIME`)。RFC 3339 の UTC。 */
  readonly referenceTime: string;
  readonly machine: {
    readonly chip: string;
    readonly os: string;
    readonly arch: string;
  };
  readonly server: {
    readonly poolSize: number;
    readonly intraThreads: number;
    readonly interThreads: number;
  };
  /** 階層ごとのモデルの記録。 */
  readonly models: Readonly<
    Record<
      Tier,
      {
        readonly name: string;
        readonly precision: 'FP32';
        /** `model.onnx` の SHA-256 (小文字の 16 進数 64 文字)。 */
        readonly sha256: string;
      }
    >
  >;
}

/** 事前計算した結果 1 件。例文、階層、ゲーティングの設定の組に 1 件ある。 */
export interface PrecomputedEntry {
  readonly sampleId: string;
  readonly gatingMode: GatingMode;
  /** サーバーへ送った要求。`gatingMode` と `sampleId` から作る要求と一致する。 */
  readonly request: JudgeRequest;
  readonly response: SystemOneResponse;
  readonly timing: ServerTiming;
}

/** 事前計算の結果の全体。 */
export interface PrecomputedData {
  readonly schemaVersion: 1;
  readonly meta: PrecomputedMeta;
  readonly results: readonly PrecomputedEntry[];
}
