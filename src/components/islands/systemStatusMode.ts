/**
 * ヘッダーのシステムステータスのバッジ (`SystemStatus.tsx`) の表示モードを扱う純粋なロジック。
 * DOM と Preact に依存しないため、`node:test` で直接検査できる。
 */

/** 表示モードの一覧。クリックのたびに先頭から順に循環する。 */
export const STATUS_MODES = ['nominal', 'active', 'latency'] as const;

/** バッジの表示モード。 */
export type StatusMode = (typeof STATUS_MODES)[number];

/** 最初に表示するモード。 */
export const INITIAL_STATUS_MODE: StatusMode = 'nominal';

/**
 * クリックで次に表示するモードを返す。最後のモードの次は先頭へ戻る。
 *
 * @param mode 現在の表示モード。
 * @returns 次の表示モード。
 */
export function getNextStatusMode(mode: StatusMode): StatusMode {
  const index = STATUS_MODES.indexOf(mode);
  return STATUS_MODES[(index + 1) % STATUS_MODES.length];
}

/**
 * 表示モードに応じたバッジの文字を返す。
 *
 * @param mode 表示モード。
 * @param latencyMs 擬似の応答時間 (ミリ秒)。`latency` のモードでだけ使う。
 * @param isHydrated ハイドレーションが済んだか。済む前は、サーバーの描画と揃えるため、モードによらず `SYS: NOMINAL` を返す。
 * @returns バッジに表示する文字。
 */
export function getStatusText(
  mode: StatusMode,
  latencyMs: number,
  isHydrated: boolean,
): string {
  if (!isHydrated) {
    return 'SYS: NOMINAL';
  }
  switch (mode) {
    case 'nominal':
      return 'SYS: NOMINAL';
    case 'active':
      return 'SYS: ACTIVE';
    case 'latency':
      return `LATENCY: ${latencyMs}ms`;
  }
}
