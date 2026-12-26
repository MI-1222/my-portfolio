/**
 * Cloudflare Turnstile の描画。ブラウザでのみ動く。
 *
 * スクリプトは、利用者が「実行の準備」を押した時点で初めて読み込む (explicit render)。
 * 押すまでは、外部への通信を行わない。トークンは 1 回しか使えないため、取得のたびに描画し、取得後に取り除く。
 */

import { TURNSTILE_ACTION } from './turnstileAction';

/** Turnstile を読み込む URL。 */
const SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** スクリプトの読み込みを待つ上限 (ミリ秒)。 */
const SCRIPT_TIMEOUT_MS = 20_000;

/** トークンの取得を待つ上限 (ミリ秒)。 */
const TOKEN_TIMEOUT_MS = 90_000;

/**
 * フォーカスのある確認欄を取り除く直前に、描画先の要素へ送るイベントの名前。
 * 取り除くとフォーカスは `body` へ外れるため、受けた側が、次に操作する要素へ移す。
 */
export const TURNSTILE_FOCUS_LOST_EVENT = 'turnstilefocuslost';

/** 使う範囲の Turnstile の API。 */
interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      'error-callback': () => void;
      'expired-callback': () => void;
      theme: 'dark';
      language: 'ja';
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** 読み込み中の Promise。重複した読み込みを避ける。 */
let loading: Promise<TurnstileApi> | undefined;

/** Turnstile のスクリプトを読み込む。 */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile !== undefined) {
    return Promise.resolve(window.turnstile);
  }
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => {
      loading = undefined;
      script.remove();
      reject(new Error('Turnstileの読み込みが時間切れです。'));
    }, SCRIPT_TIMEOUT_MS);
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile === undefined) {
        loading = undefined;
        reject(new Error('Turnstileを読み込めませんでした。'));
        return;
      }
      resolve(window.turnstile);
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      loading = undefined;
      script.remove();
      reject(new Error('Turnstileを読み込めませんでした。'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Turnstile の確認を行い、トークンを取得する。
 *
 * @param container ウィジェットを描画する要素。確認が画面に出る場合の置き場所。
 * @param siteKey Turnstile のサイトキー。
 * @returns トークン。
 * @throws {Error} 読み込み、確認、タイムアウトのいずれかに失敗した場合。
 */
export async function requestTurnstileToken(
  container: HTMLElement,
  siteKey: string,
): Promise<string> {
  const turnstile = await loadTurnstile();
  return new Promise<string>((resolve, reject) => {
    // 描画の最中にコールバックが呼ばれても扱えるよう、状態は 1 つの object に持つ。
    const state: { widgetId?: string; finished: boolean } = { finished: false };
    const removeWidget = (widgetId: string): void => {
      if (container.contains(document.activeElement)) {
        container.dispatchEvent(new Event(TURNSTILE_FOCUS_LOST_EVENT));
      }
      turnstile.remove(widgetId);
    };
    const finish = (settle: () => void): void => {
      if (state.finished) {
        return;
      }
      state.finished = true;
      window.clearTimeout(timer);
      if (state.widgetId !== undefined) {
        removeWidget(state.widgetId);
      }
      settle();
    };
    const timer = window.setTimeout(() => {
      finish(() => reject(new Error('Turnstileの確認が時間切れです。')));
    }, TOKEN_TIMEOUT_MS);
    state.widgetId = turnstile.render(container, {
      sitekey: siteKey,
      action: TURNSTILE_ACTION,
      callback: (token) => finish(() => resolve(token)),
      'error-callback': () =>
        finish(() => reject(new Error('Turnstileの確認に失敗しました。'))),
      'expired-callback': () =>
        finish(() => reject(new Error('Turnstileのトークンが期限切れです。'))),
      theme: 'dark',
      language: 'ja',
    });
    // 描画の最中に結果が返った場合は、ここで取り除く。
    if (state.finished) {
      removeWidget(state.widgetId);
    }
  });
}
