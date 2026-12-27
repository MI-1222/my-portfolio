/**
 * Playground のパネルで共通に使う、入力欄とボタンのクラス。
 */

/** 入力欄の共通のクラス。 */
export const INPUT_CLASS =
  'touch-target-h w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-text-primary placeholder:text-text-muted focus:border-accent-cyan focus:outline-none';

/** 主な操作のボタンのクラス。 */
export const PRIMARY_BUTTON_CLASS =
  'touch-target-h cursor-pointer rounded-md border border-accent-cyan/50 bg-accent-cyan/10 px-3 py-1.5 font-mono text-sm text-accent-cyan transition-colors hover:bg-accent-cyan/20 hover:text-text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

/** 補助の操作のボタンのクラス。 */
export const SECONDARY_BUTTON_CLASS =
  'touch-target-h cursor-pointer rounded-md border border-border-subtle bg-surface-subtle/40 px-3 py-1.5 font-mono text-sm text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
