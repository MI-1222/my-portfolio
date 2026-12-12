/**
 * WASM モードの実行環境の判定。
 *
 * ブラウザの値 (`navigator`、`crossOriginIsolated`) は引数で受け取り、この中では読まない。
 */

/** WASM の推論に使うスレッド数の上限。計測 (1 スレッドと 4 スレッド) の範囲に収める。 */
export const MAX_WASM_THREADS = 4;

/** スレッド数を決める入力。 */
export interface ThreadEnvironment {
  /** `crossOriginIsolated`。真のときだけ、`SharedArrayBuffer` で複数のスレッドを使える。 */
  readonly crossOriginIsolated: boolean;
  /** `navigator.hardwareConcurrency`。取れないブラウザでは `undefined`。 */
  readonly hardwareConcurrency: number | undefined;
}

/**
 * 推論に使うスレッド数を決める。
 *
 * - `crossOriginIsolated` が偽なら 1 (複数のスレッドを使えない)。
 * - 真なら、論理コア数から 1 を引いた数 (画面の処理に 1 コア残す) を、1 以上 {@link MAX_WASM_THREADS} 以下にする。
 * - 論理コア数が取れない、または有限の正の数でない場合は 1。
 *
 * @param environment 実行環境の値。
 * @returns スレッド数 (1 以上の整数)。
 */
export function chooseThreadCount(environment: ThreadEnvironment): number {
  const cores = environment.hardwareConcurrency;
  if (
    !environment.crossOriginIsolated ||
    cores === undefined ||
    !Number.isFinite(cores) ||
    cores < 1
  ) {
    return 1;
  }
  return Math.min(MAX_WASM_THREADS, Math.max(1, Math.floor(cores) - 1));
}

/** 端末の判定に使う入力。 */
export interface DeviceEnvironment {
  /** `navigator.userAgent`。 */
  readonly userAgent: string;
  /** `navigator.platform`。 */
  readonly platform: string;
  /** `navigator.maxTouchPoints`。 */
  readonly maxTouchPoints: number;
  /** `navigator.userAgentData?.mobile`。取れないブラウザでは `undefined`。 */
  readonly userAgentDataMobile: boolean | undefined;
}

/** 端末の判定結果。 */
export interface DeviceClassification {
  /** `mobile` は、スマートフォンまたはタブレットと判断した場合。 */
  readonly kind: 'desktop' | 'mobile';
  /** 判断の根拠。画面には出さず、テストと調査に使う。 */
  readonly reason: string;
}

/**
 * 端末がスマートフォンまたはタブレットかを判定する。完全な判定ではない。
 *
 * 次のいずれかなら `mobile` にする。
 * - `userAgentData.mobile` が真。
 * - User-Agent に `iPhone`、`iPad`、`iPod`、`Android` を含む。
 * - Mac を名乗り (`platform` が `MacIntel`) ながら、タッチ入力の点が 2 以上ある (iPadOS は Mac として名乗る)。
 *   タッチ入力の装置を付けた Mac も、この規則で `mobile` になる。
 * - ARM の Linux (`platform` が `Linux arm...` または `Linux aarch...`) で、タッチ入力の点が 2 以上ある
 *   (Android の「PC 版サイトを表示」)。ChromeOS (User-Agent に `CrOS`) は除く。
 *
 * それ以外は `desktop` にする。タッチ対応のノート PC (Windows など) は `desktop` である。
 *
 * @param environment 端末の値。
 * @returns 判定結果。
 */
export function classifyDevice(
  environment: DeviceEnvironment,
): DeviceClassification {
  if (environment.userAgentDataMobile === true) {
    return { kind: 'mobile', reason: 'userAgentData.mobile が真。' };
  }
  if (/iPhone|iPad|iPod|Android/i.test(environment.userAgent)) {
    return {
      kind: 'mobile',
      reason: 'User-Agent にモバイル端末の名前を含む。',
    };
  }
  if (environment.platform === 'MacIntel' && environment.maxTouchPoints >= 2) {
    return {
      kind: 'mobile',
      reason: 'Mac を名乗るが、複数のタッチ入力の点を持つ (iPadOS)。',
    };
  }
  if (
    /^Linux (arm|aarch)/i.test(environment.platform) &&
    environment.maxTouchPoints >= 2 &&
    !/CrOS/.test(environment.userAgent)
  ) {
    return {
      kind: 'mobile',
      reason:
        'ARM の Linux でタッチ入力を持つ (Android の「PC 版サイトを表示」)。',
    };
  }
  return { kind: 'desktop', reason: 'モバイル端末の特徴が無い。' };
}
