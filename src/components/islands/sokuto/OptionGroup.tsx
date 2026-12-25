import type { JSX } from 'preact';

/** 選択肢 1 つ。 */
export interface Option<T extends string> {
  readonly value: T;
  readonly label: string;
  /** 選択肢の下に出す補足。 */
  readonly description: string;
  /** 選べない場合に真。 */
  readonly disabled?: boolean;
}

interface OptionGroupProps<T extends string> {
  /** グループの見出し。 */
  readonly legend: string;
  /** ラジオボタンの `name`。ページの中で一意にする。 */
  readonly name: string;
  readonly options: readonly Option<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

/**
 * 排他の選択肢を、カード状のラジオボタンで並べる。
 * 入力はスクリーンリーダー向けに残し、選択中と、キーボードのフォーカスをカードの枠で示す。
 *
 * @returns 選択肢のグループの JSX 要素。
 */
export default function OptionGroup<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: OptionGroupProps<T>): JSX.Element {
  return (
    <fieldset class="min-w-0 space-y-2">
      <legend class="font-mono text-xs font-semibold tracking-wide text-text-primary">
        {legend}
      </legend>
      {/* 3 つの選択肢は、広い画面で 1 行に並べ、空きの枠を残さない。 */}
      <div
        class={`grid gap-2 sm:grid-cols-2 ${options.length === 3 ? 'lg:grid-cols-3' : ''}`}
      >
        {options.map((option) => (
          <label
            key={option.value}
            class={`relative block ${option.disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              class="peer sr-only"
            />
            <span class="block h-full rounded-lg border border-border-subtle bg-surface-subtle/30 px-3 py-2 transition-colors peer-checked:border-accent-cyan peer-checked:bg-accent-cyan/10 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring peer-disabled:opacity-60 peer-enabled:hover:border-border-strong">
              <span class="block text-sm font-semibold text-text-primary">
                {option.label}
              </span>
              <span class="mt-0.5 block text-xs leading-relaxed text-text-secondary">
                {option.description}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
