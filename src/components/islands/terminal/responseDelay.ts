/**
 * ターミナルの応答の前に置く、短い間を決める。
 * 応答が即座だと、コマンドが動いたように感じにくいため、実行の前にわずかに待つ。
 */
import type { CommandContext, CommandDefinition } from './types';
import { isCommandCancelled } from './commandWait';
import { findCommand, tokenizeInput } from './commands/commandResolver';

/** 待ち時間の範囲 (ミリ秒、両端を含む)。 */
export interface DelayRange {
  /** 最短。 */
  readonly min: number;
  /** 最長。 */
  readonly max: number;
}

/** 通常の待ち時間の範囲。 */
export const RESPONSE_DELAY_RANGE: DelayRange = { min: 80, max: 400 };

/** 動きを減らす設定 (`prefers-reduced-motion`) のときの、短い待ち時間の範囲。 */
export const REDUCED_MOTION_DELAY_RANGE: DelayRange = { min: 40, max: 80 };

/** 待ち時間を決めるときの条件。 */
export interface ResponseDelayOptions {
  /** 動きを減らす設定か。 */
  readonly reducedMotion: boolean;
  /** 0 以上 1 未満の乱数を返す関数。テストでは固定値を渡す。 */
  readonly random: () => number;
}

/**
 * コマンドの応答の前に置く待ち時間を決める。
 *
 * @param command 実行するコマンドの定義。見つからないコマンドでは `undefined` (通常の間を置く)。
 * @param options 動きを減らす設定と乱数。
 * @returns 待ち時間 (ミリ秒)。`instant` のコマンドでは 0。
 */
export function computeResponseDelay(
  command: Pick<CommandDefinition, 'instant'> | undefined,
  options: ResponseDelayOptions,
): number {
  if (command?.instant) {
    return 0;
  }
  const range = options.reducedMotion
    ? REDUCED_MOTION_DELAY_RANGE
    : RESPONSE_DELAY_RANGE;
  const span = range.max - range.min + 1;
  const offset = Math.min(Math.floor(options.random() * span), span - 1);
  return range.min + offset;
}

/**
 * 入力されたコマンドラインから、応答の前に置く待ち時間を決める。
 *
 * @param input 入力されたコマンドライン。
 * @param commands 登録されているコマンドの定義。
 * @param options 動きを減らす設定と乱数。
 * @returns 待ち時間 (ミリ秒)。
 */
export function computeResponseDelayForInput(
  input: string,
  commands: readonly CommandDefinition[],
  options: ResponseDelayOptions,
): number {
  const { commandName } = tokenizeInput(input);
  return computeResponseDelay(findCommand(commandName, commands), options);
}

/**
 * 応答の前の間を置く。待つ間は処理中の印を立て、入力を受け付けない。
 *
 * @param delayMs 待ち時間 (ミリ秒)。0 以下なら待たない。
 * @param context 処理中の印と待ちに使う、コマンドの実行コンテキスト。
 * @returns 待ち終えたら `true`。ターミナルを閉じて待ちが取り消されたら `false` (コマンドを実行しない)。
 */
export async function waitForResponse(
  delayMs: number,
  context: Pick<CommandContext, 'setBusy' | 'wait'>,
): Promise<boolean> {
  if (delayMs <= 0) {
    return true;
  }
  context.setBusy(true);
  try {
    await context.wait(delayMs);
    return true;
  } catch (error) {
    if (isCommandCancelled(error)) {
      return false;
    }
    throw error;
  } finally {
    context.setBusy(false);
  }
}
