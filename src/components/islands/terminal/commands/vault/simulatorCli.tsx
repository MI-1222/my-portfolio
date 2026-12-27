/**
 * 擬似 Vault の CLI の各操作。状態遷移は `vaultSimulator.ts` が持ち、ここは引数の解釈と出力を担当する。
 */
import type { CommandContext } from '../../types';
import {
  INITIAL_VAULT_SIM_STATE,
  simGetVaultEntry,
  simInitVault,
  simInspectVault,
  simListVaultEntries,
  simLockVault,
  simSetVaultEntry,
  simTamperVault,
  simUnlockVault,
  type TamperAction,
  type VaultSimError,
  type VaultSimResult,
  type VaultSimState,
} from '../vaultSimulator';
import { PLAYGROUND_URL } from './shared';

/** ターミナルセッション内で保持する擬似 Vault の現在状態。 */
let vaultSessionState: VaultSimState = INITIAL_VAULT_SIM_STATE;

/**
 * 擬似 Vault の状態を、作成前に戻す。
 * 状態はモジュールの変数としてページの寿命の間だけ残る。テストで、ほかのテストの影響を受けない状態から始めるために使う。
 * 利用者が作り直す場合は `fv init --force` を使う。
 */
export function resetVaultSession(): void {
  vaultSessionState = INITIAL_VAULT_SIM_STATE;
}

/** 有効な `tamper` アクション一覧。 */
export const VALID_TAMPER_ACTIONS: readonly TamperAction[] = [
  'record',
  'version',
  'magic',
  'rollback',
  'restore',
];

/** 擬似 Vault のエラーを整形して出力する。 */
export function printSimError(
  context: CommandContext,
  error: VaultSimError,
): void {
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 rounded border border-error/40 bg-error/10 px-2.5 py-1.5 font-mono text-xs">
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">
            SIMULATION
          </span>
          <span class="rounded bg-error/20 px-1.5 py-0.5 text-[10px] font-bold text-text-primary">
            {error.layer}
          </span>
          <span class="font-bold text-error">{error.code}</span>
        </div>
        <div class="mt-1 leading-relaxed text-text-primary">
          {error.message}
        </div>
      </div>
    ),
  });
}

/**
 * 操作の結果の状態を保持し、失敗の場合はエラーを出力する。
 *
 * @param context コマンド実行環境。
 * @param result 擬似 Vault の操作の結果。
 * @returns 成功の場合は結果のデータ。失敗の場合は `undefined`。
 */
function applySimResult<T extends object>(
  context: CommandContext,
  result: VaultSimResult<T>,
): T | undefined {
  vaultSessionState = result.state;
  if (!result.ok) {
    printSimError(context, result.error);
    return undefined;
  }
  return result.data;
}

/** 現在の擬似 Vault セッション状態を表示する。 */
export function renderStatus(context: CommandContext): void {
  const s = vaultSessionState;
  const phaseColor =
    s.phase === 'unlocked'
      ? 'text-accent-green'
      : s.phase === 'locked'
        ? 'text-accent-coral'
        : 'text-text-muted';

  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/60 p-2.5 font-mono text-xs">
        <div class="font-bold text-accent-cyan">
          Simulated Vault Session Status [SIMULATION]:
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-3">
          <div>
            <span class="text-text-muted">Phase: </span>
            <span class={`font-bold uppercase ${phaseColor}`}>{s.phase}</span>
          </div>
          <div>
            <span class="text-text-muted">Epoch: </span>
            <span class="text-text-primary">{s.epoch.toString()}</span>
          </div>
          <div>
            <span class="text-text-muted">Handle: </span>
            <span class="text-text-primary">
              {s.handleHex ?? 'none (closed)'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">Entries (unlocked): </span>
            <span class="text-text-primary">
              {s.phase === 'unlocked' ? Object.keys(s.entries).length : '-'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">File Size: </span>
            <span class="text-text-primary">
              {s.activeBytes ? `${s.activeBytes.length} B` : '-'}
            </span>
          </div>
          <div>
            <span class="text-text-muted">Tamper State: </span>
            <span
              class={
                s.tamperKind ? 'font-bold text-error' : 'text-accent-green'
              }
            >
              {s.tamperKind ?? 'clean'}
            </span>
          </div>
        </div>
        <div class="pt-1 text-[11px] text-text-muted">
          ※ このターミナル内の擬似セッション状態です (vault.wasm
          や実際の暗号計算は実行していません)。
        </div>
      </div>
    ),
  });
}

