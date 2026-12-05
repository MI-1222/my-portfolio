/**
 * `@fidelogic/vault` の入口。
 *
 * 公開するのは {@link VaultClient} と {@link VaultSession}、ヘッダーの読み取り、PRF の salt の生成、エラー型、型の定義だけである。
 * Worker との通信と線形メモリの受け渡しの層は公開しない。
 */
export { generatePrfSalt, VaultClient, VaultSession, } from "./client.js";
export { readVaultMetadata, } from "./codec.js";
export { VaultError } from "./errors.js";
export { VaultLoadError } from "./load.js";
export { SessionWorkerError } from "./session-worker.js";
