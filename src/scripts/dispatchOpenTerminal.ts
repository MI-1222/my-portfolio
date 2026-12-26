/**
 * ターミナルを開くイベントの発行。
 * ターミナルの Island は hydration の後に `window` で購読するため、Astro の部品と Island はイベントを介して開く。
 */

/**
 * ターミナルを開くイベント (`open-terminal`) を発行する。
 *
 * @param command 開いた直後に実行するコマンド。省略した場合は開くだけ。
 */
export function dispatchOpenTerminal(command?: string): void {
  window.dispatchEvent(
    new CustomEvent<{ command?: string }>('open-terminal', {
      detail: { command },
    }),
  );
}
