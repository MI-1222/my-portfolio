import type { JSX } from 'preact';
import { TOUCH_TARGET_CLASS } from './touchTarget';

/**
 * 選択欄 (`select`)。標準の見た目をやめ、矢印を重ねて描く。
 * WebKit は、標準の見た目の `select` の高さを、`min-height` で変えられず他の入力欄より低くなるため。
 * 属性は `select` にそのまま渡す。`class` は、入力欄の共通のクラスを渡す。
 *
 * @returns 矢印を重ねた選択欄の JSX 要素。
 */
export default function SelectField({
  class: className = '',
  children,
  ...props
}: JSX.IntrinsicElements['select']): JSX.Element {
  return (
    <div class="relative">
      <select
        {...props}
        class={`${String(className)} ${TOUCH_TARGET_CLASS} cursor-pointer appearance-none pr-9`}
      >
        {children}
      </select>
      <span
        aria-hidden="true"
        class="pointer-events-none absolute top-1/2 right-4 size-2 -translate-y-3/4 rotate-45 border-r-2 border-b-2 border-text-secondary"
      ></span>
    </div>
  );
}
