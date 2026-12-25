import type { ComponentChildren, JSX } from 'preact';
import { useState } from 'preact/hooks';
import { SECONDARY_BUTTON_CLASS } from './panelStyles';

interface MobileDisclosureProps {
  /** 畳む中身の `id`。開閉のボタンの `aria-controls` が指す。 */
  readonly id: string;
  /** 畳んでいても読める、中身の要約。パネルの現在の状態などを書く。 */
  readonly summary: ComponentChildren;
  /** ボタンの文言。開閉は `aria-expanded` と矢印で示すため、開閉で変えない。 */
  readonly label: string;
  /** 畳む中身。 */
  readonly children: ComponentChildren;
}

/**
 * 幅 1024px (`lg`) 未満で、中身を畳む部品。初期は閉じる。
 *
 * 狭い画面では、操作 (解錠や攻撃) と、その結果を示すパネルが縦に長く並び、操作と結果が離れる。
 * 補助のパネルを畳み、要約だけを見せて、必要なときに開けるようにする。
 * 幅 1024px 以上は、従来どおり常に開いて出し、開閉のボタンと要約は出さない。
 * 幅だけで切り替えるため、JS で画面の幅を測らず、最初の描画のちらつきも無い。
 *
 * @returns 要約、開閉のボタン、中身を並べた JSX 要素。
 */
export function MobileDisclosure({
  id,
  summary,
  label,
  children,
}: MobileDisclosureProps): JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-2 lg:hidden">
        <span class="min-w-0 font-sans text-xs text-text-secondary">
          {summary}
        </span>
        <button
          type="button"
          class={SECONDARY_BUTTON_CLASS}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((previous) => !previous)}
        >
          {label}
          <span
            aria-hidden="true"
            class={`ml-2 inline-block size-2 border-r-2 border-b-2 border-text-secondary transition-transform motion-reduce:transition-none ${open ? '-translate-y-0.5 rotate-225' : '-translate-y-1 rotate-45'}`}
          ></span>
        </button>
      </div>
      <div id={id} class={open ? 'pt-4 lg:pt-0' : 'max-lg:hidden'}>
        {children}
      </div>
    </div>
  );
}