/** `fv init <passphrase> [--force]`: 擬似 Vault を作成して解錠する。 */
export function runInit(args: string[], context: CommandContext): void {
  const rest = args.slice(1);
  const force = rest.includes('--force') || rest.includes('-f');
  const passphrase = rest.find((arg) => !arg.startsWith('-')) ?? '';
  const data = applySimResult(
    context,
    simInitVault(vaultSessionState, passphrase, force),
  );
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-1 rounded border border-accent-green/40 bg-accent-green/5 p-2.5 font-mono text-xs">
        <div class="font-bold text-accent-green">
          [SIMULATION] 擬似 Vault を作成し、解錠状態に移行しました。
        </div>
        <div class="text-[11px] text-text-secondary">
          epoch: {data.epoch.toString()} | handle: {data.handleHex} | size:{' '}
          {data.byteLength} B (Slot 0 Argon2id + Slot 2 HKDF)
        </div>
        <div class="text-[11px] text-accent-cyan">
          Demo Recovery Code: {data.recoveryCode}
        </div>
        <div class="text-[11px] text-text-muted">
          次は &apos;fv set token demo-123&apos; や &apos;fv inspect&apos;
          をお試しください (※ 実際の暗号計算・vault.wasm
          実行ではありません。実パスワード入力禁止)。
        </div>
      </div>
    ),
  });
}

/** `fv unlock <passphrase>`: 施錠中の擬似 Vault を解錠する。 */
export function runUnlock(args: string[], context: CommandContext): void {
  const passphrase = args[1] ?? '';
  const data = applySimResult(
    context,
    simUnlockVault(vaultSessionState, passphrase),
  );
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-1.5 font-mono text-xs">
        <div class="rounded border border-accent-green/40 bg-accent-green/5 p-2.5">
          <div class="font-bold text-accent-green">
            [SIMULATION] 解錠に成功しました。
          </div>
          <div class="text-[11px] text-text-secondary">
            epoch: {data.epoch.toString()} | new handle: {data.handleHex} |
            entries: {data.entryCount} 件
          </div>
          <div class="mt-1 text-[11px] text-text-muted">
            ※ 仕様に基づく擬似 CLI 出力です (vault.wasm 実機は {PLAYGROUND_URL}{' '}
            で動かせます)。
          </div>
        </div>
        {data.rollbackOccurred && (
          <div class="rounded border border-accent-coral/50 bg-accent-coral/10 p-2.5 text-[11px]">
            <div class="font-bold text-accent-coral">
              [L1 限界の再現] 旧世代 (epoch {data.epoch.toString()})
              への巻き戻し状態で解錠されました。
            </div>
            <div class="mt-0.5 text-text-secondary">
              過去の正常ファイルは正しい AEAD
              タグを持つため、ファイル単体では巻き戻しを検知できません。最後に見た
              epoch_id を記憶するアプリ側の対策が必要です。
            </div>
          </div>
        )}
      </div>
    ),
  });
}

/** `fv lock`: 解錠中の擬似 Vault を施錠する。 */
export function runLock(_args: string[], context: CommandContext): void {
  const data = applySimResult(context, simLockVault(vaultSessionState));
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    text: `[SIMULATION] ハンドル ${data.closedHandleHex} を破棄し、メモリ上の平文エントリを消去して施錠しました (実際のゼロ消去や Wasm 実行ではありません)。`,
  });
}

/** `fv set <key> <value>`: エントリを保存する。 */
export function runSet(args: string[], context: CommandContext): void {
  const key = args[1] ?? '';
  const value = args.slice(2).join(' ');
  if (!key || !value) {
    printSimError(context, {
      code: 'invalidArgs',
      layer: 'CLI',
      message:
        'キーと値を指定してください (例: fv set github-token demo-val)。',
    });
    return;
  }
  const data = applySimResult(
    context,
    simSetVaultEntry(vaultSessionState, key, value),
  );
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    text: `[SIMULATION] '${data.key}' を${data.updated ? '更新' : '追加'}しました (epoch: ${data.epoch.toString()}, size: ${data.byteLength} B / 実際の暗号化・Wasm 実行ではありません)。`,
  });
}

