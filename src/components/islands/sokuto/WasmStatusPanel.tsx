import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { WasmPhase } from '../../../lib/sokuto/wasmController';
import { describeWasmProgress, formatBytes } from '../../../lib/sokuto/view';
import { TOUCH_TARGET_CLASS } from './touchTarget';
import type { WasmPlayground } from './useWasmPlayground';
import { unavailableButtonProps } from '../unavailableButton';
import { useFocusFallback } from '../useFocusFallback';

/** 準備の状況ごとの表示。 */
const PHASE_INFO: Readonly<
  Record<
    WasmPhase,
    {
      readonly label: string;
      readonly description: string;
      readonly dot: string;
    }
  >
> = {
  idle: {
    label: '準備前',
    description:
      'モデルはまだこのブラウザに読み込んでいません。下のボタンを押すと、取得と読み込みを始めます。',
    dot: 'bg-text-muted',
  },
  preparing: {
    label: '準備中',
    description:
      'モデルを取得して読み込んでいます。この間、他の操作は待ってください。',
    dot: 'bg-accent-cyan animate-pulse motion-reduce:animate-none',
  },
  ready: {
    label: '準備完了',
    description: '入力した文を、このブラウザの中で判定できます。',
    dot: 'bg-accent-green',
  },
  failed: {
    label: '準備に失敗',
    description: '失敗の内容は下に示します。',
    dot: 'bg-accent-coral',
  },
};

