import { useCallback, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

/** {@link useOpenState} が返す、開閉の状態。 */
export interface OpenState {
  /** 開いているか。描画に使う。 */
  isOpen: boolean;
  /** 開閉の最新の値。`window` のキーの購読は、この値で判定する。 */
  isOpenRef: RefObject<boolean>;
  /** 開閉を切り替える。 */
  setOpen: (nextOpen: boolean) => void;
}

/**
 * オーバーレイの開閉の状態。state と参照を同時に更新する。
 *
 * 購読を `isOpen` で登録し直すと、再描画の後の `useEffect` が走るまで古い値が残り、直後のキーを取りこぼすため、
 * 購読は参照の値で判定する。
 *
 * @returns 開閉の状態。最初は閉じている。
 */
export function useOpenState(): OpenState {
  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);

  const setOpen = useCallback((nextOpen: boolean): void => {
    isOpenRef.current = nextOpen;
    setIsOpen(nextOpen);
  }, []);

  return { isOpen, isOpenRef, setOpen };
}
