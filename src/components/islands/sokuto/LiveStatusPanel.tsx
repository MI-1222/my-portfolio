import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { LiveControllerState } from '../../../lib/sokuto/liveController';
import { liveErrorMessage } from '../../../lib/sokuto/liveController';
import { TURNSTILE_FOCUS_LOST_EVENT } from '../../../lib/sokuto/turnstileWidget';
import { LIVE_STATE_INFO } from '../../../lib/sokuto/view';
import { TOUCH_TARGET_CLASS } from './touchTarget';
import { unavailableButtonProps } from '../unavailableButton';

/** 状態の色の系統ごとの、点のクラス。 */
const TONE_DOT: Readonly<
  Record<'neutral' | 'progress' | 'ok' | 'warn', string>
> = {
  neutral: 'bg-text-muted',
  progress: 'bg-accent-cyan animate-pulse motion-reduce:animate-none',
  ok: 'bg-accent-green',
  warn: 'bg-accent-coral',
};

interface LiveStatusPanelProps {
  readonly controller: LiveControllerState;
  /** 「実行の準備」を押したときに呼ぶ。Turnstile を描画する要素を渡す。 */
  readonly onPrepare: (container: HTMLElement) => void;
}

/** 上限に達した状態でも、原因の詳しい文を出す `code`。 */
const LIMIT_CODES = new Set(['daily_limit', 'session_limit']);

/**
 * 状態の欄に出すエラーの文を決める。
 * 一時停止中は状態の説明で足りる。判定の失敗は結果の欄が示すため、重ねて出さない。
 * 上限に達した状態では、いつ再開するかを含む文を出す。
 *
 * @param controller コントローラーの状態。
 * @returns 文。出さない場合は `undefined`。
 */
function statusErrorMessage(
  controller: LiveControllerState,
): string | undefined {
  const { errorCode, live, outcome } = controller;
  if (errorCode === undefined || live === 'paused') {
    return undefined;
  }
  if (outcome.status === 'error') {
    return undefined;
  }
  if (live === 'limit' && !LIMIT_CODES.has(errorCode)) {
    return undefined;
  }
  return liveErrorMessage(errorCode);
}

/**
 * ライブ推論の状態の表示と、「実行の準備」の操作。
 * 状態は 6 つ (停止中、起動中、準備完了、再起動中、上限に達した、一時停止中) のどれかで示す。
 *
 * @returns 状態の表示の JSX 要素。
 */
export default function LiveStatusPanel({
  controller,
  onPrepare,
}: LiveStatusPanelProps): JSX.Element {
  const challengeRef = useRef<HTMLDivElement>(null);
  const prepareRef = useRef<HTMLButtonElement>(null);
  // 確認欄を操作した後は欄ごと消えるため、「実行の準備」へ戻す。
  useEffect(() => {
    const slot = challengeRef.current;
    const restore = (): void => {
      prepareRef.current?.focus({ preventScroll: true });
    };
    slot?.addEventListener(TURNSTILE_FOCUS_LOST_EVENT, restore);
    return () => slot?.removeEventListener(TURNSTILE_FOCUS_LOST_EVENT, restore);
  }, []);
  const info = LIVE_STATE_INFO[controller.live];
  const preparing = controller.busy === 'preparing';
  const canPrepare =
    !preparing &&
    (controller.live === 'stopped' ||
      controller.live === 'starting' ||
      controller.live === 'restarting');
  const remaining = controller.status?.session?.remainingJudges;
  const errorMessage = statusErrorMessage(controller);

  return (
    <section
      class="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-live-status-heading"
    >
      <h2
        id="sokuto-live-status-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        ライブ推論の状態
      </h2>
      <div role="status" class="space-y-1">
        <p class="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <span
            class={`inline-block size-2 shrink-0 rounded-full ${TONE_DOT[info.tone]}`}
            aria-hidden="true"
          ></span>
          <span data-testid="live-state">{info.label}</span>
        </p>
        <p class="text-xs leading-relaxed text-text-secondary">
          {info.description}
        </p>
        {remaining !== undefined && (
          <p class="text-xs text-text-secondary">
            このセッションの残りの判定:{' '}
            <span class="font-mono text-text-primary">{remaining}</span>回
          </p>
        )}
      </div>
      {errorMessage !== undefined && (
        <p
          role="alert"
          class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-sm text-text-primary"
        >
          {errorMessage}
        </p>
      )}
      <div ref={challengeRef} class="min-h-0" data-testid="turnstile-slot" />
      <button
        ref={prepareRef}
        type="button"
        {...unavailableButtonProps(!canPrepare, () => {
          if (challengeRef.current !== null) {
            onPrepare(challengeRef.current);
          }
        })}
        class={`${TOUCH_TARGET_CLASS} inline-flex items-center rounded-lg border border-accent-cyan bg-accent-cyan/10 px-4 py-2 text-sm font-semibold text-text-primary transition-colors not-aria-disabled:cursor-pointer not-aria-disabled:hover:bg-accent-cyan/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
      >
        {preparing ? '確認しています…' : '実行の準備'}
      </button>
    </section>
  );
}
