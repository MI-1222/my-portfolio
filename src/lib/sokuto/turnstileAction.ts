/**
 * Turnstile の `action`。画面の描画と、Worker の検証 (`siteverify` の応答の照合) が同じ値を使う。
 * 一致しないと、検証が失敗する。
 */
export const TURNSTILE_ACTION = 'sokuto-warmup';
