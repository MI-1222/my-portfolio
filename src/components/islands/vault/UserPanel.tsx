import { useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { unavailableButtonProps } from '../unavailableButton';
import { useFocusFallback } from '../useFocusFallback';
import { VAULT_FIELD_PROPS } from './fieldProps';
import { USER_PANEL_HEADING_ID, type ReturnOrigin } from './panelNavigation';
import {
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
  TOUCH_TARGET_CLASS,
} from './panelStyles';
import type { EntryFields } from './vaultSdk';
import type {
  PlaygroundPhase,
  UnlockMethod,
  VaultPlayground,
} from './useVaultPlayground';

const encoder = new TextEncoder();

/** 結果の種類ごとの、状態表示のクラス。 */
const STATUS_CLASSES: Record<VaultPlayground['status']['tone'], string> = {
  info: 'border-border-subtle text-text-secondary',
  success: 'border-accent-green/40 text-accent-green',
  failure: 'border-accent-coral/50 text-accent-coral',
};

/** 段階ごとの、見出し横のラベル。 */
export const PHASE_LABELS: Record<PlaygroundPhase, string> = {
  loading: '読み込み中',
  loadFailed: '読み込みに失敗',
  empty: 'Vault なし',
  confirmRecovery: 'リカバリーコードの確認',
  locked: '施錠中',
  unlocked: '解錠中',
};

/** 入力欄の値を UTF-8 のバイト列にする。入力欄が無い場合は空の配列を返す。 */
function readField(form: HTMLFormElement, name: string): Uint8Array {
  const input = form.elements.namedItem(name);
  return input instanceof HTMLInputElement
    ? encoder.encode(input.value)
    : new Uint8Array(0);
}

/** 値が空でなければ、フィールドとして渡す値にする。 */
function nonEmpty(value: Uint8Array): Uint8Array | undefined {
  return value.length > 0 ? value : undefined;
}

/** 解錠の入力欄で、`password` と `text` の両方に共通して付ける属性。 */
const UNLOCK_SECRET_INPUT_PROPS = {
  ...VAULT_FIELD_PROPS,
  name: 'secret',
  required: true,
  class: INPUT_CLASS,
} as const;

/** 破棄を確定するボタンのクラス。取り返しがつかない操作のため、注意の色にする。 */
const DESTRUCTIVE_BUTTON_CLASS = `${TOUCH_TARGET_CLASS} cursor-pointer rounded-md border border-accent-coral/60 bg-accent-coral/10 px-3 py-1.5 font-mono text-sm text-text-primary transition-colors hover:bg-accent-coral/20 aria-disabled:cursor-not-allowed aria-disabled:opacity-50`;

interface DiscardControlProps {
  /** 実行中は、操作を受け付けない。 */
  readonly busy: boolean;
  /** 破棄を確定したときに呼ぶ。 */
  readonly onDiscard: () => void;
}

/**
 * 「Vault を捨てて作り直す」の操作。
 * Vault とリカバリーコードを即座に失うため、1 度押すと確認を出し、確定のボタンを押したときだけ捨てる。
 * 確認を出したら「やめる」へ、やめたら元のボタンへフォーカスを移す。捨てたときは、部品ごと消える。
 *
 * @returns 破棄の操作の JSX 要素。
 */
function DiscardControl({ busy, onDiscard }: DiscardControlProps): JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 確認の表示と、元のボタンへの復帰の、どちらの直後かを区別するための印。最初の描画では動かさない。
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) {
      return;
    }
    if (confirming) {
      cancelRef.current?.focus();
    } else {
      openerRef.current?.focus();
    }
  }, [confirming]);

  if (!confirming) {
    return (
      <button
        ref={openerRef}
        type="button"
        {...unavailableButtonProps(busy, () => {
          moved.current = true;
          setConfirming(true);
        })}
        class={SECONDARY_BUTTON_CLASS}
      >
        Vault を捨てて作り直す
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label="Vault を捨てる操作の確認"
      class="space-y-2 rounded-md border border-accent-coral/40 bg-accent-coral/5 p-3"
    >
      <p
        id="vault-discard-warning"
        class="text-xs leading-relaxed text-text-primary"
      >
        Vault とリカバリーコードを捨てます。元には戻せません。
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          ref={cancelRef}
          type="button"
          aria-describedby="vault-discard-warning"
          onClick={() => setConfirming(false)}
          class={SECONDARY_BUTTON_CLASS}
        >
          やめる
        </button>
        <button
          type="button"
          {...unavailableButtonProps(busy, onDiscard)}
          aria-describedby="vault-discard-warning"
          class={DESTRUCTIVE_BUTTON_CLASS}
        >
          捨てる
        </button>
      </div>
    </div>
  );
}

interface UserPanelProps {
  /** 利用者のパネルの状態と操作。 */
  readonly playground: VaultPlayground;
  /** 攻撃のカードから移ってきたときの、戻る先。移っていなければ `undefined`。 */
  readonly returnOrigin?: ReturnOrigin;
  /** 戻るリンクを押したときの処理。 */
  readonly onReturn?: () => void;
}

