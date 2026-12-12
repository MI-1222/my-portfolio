/**
 * 判定のエンジンの共通の形。
 *
 * 画面は、エンジンの `judge(request)` だけを呼ぶ。事前計算の結果を引くエンジン、
 * Cloud Run 上の `sokuto-server` を呼ぶエンジン、ブラウザの WASM で推論するエンジンは、
 * どれも同じ形で差し込める。
 */
import type { JudgeRequest, JudgeResult } from './types';

/** 判定のエンジン。 */
export interface SokutoEngine {
  /** エンジンの識別子。画面に、どのエンジンの結果かを示すのに使う。 */
  readonly id: string;
  /**
   * 要求を判定する。
   *
   * @param request 判定の要求。
   * @returns 応答と、サーバー内の時間 (測っていなければ `null`)。
   * @throws {NotPrecomputedError} 事前計算のエンジンに、要求に対応する結果が無い場合。
   */
  judge(request: JudgeRequest): Promise<JudgeResult>;
}

/** 事前計算のエンジンに、要求に対応する結果が無いことを表す例外。 */
export class NotPrecomputedError extends Error {
  constructor() {
    super('この入力に対応する事前計算の結果がありません。');
    this.name = 'NotPrecomputedError';
  }
}
