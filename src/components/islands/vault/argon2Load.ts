/**
 * Playground が実行前に示す、Argon2id の負荷の値。
 */

/**
 * SDK と Wasm が既定で Vault ファイルに書く、Argon2id の `m_cost` (KiB)。
 * 辞書攻撃の保管先の複製と、API の攻撃の試験用の Vault は、どちらも既定の設定で作る。
 * 値は、配布物の Wasm を動かすテストで、実物のファイルの値と一致することを確かめている。
 */
export const ARGON2_DEFAULT_MEMORY_KIB = 47104;

/** 負荷の注記に書く、1 回あたりのメモリの量。 */
export const ARGON2_MEMORY_LABEL = `約 ${Math.round(ARGON2_DEFAULT_MEMORY_KIB / 1024)} MiB`;
