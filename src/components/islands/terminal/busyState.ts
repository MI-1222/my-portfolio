import type { CommandContext } from './types';

/** 処理中の印を持つ入れ物。Preact の `useRef` の戻り値をそのまま渡せる。 */
export interface BusyRef {
  /** 処理中か。 */
  current: boolean;
}

/**
 * コマンドに渡す、処理中の印の読み書き (`setBusy` / `isBusy`) を作る。
 *
 * 値は `busyRef` に持ち、`isBusy` は呼ばれた時点の値を返す。フックの状態の値を閉じ込めると、
 * コンテキストを作った描画の時点の値に固定され、待ちの途中のコマンドは古い値を読む。
 *
 * @param busyRef 処理中の印を持つ入れ物。
 * @param onChange 印を変えたときに呼ぶ関数。画面の再描画のため、フックの状態の更新を渡す。
 * @returns コマンドのコンテキストの `setBusy` と `isBusy`。
 */
export function createBusyAccessors(
  busyRef: BusyRef,
  onChange: (_busy: boolean) => void,
): Pick<CommandContext, 'setBusy' | 'isBusy'> {
  return {
    setBusy: (busy) => {
      busyRef.current = busy;
      onChange(busy);
    },
    isBusy: () => busyRef.current,
  };
}
