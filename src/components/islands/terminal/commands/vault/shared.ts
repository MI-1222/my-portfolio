/**
 * `fidelogic-vault` のコマンドの各モジュールが共有する、版の表記と Playground への遷移。
 */
import type { CommandContext } from '../../types';
import { playgroundPath } from '../../../../../data/playgrounds';
import { VAULT_SDK_VERSION } from '../../../vault/vaultSdk';

/** 表示する版。配布している SDK の版に、監査の値と同じ形の `v` を付ける。 */
export const VERSION_LABEL = `v${VAULT_SDK_VERSION}`;

/** Playground ページの URL。 */
export const PLAYGROUND_URL = playgroundPath('fidelogic-vault');

/**
 * Playground へブラウザ再読み込みを伴うハード遷移で移動する。
 * Wasm 用の CSP と COOP / COEP のヘッダーは、文書の読み込み時にだけ効くため、ソフト遷移を避ける。
 * Vault の Wasm の実行に必要なのは Wasm 用の CSP (`'wasm-unsafe-eval'`) で、SDK は COOP / COEP を必要としない。
 */
export function openPlayground(context: CommandContext): void {
  context.navigateTo(PLAYGROUND_URL, { reload: true });
}