const BUTTON_CLASS = `${TOUCH_TARGET_CLASS} inline-flex items-center rounded-lg border px-4 py-2 text-sm font-semibold text-text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring not-aria-disabled:cursor-pointer aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;

/** 準備の所要時間 (ミリ秒) を、秒の表示にする。 */
function seconds(milliseconds: number): string {
  return `${(milliseconds / 1000).toFixed(1)} 秒`;
}

interface WasmStatusPanelProps {
  readonly wasm: WasmPlayground;
}

/**
 * WASM モードの状態の表示と、準備の操作。
 * ダウンロードの量を示してから、利用者が「準備する」を押した場合だけ、モデルを取得する。
 *
 * @returns 状態の表示の JSX 要素。
 */
export default function WasmStatusPanel({
  wasm,
}: WasmStatusPanelProps): JSX.Element {
  const { controller, inspection, device } = wasm;
  const info = PHASE_INFO[controller.phase];
  const progress = describeWasmProgress(controller.progress);
  const preparing = controller.phase === 'preparing';
  const showAcknowledge =
    device.kind === 'mobile' &&
    (controller.phase === 'idle' || controller.phase === 'failed');
  const cached =
    inspection.status === 'ready' ? inspection.value.modelCached : false;
  // 一部のファイルだけが保存されている場合も、削除できるようにする。
  const hasSaved =
    inspection.status === 'ready' &&
    inspection.value.downloadBytes < inspection.value.totalBytes;
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleting = wasm.deletion === 'deleting';
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 削除の確認を開閉した直後かの印。最初の描画では動かさない。
  const moved = useRef(false);

  // 確認を出したら「やめる」へ、閉じたら元のボタンへ移す。下の汎用の移動より先に実行する。
  useLayoutEffect(() => {
    if (!moved.current) {
      return;
    }
    moved.current = false;
    (confirmingDelete ? cancelRef : openerRef).current?.focus();
  }, [confirmingDelete]);
  // ほかに、確認のやり直しや準備の完了で、押したボタンが消える場合がある。
  useFocusFallback(sectionRef, headingRef);

  return (
    <section
      ref={sectionRef}
      class="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-wasm-status-heading"
    >
      <h2
        ref={headingRef}
        id="sokuto-wasm-status-heading"
        tabindex={-1}
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        WASMモードの状態
      </h2>
      <div role="status" class="space-y-1">
        <p class="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <span
            class={`inline-block size-2 shrink-0 rounded-full ${info.dot}`}
            aria-hidden="true"
          ></span>
          <span data-testid="wasm-state">{info.label}</span>
        </p>
        <p class="text-xs leading-relaxed text-text-secondary">
          {info.description}
        </p>
      </div>

      {controller.phase !== 'ready' && !preparing && (
        <div class="space-y-1 text-xs leading-relaxed text-text-secondary">
          {inspection.status === 'loading' && (
            <p>配布物の情報を確認しています。</p>
          )}
          {inspection.status === 'error' && (
            <p
              role="alert"
              class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-sm text-text-primary"
            >
              配布物の情報を取得できませんでした。通信を確かめてから、やり直してください。
            </p>
          )}
          {inspection.status === 'error' && (
            <button
              type="button"
              onClick={wasm.retryInspection}
              class={`${BUTTON_CLASS} border-border-subtle bg-surface hover:bg-surface-subtle`}
            >
              もう一度確認する
            </button>
          )}
          {inspection.status === 'ready' &&
            (cached ? (
              <p data-testid="wasm-download-note">
                モデルはこのブラウザに保存されています。
                新たな取得はありません。
                保存された内容は準備のときにSHA-256で検証します。
              </p>
            ) : (
              <p data-testid="wasm-download-note">
                初回はモデルなど{' '}
                <span class="font-mono text-text-primary">
                  {formatBytes(inspection.value.downloadBytes)}
                </span>{' '}
                を Hugging Face({inspection.value.modelRepository}
                )から取得します。
                取得したモデルはこのブラウザに保存します。保存できた場合は、2回目から取得しません。
              </p>
            ))}
        </div>
      )}

      {showAcknowledge && (
        <div
          class="space-y-2 rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-xs leading-relaxed text-text-primary"
          data-testid="wasm-mobile-warning"
        >
          <p>
            スマートフォンまたはタブレットと判断しました。
            WASMモードはこれらの端末では推奨しません。
            準備では数GBのメモリを使うことがあり、端末が重くなる、またはタブが閉じられることがあります。
            通信量にも注意してください。
          </p>
          <label
            class={`${TOUCH_TARGET_CLASS} flex cursor-pointer items-center gap-3`}
          >
            <input
              type="checkbox"
              class="size-5 shrink-0 cursor-pointer"
              checked={wasm.mobileAcknowledged}
              onChange={(event) =>
                wasm.setMobileAcknowledged(event.currentTarget.checked)
              }
            />
            <span>推奨されないことを理解した上で、続ける。</span>
          </label>
        </div>
      )}

      {preparing && (
        <div class="space-y-1" data-testid="wasm-progress">
          <p class="text-xs text-text-secondary">{progress.label}</p>
          <progress
            class="h-2 w-full"
            max={1}
            value={progress.ratio}
            aria-label="準備の進み具合"
          />
          {progress.detail !== undefined && (
            <p class="font-mono text-[11px] text-text-muted max-sm:text-xs">
              {progress.detail}
            </p>
          )}
        </div>
      )}

      {controller.errorMessage !== undefined && (
        <p
          role="alert"
          class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-sm text-text-primary"
        >
          {controller.errorMessage}
        </p>
      )}

      {controller.phase === 'ready' && controller.info !== undefined && (
        <dl class="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-4 gap-y-2 text-xs">
          <div>
            <dt class="text-text-secondary">実行</dt>
            <dd class="font-mono text-text-primary">
              WASM (onnxruntime-web {controller.info.onnxruntimeWebVersion})
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">前処理と後処理</dt>
            <dd class="font-mono text-text-primary">
              sokuto-wasm {controller.info.sokutoVersion}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-text-secondary">モデル</dt>
            <dd class="font-mono break-all text-text-primary">
              {controller.info.modelRepository} (
              {controller.info.modelRevision.slice(0, 7)})
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">スレッド数</dt>
            <dd class="font-mono text-text-primary">
              {controller.info.threads}
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">モデルの取得元</dt>
            <dd class="font-mono text-text-primary">
              {controller.info.modelFromCache ? '保存済み' : 'ダウンロード'}
            </dd>
          </div>
          <div>
            <dt class="text-text-secondary">準備にかかった時間</dt>
            <dd class="font-mono text-text-primary">
              {seconds(
                controller.info.librariesMs +
                  controller.info.modelMs +
                  controller.info.sessionMs,
              )}
            </dd>
          </div>
        </dl>
      )}

      {controller.phase !== 'ready' && (
        <div class="flex flex-wrap gap-2">
          {preparing ? (
            <button
              type="button"
              onClick={wasm.cancel}
              class={`${BUTTON_CLASS} border-border-subtle bg-surface hover:bg-surface-subtle`}
            >
              中断する
            </button>
          ) : (
            <button
              type="button"
              {...unavailableButtonProps(!wasm.canPrepare, wasm.prepare)}
              class={`${BUTTON_CLASS} border-accent-cyan bg-accent-cyan/10 not-aria-disabled:hover:bg-accent-cyan/20`}
            >
              {cached
                ? '準備する(保存済みのモデルを使う)'
                : inspection.status === 'ready'
                  ? `同意して準備する(${formatBytes(inspection.value.downloadBytes)} を取得)`
                  : '準備する'}
            </button>
          )}
        </div>
      )}

      {hasSaved && !preparing && (
        <div class="space-y-2 border-t border-border-subtle pt-3">
          {wasm.deletion === 'failed' && (
            <p
              role="alert"
              class="rounded-lg border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 text-sm text-text-primary"
            >
              保存したモデルを削除できませんでした。ブラウザの設定から、このサイトのデータを削除してください。
            </p>
          )}
          {confirmingDelete ? (
            <div class="space-y-2">
              <p class="text-xs leading-relaxed text-text-secondary">
                保存したモデルを削除すると、次に準備するときは、改めて{' '}
                {inspection.status === 'ready'
                  ? formatBytes(inspection.value.totalBytes)
                  : ''}{' '}
                を取得します。
                {controller.phase === 'ready' &&
                  '読み込み済みのモデルは別のモードへ切り替えるか、このページを閉じるまで使えます。'}
              </p>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  {...unavailableButtonProps(deleting, () => {
                    // 移す先は決めない。押したボタンが消えるため、状態の欄の見出しへ移る。
                    setConfirmingDelete(false);
                    wasm.deleteSavedModel();
                  })}
                  class={`${BUTTON_CLASS} border-accent-coral bg-accent-coral/10 not-aria-disabled:hover:bg-accent-coral/20`}
                >
                  削除する
                </button>
                <button
                  ref={cancelRef}
                  type="button"
                  onClick={() => {
                    moved.current = true;
                    setConfirmingDelete(false);
                  }}
                  class={`${BUTTON_CLASS} border-border-subtle bg-surface hover:bg-surface-subtle`}
                >
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <button
              ref={openerRef}
              type="button"
              {...unavailableButtonProps(deleting, () => {
                moved.current = true;
                setConfirmingDelete(true);
              })}
              class={`${BUTTON_CLASS} border-border-subtle bg-surface not-aria-disabled:hover:bg-surface-subtle`}
            >
              {deleting ? '削除しています…' : '保存したモデルを削除'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
