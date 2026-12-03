import { useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { EntryFields } from './vaultSdk';
import type {
  PlaygroundPhase,
  UnlockMethod,
  VaultPlayground,
} from './useVaultPlayground';

const encoder = new TextEncoder();

/** 入力欄の共通のクラス。 */
const INPUT_CLASS =
  'w-full rounded-md border border-border-subtle bg-canvas px-3 py-2 font-mono text-sm text-text-primary placeholder:text-text-muted focus:border-accent-cyan focus:outline-none';

/** 主な操作のボタンのクラス。 */
const PRIMARY_BUTTON_CLASS =
  'cursor-pointer rounded-md border border-accent-cyan/50 bg-accent-cyan/10 px-3 py-1.5 font-mono text-sm text-accent-cyan transition-colors hover:bg-accent-cyan/20 disabled:cursor-not-allowed disabled:opacity-50';

/** 補助の操作のボタンのクラス。 */
const SECONDARY_BUTTON_CLASS =
  'cursor-pointer rounded-md border border-border-subtle bg-surface-subtle/40 px-3 py-1.5 font-mono text-sm text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50';

/** 結果の種類ごとの、状態表示のクラス。 */
const STATUS_CLASSES: Record<VaultPlayground['status']['tone'], string> = {
  info: 'border-border-subtle text-text-secondary',
  success: 'border-accent-green/40 text-accent-green',
  failure: 'border-accent-coral/50 text-accent-coral',
};

/** 段階ごとの、見出し横のラベル。 */
const PHASE_LABELS: Record<PlaygroundPhase, string> = {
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

interface UserPanelProps {
  /** 利用者のパネルの状態と操作。 */
  readonly playground: VaultPlayground;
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
export default function UserPanel({ playground }: UserPanelProps): JSX.Element {
  const { phase, busy, status } = playground;
  // リカバリーコードの確認の待ちは、実行中の表示にしない。
  const showBusy = busy && phase !== 'confirmRecovery';
  const [unlockMethod, setUnlockMethod] = useState<UnlockMethod>('password');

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
      class="space-y-5 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="user-panel-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="user-panel-heading"
          class="font-mono text-sm font-semibold tracking-wide text-text-primary"
        >
          利用者のパネル
        </h2>
        <span class="rounded-full border border-border-subtle px-2.5 py-0.5 font-mono text-[11px] text-text-secondary">
          {PHASE_LABELS[phase]}
        </span>
      </div>

      {phase === 'empty' && (
        <form class="space-y-3" onSubmit={handleCreate}>
          <p class="text-sm leading-relaxed text-text-secondary">
            マスターパスワードから、エントリの無い Vault を作成します。
            作成すると、リカバリーコードが 1 度だけ表示されます。
          </p>
          <label class="block space-y-1.5">
            <span class="font-mono text-xs text-text-secondary">
              マスターパスワード
            </span>
            <input
              name="password"
              type="password"
              required
              autocomplete="off"
              data-1p-ignore
              data-lpignore="true"
              class={INPUT_CLASS}
            />
          </label>
          <button type="submit" disabled={busy} class={PRIMARY_BUTTON_CLASS}>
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
                  class={`cursor-pointer rounded px-2.5 py-1 transition-colors ${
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
              <input
                name="secret"
                type={unlockMethod === 'password' ? 'password' : 'text'}
                required
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                data-1p-ignore
                data-lpignore="true"
                class={INPUT_CLASS}
              />
            </label>
            <div class="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                class={PRIMARY_BUTTON_CLASS}
              >
                解錠
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={playground.discardVault}
                class={SECONDARY_BUTTON_CLASS}
              >
                Vault を捨てて作り直す
              </button>
            </div>
          </form>
        </div>
      )}

      {phase === 'unlocked' && (
        <div class="space-y-5">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void playground.save()}
              class={PRIMARY_BUTTON_CLASS}
            >
              保存
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void playground.lock()}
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
              <p class="rounded-md border border-dashed border-border-subtle p-3 text-center font-mono text-xs text-text-muted">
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
                    <p class="font-mono text-[11px] text-text-muted">
                      {entry.hasPassword ? 'パスワードあり' : 'パスワードなし'}
                      {entry.updatedAt && ` / 更新 ${entry.updatedAt}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form class="space-y-3" onSubmit={handleAddEntry}>
            <h3 class="font-mono text-xs text-text-secondary">
              エントリの追加
            </h3>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  タイトル
                </span>
                <input
                  name="title"
                  type="text"
                  required
                  autocomplete="off"
                  data-1p-ignore
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  ユーザー名
                </span>
                <input
                  name="username"
                  type="text"
                  autocomplete="off"
                  data-1p-ignore
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">
                  パスワード
                </span>
                <input
                  name="password"
                  type="password"
                  autocomplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  class={INPUT_CLASS}
                />
              </label>
              <label class="block space-y-1.5">
                <span class="font-mono text-xs text-text-secondary">URL</span>
                <input
                  name="url"
                  type="text"
                  autocomplete="off"
                  data-1p-ignore
                  class={INPUT_CLASS}
                />
              </label>
            </div>
            <button type="submit" disabled={busy} class={PRIMARY_BUTTON_CLASS}>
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