/** `fv get <key>`: エントリを取り出す。 */
export function runGet(args: string[], context: CommandContext): void {
  const key = args[1] ?? '';
  const data = applySimResult(
    context,
    simGetVaultEntry(vaultSessionState, key),
  );
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    text: `[SIMULATION / withSecretField via ${data.handleHex}] ${data.key} = "${data.value}"`,
  });
}

/** `fv list`: エントリのキーを並べる。 */
export function runList(_args: string[], context: CommandContext): void {
  const data = applySimResult(context, simListVaultEntries(vaultSessionState));
  if (!data) {
    return;
  }
  if (data.keys.length === 0) {
    context.addLine({
      type: 'output',
      text: `[SIMULATION] (0 entries, epoch ${data.epoch.toString()}) 'fv set <key> <value>' で追加できます。`,
    });
    return;
  }
  context.addLine({
    type: 'output',
    text: `[SIMULATION] Stored keys (epoch ${data.epoch.toString()}): ${data.keys.join(', ')}`,
  });
}

/** `fv tamper [種別]`: 擬似バイト列を改ざん、または復元する。 */
export function runTamper(args: string[], context: CommandContext): void {
  const rawAction = (args[1] ?? 'record').toLowerCase();
  const action = VALID_TAMPER_ACTIONS.find((a) => a === rawAction);
  if (!action) {
    printSimError(context, {
      code: 'invalidArgs',
      layer: 'CLI',
      message: `未知の改ざん種別 '${rawAction}' です。${VALID_TAMPER_ACTIONS.join(' | ')} を指定してください。`,
    });
    return;
  }
  const data = applySimResult(
    context,
    simTamperVault(vaultSessionState, action),
  );
  if (!data) {
    return;
  }
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-1 rounded border border-accent-coral/40 bg-accent-coral/10 p-2.5 font-mono text-xs">
        <div class="font-bold text-accent-coral">
          [SIMULATION / {data.action === 'restore' ? 'RESTORED' : 'L1 ATTACK'}]{' '}
          {data.summary}
        </div>
        <div class="text-[11px] text-text-muted">
          &apos;fv inspect&apos; で構造の変化を確認するか、&apos;fv unlock
          &lt;passphrase&gt;&apos; で検知結果を試せます (※
          疑似バイト列に対する模擬操作です)。
        </div>
      </div>
    ),
  });
}

/** `fv inspect`: 擬似バイト列の区間と Hex 表示を出す。 */
export function runInspect(_args: string[], context: CommandContext): void {
  const data = applySimResult(context, simInspectVault(vaultSessionState));
  if (!data) {
    return;
  }
  const { layout, hexPreview, byteLength, epoch, tamperKind } = data;
  context.addLine({
    type: 'output',
    node: (
      <div class="my-1 space-y-2 rounded border border-border-subtle bg-surface/70 p-2.5 font-mono text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-1.5">
          <span class="font-bold text-accent-cyan">
            Vault v1 Container Layout [SIMULATION] ({byteLength} B, epoch{' '}
            {epoch.toString()})
          </span>
          <span
            class={tamperKind ? 'font-bold text-error' : 'text-accent-green'}
          >
            {tamperKind ? `tampered: ${tamperKind}` : 'integrity tag untouched'}
          </span>
        </div>
        {layout.error && (
          <div class="rounded border border-error/40 bg-error/10 px-2 py-1 text-[11px] text-error">
            解析エラー: {layout.error}
          </div>
        )}
        <div class="space-y-0.5 text-[11px]">
          {layout.segments.map((seg) => (
            <div class="flex flex-wrap gap-2">
              <span class="w-20 shrink-0 text-text-muted">
                [{String(seg.start).padStart(3, '0')}..
                {String(seg.end).padStart(3, '0')}]
              </span>
              <span class="w-40 shrink-0 font-semibold text-accent-cyan">
                {seg.label}
              </span>
              <span class="text-text-secondary">{seg.detail}</span>
            </div>
          ))}
        </div>
        <pre class="overflow-x-auto rounded border border-border-subtle bg-canvas/80 p-2 text-[11px] text-text-secondary">
          {hexPreview}
        </pre>
        <div class="text-[11px] text-text-muted">
          ※ ヘッダーやフレーム配置のみ v1
          仕様に従ったダミーバイト列の解析結果です
          (実際の暗号化データではありません)。
        </div>
      </div>
    ),
  });
}
