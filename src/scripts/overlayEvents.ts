/**
 * ターミナルとコマンドパレットの開閉を伝えるイベント。
 * 2 つの Island は hydration の後に `window` で購読するため、Astro の部品と Island はイベントを介して開閉する。
 * イベント名と `detail` の型は、このモジュールだけで定義する。
 */

/** 開閉を伝えるイベントの名前。 */
export const OVERLAY_EVENTS = {
  openTerminal: 'open-terminal',
  closeTerminal: 'close-terminal',
  openCommandPalette: 'open-cmdk',
  closeCommandPalette: 'close-cmdk',
} as const;

/** ターミナルを開くイベントの `detail`。 */
export interface OpenTerminalDetail {
  /** 開いた直後に実行するコマンド。省略した場合は開くだけ。 */
  command?: string;
}

declare global {
  interface WindowEventMap {
    [OVERLAY_EVENTS.openTerminal]: CustomEvent<OpenTerminalDetail>;
    [OVERLAY_EVENTS.closeTerminal]: CustomEvent<null>;
    [OVERLAY_EVENTS.openCommandPalette]: CustomEvent<null>;
    [OVERLAY_EVENTS.closeCommandPalette]: CustomEvent<null>;
  }
}

/**
 * ターミナルを開くイベントを発行する。
 *
 * @param command 開いた直後に実行するコマンド。省略した場合は開くだけ。
 */
export function dispatchOpenTerminal(command?: string): void {
  window.dispatchEvent(
    new CustomEvent<OpenTerminalDetail>(OVERLAY_EVENTS.openTerminal, {
      detail: { command },
    }),
  );
}

/** ターミナルを閉じるイベントを発行する。 */
export function dispatchCloseTerminal(): void {
  window.dispatchEvent(new CustomEvent(OVERLAY_EVENTS.closeTerminal));
}

/** コマンドパレットを開くイベントを発行する。 */
export function dispatchOpenCommandPalette(): void {
  window.dispatchEvent(new CustomEvent(OVERLAY_EVENTS.openCommandPalette));
}

/** コマンドパレットを閉じるイベントを発行する。 */
export function dispatchCloseCommandPalette(): void {
  window.dispatchEvent(new CustomEvent(OVERLAY_EVENTS.closeCommandPalette));
}
