import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { attachScrollFade } from '../../../scripts/scrollFade';

/** `ScrollRegion` の引数。 */
interface ScrollRegionProps {
  /** 枠の名前。読み上げと、キーボードで届く領域の名前に使う。 */
  readonly label: string;
  /** 枠の見た目のクラス (寸法、余白、枠線、文字)。 */
  readonly class?: string;
  /**
   * 横にあふれていなくても、常にキーボードで届く領域にし、名前を読み上げるか。
   * 縦にスクロールする枠 (高さの上限がある枠) や、枠として常に示したい表に指定する。
   * 指定しない場合は、横にあふれているあいだだけ、領域にする。
   */
  readonly alwaysFocusable?: boolean;
  /** 枠の上でポインターを押したときの処理。 */
  readonly onPointerDown?: (event: PointerEvent) => void;
  /** 枠からポインターが外れたときの処理。 */
  readonly onPointerLeave?: (event: PointerEvent) => void;
  /** 枠の中身。 */
  readonly children: ComponentChildren;
}

/**
 * 横にスクロールする枠。表や、折り返さない文字列を包む。
 *
 * - 続きがある端を薄れさせ、枠の下に「横にスクロールできます」の案内を出す。
 *   どちらも、実際に横にあふれているあいだだけ現れる。
 * - あふれているあいだは、キーボードで届いてスクロールできる領域 (`role="region"`) にする。
 *
 * 薄れは `mask-image` で作るため、枠の外側に描くものは切り取られる。フォーカスの輪郭線は内側に描く。
 *
 * @returns 枠と案内を並べた JSX 要素。
 */
export function ScrollRegion({
  label,
  class: extraClass = '',
  alwaysFocusable = false,
  onPointerDown,
  onPointerLeave,
  children,
}: ScrollRegionProps): JSX.Element {
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    return attachScrollFade(frame, label, { keepRegion: alwaysFocusable });
  }, [label, alwaysFocusable]);

  return (
    <div class="min-w-0">
      <div
        ref={frameRef}
        class={`peer scroll-fade-x overflow-x-auto focus-visible:-outline-offset-2 ${extraClass}`}
        onPointerDown={onPointerDown}
        onPointerLeave={onPointerLeave}
        role={alwaysFocusable ? 'region' : undefined}
        aria-label={alwaysFocusable ? label : undefined}
        tabindex={alwaysFocusable ? 0 : undefined}
      >
        {children}
      </div>
      <p
        class="mt-1 hidden font-sans text-xs text-text-muted peer-data-[fade-end=true]:block peer-data-[fade-start=true]:block"
        aria-hidden="true"
      >
        {'← 横にスクロールできます'}
      </p>
    </div>
  );
}