/**
 * fidelogic-vault の利用者の操作のパネル。
 * 作成、解錠、エントリの追加、保存、施錠を、SDK の呼び出しとして行う。
 *
 * パスワードなどの入力欄の値は、送信の時点で `Uint8Array` にして、入力欄を空にする。
 * 保管先はこのページのメモリだけで、ページを離れると消える。
 *
 * @returns 操作のパネルの JSX 要素。
 */
export default function UserPanel({
  playground,
  returnOrigin,
  onReturn,
}: UserPanelProps): JSX.Element {
  const { phase, busy, status } = playground;
  // リカバリーコードの確認の待ちは、実行中の表示にしない。
  const showBusy = busy && phase !== 'confirmRecovery';
  const [unlockMethod, setUnlockMethod] = useState<UnlockMethod>('password');
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 作成、解錠、施錠などで画面が切り替わると、押したボタンは消える。
  useFocusFallback(sectionRef, headingRef);

  const handleCreate = (event: Event): void => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const password = readField(form, 'password');
    form.reset();
    void playground.createVault(password);
  };

  const handleUnlock = (event: Event): void => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const secret = readField(form, 'secret');
    form.reset();
    void playground.unlock(secret, unlockMethod);
  };

  const handleAddEntry = (event: Event): void => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields: EntryFields = {
      title: nonEmpty(readField(form, 'title')),
      username: nonEmpty(readField(form, 'username')),
      password: nonEmpty(readField(form, 'password')),
      url: nonEmpty(readField(form, 'url')),
    };
    // 秘密のパスワードはすぐに消す。ほかの欄は、追加に失敗したときに直せるよう、成功まで残す。
    const passwordInput = form.elements.namedItem('password');
    if (passwordInput instanceof HTMLInputElement) {
      passwordInput.value = '';
    }
    void playground.addEntry(fields).then((added) => {
      if (added) {
        form.reset();
      }
    });
  };

  return (
    <section
      ref={sectionRef}
      class="space-y-5 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby={USER_PANEL_HEADING_ID}
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={headingRef}
          id={USER_PANEL_HEADING_ID}
          tabindex={-1}
          class="font-mono text-sm font-semibold tracking-wide text-text-primary"
        >
          利用者のパネル
        </h2>
        <span class="rounded-full border border-border-subtle px-2.5 py-0.5 font-mono text-[11px] text-text-secondary max-sm:text-xs">
          {PHASE_LABELS[phase]}
        </span>
      </div>

      {returnOrigin && (
        <button
          type="button"
          class={`${SECONDARY_BUTTON_CLASS} w-full text-left`}
          onClick={onReturn}
        >
          {`← 「${returnOrigin.label}」のカードへ戻る`}
        </button>
      )}

      {phase === 'empty' && (
        <form class="space-y-3" onSubmit={handleCreate}>
          <p class="text-sm leading-relaxed text-text-secondary">
            マスターパスワードから、エントリの無い Vault を作成します。
            作成すると、リカバリーコードが 1 度だけ表示されます。
            実際のパスワードは入力せず、検証用の仮の文字列を使ってください。
          </p>
          <label class="block space-y-1.5">
            <span class="font-mono text-xs text-text-secondary">
              マスターパスワード
            </span>
            <input
              {...VAULT_FIELD_PROPS}
              name="password"
              type="password"
              required
              autocomplete="new-password"
              class={INPUT_CLASS}
            />
          </label>
          <button
            type="submit"
            {...unavailableButtonProps(busy)}
            class={PRIMARY_BUTTON_CLASS}
          >
            作成
          </button>
        </form>
      )}

      {phase === 'confirmRecovery' && playground.recoveryCode && (
        <div class="space-y-3">
          <p class="text-sm leading-relaxed text-text-secondary">
            リカバリーコードは、マスターパスワードを忘れたときの解錠に使います。
            この画面を閉じると、再び表示されません。控えたことを確認すると、Vault
            を保管します。
          </p>
          <p class="rounded-md border border-accent-purple/40 bg-accent-purple/10 px-3 py-2 text-center font-mono text-base tracking-wider break-all text-text-primary select-all">
            {playground.recoveryCode}
          </p>
          <button
            type="button"
            onClick={playground.confirmRecoveryCode}
            class={PRIMARY_BUTTON_CLASS}
          >
            控えた
          </button>
        </div>
      )}

      {phase === 'locked' && (
        <div class="space-y-3">
          <form class="space-y-3" onSubmit={handleUnlock}>
            <div
              class="inline-flex rounded-md border border-border-subtle p-0.5 font-mono text-xs"
              role="group"
              aria-label="解錠に使う秘密"
            >
              {(
                [
                  ['password', 'パスワード'],
                  ['recoveryCode', 'リカバリーコード'],
                ] as const
              ).map(([method, label]) => (
                <button
                  key={method}
                  type="button"
                  aria-pressed={unlockMethod === method}
                  onClick={() => setUnlockMethod(method)}
                  class={`${TOUCH_TARGET_CLASS} cursor-pointer rounded px-2.5 py-1 transition-colors ${
                    unlockMethod === method
                      ? 'bg-surface-subtle text-text-primary'
                      : 'text-text-muted hover:text-text-secondary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label class="block space-y-1.5">
              <span class="font-mono text-xs text-text-secondary">
                {unlockMethod === 'password'
                  ? 'マスターパスワード'
                  : 'リカバリーコード'}
              </span>
              {/* `key` が無いと DOM の要素が使い回され、伏せ字で入力した値が平文の欄に残る。 */}
              {unlockMethod === 'password' ? (
                <input
                  key="password"
                  {...UNLOCK_SECRET_INPUT_PROPS}
                  type="password"
                  autocomplete="current-password"
                />
              ) : (
                <input
                  key="recoveryCode"
                  {...UNLOCK_SECRET_INPUT_PROPS}
                  type="text"
                />
              )}
            </label>
            <button
              type="submit"
              {...unavailableButtonProps(busy)}
              class={PRIMARY_BUTTON_CLASS}
            >
              解錠
            </button>
          </form>
          {/* 解錠の隣で誤って押さないよう、区切り線を挟んで離す。 */}
          <div class="border-t border-border-subtle pt-4">
            <DiscardControl busy={busy} onDiscard={playground.discardVault} />
          </div>
        </div>
      )}

      {phase === 'unlocked' && (
        <div class="space-y-5">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              {...unavailableButtonProps(busy, () => void playground.save())}
              class={PRIMARY_BUTTON_CLASS}
            >
              保存
            </button>
            <button
              type="button"
              {...unavailableButtonProps(busy, () => void playground.lock())}
              class={SECONDARY_BUTTON_CLASS}
            >
              施錠
            </button>
            <span
              class={`font-mono text-xs ${
                playground.dirty ? 'text-accent-coral' : 'text-text-muted'
              }`}
            >
              {playground.dirty ? '保存していない変更あり' : '変更なし'}
            </span>
          </div>

          <div class="space-y-2">
            <h3 class="font-mono text-xs text-text-secondary">
              エントリ ({playground.entries.length} 件)
            </h3>
            {playground.entries.length === 0 ? (
              <p class="rounded-md border border-dashed border-border-subtle p-3 text-center font-sans text-xs text-text-muted">
                エントリがありません。下のフォームから追加できます。
              </p>
            ) : (
              <ul class="divide-y divide-border-subtle rounded-md border border-border-subtle">
                {playground.entries.map((entry) => (
                  <li key={entry.entryId} class="space-y-0.5 px-3 py-2">
                    <p class="text-sm text-text-primary">
                      {entry.title || '(タイトルなし)'}
                    </p>
                    <p class="font-mono text-xs break-all text-text-secondary">
                      {[entry.username, entry.url]
                        .filter(Boolean)
                        .join(' / ') || '(ユーザー名と URL なし)'}
                    </p>
                    <p class="font-mono text-[11px] text-text-muted max-sm:text-xs">
                      {entry.hasPassword ? 'パスワードあり' : 'パスワードなし'}
                      {entry.updatedAt && ` / 更新 ${entry.updatedAt}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form class="space-y-3" onSubmit={handleAddEntry}>
            <div class="space-y-1">
              <h3 class="font-mono text-xs text-text-secondary">
                エントリの追加
              </h3>
              <p class="text-xs leading-relaxed text-text-secondary">
                実際のパスワードや本物の秘密情報は入力しないでください。
              </p>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  タイトル
                </span>
                <input
                  {...VAULT_FIELD_PROPS}
                  name="title"
                  type="text"
                  required
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  ユーザー名
                </span>
                <input
                  {...VAULT_FIELD_PROPS}
                  name="username"
                  type="text"
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  パスワード
                </span>
                <input
                  {...VAULT_FIELD_PROPS}
                  name="password"
                  type="password"
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">URL</span>
                <input
                  {...VAULT_FIELD_PROPS}
                  name="url"
                  type="text"
                  inputMode="url"
                  class={INPUT_CLASS}
                />
              </label>
            </div>
            <button
              type="submit"
              {...unavailableButtonProps(busy)}
              class={PRIMARY_BUTTON_CLASS}
            >
              追加
            </button>
          </form>
        </div>
      )}

      <p
        role="status"
        aria-live="polite"
        data-state={showBusy ? 'busy' : 'ready'}
        data-code={status.code ?? ''}
        class={`rounded-md border px-3 py-2 font-mono text-xs leading-relaxed ${STATUS_CLASSES[status.tone]}`}
      >
        {showBusy ? '実行中。' : status.message}
        {!showBusy && status.code && (
          <span class="ml-2 rounded bg-surface-subtle px-1.5 py-0.5 text-text-secondary">
            {status.code}
          </span>
        )}
      </p>
    </section>
  );
}
