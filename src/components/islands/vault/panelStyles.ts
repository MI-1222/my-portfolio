/**
 * Playground のパネルで共通に使う、入力欄とボタンのクラス。
 */

/**
 * タップ対象を 44px 以上にするクラス。
 * 幅 640px 未満とタッチ端末で、高さの最小値を付ける。幅 640px 以上のマウス操作は、従来の大きさのまま。
 */
export const TOUCH_TARGET_CLASS = 'max-sm:min-h-11 pointer-coarse:min-h-11';

/** 入力欄の共通のクラス。 */
export const INPUT_CLASS = `${TOUCH_TARGET_CLASS} w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-text-primary placeholder:text-text-muted focus:border-accent-cyan focus:outline-none`;

/** 主な操作のボタンのクラス。 */
export const PRIMARY_BUTTON_CLASS = `${TOUCH_TARGET_CLASS} cursor-pointer rounded-md border border-accent-cyan/50 bg-accent-cyan/10 px-3 py-1.5 font-mono text-sm text-accent-cyan transition-colors hover:bg-accent-cyan/20 hover:text-text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;

/** 補助の操作のボタンのクラス。 */
export const SECONDARY_BUTTON_CLASS = `${TOUCH_TARGET_CLASS} cursor-pointer rounded-md border border-border-subtle bg-surface-subtle/40 px-3 py-1.5 font-mono text-sm text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;
