/**
 * タップ対象を 44px 以上にするクラス。
 * 幅 640px 未満とタッチ端末で、高さの最小値を付ける。幅 640px 以上のマウス操作は、従来の大きさのまま。
 */
export const TOUCH_TARGET_CLASS = 'max-sm:min-h-11 pointer-coarse:min-h-11';
