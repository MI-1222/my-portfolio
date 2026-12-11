/**
 * 利用者のパネルの施錠 (利用者の操作による施錠と、SDK の自動施錠) の手順と表示。
 *
 * 施錠すると、保存していない変更は失われる。表示では、失われた変更があったかを伝える。
 */
import type { LockReason } from './vaultSdk';

/** 自動施錠の理由ごとの表示。 */
export const AUTO_LOCK_MESSAGES: Record<LockReason, string> = {
  expired: '無操作の期限か再認証の連続失敗により、自動で施錠。',
  hidden: 'タブが隠れたため、自動で施錠。',
  pagehide: 'ページを離れたため、自動で施錠。',
};

/**
 * 自動施錠の表示を作る。
 *
 * @param reason 施錠の理由。
 * @param lostChanges 保存していない変更があったか。
 * @returns 表示する文。
 */
export function describeAutoLock(
  reason: LockReason,
  lostChanges: boolean,
): string {
  return lostChanges
    ? `${AUTO_LOCK_MESSAGES[reason]}保存していない変更は失われました。`
    : AUTO_LOCK_MESSAGES[reason];
}

/** {@link lockByUser} が施錠するセッション。 */
export interface LockableSession {
  lock(): Promise<unknown>;
}

/** {@link lockByUser} に渡す、画面との接点。 */
export interface LockHooks {
  /** 保存していない変更があるか。施錠の前に 1 回だけ読む。 */
  hasUnsavedChanges(): boolean;
  /** 解錠の画面を捨てて、施錠中の画面にする。施錠の成否によらず呼ぶ。 */
  showLocked(): void;
}

/**
 * 利用者の操作で施錠する。
 *
 * 施錠の確認に失敗しても、SDK は Worker を停止しているため、解錠中の画面は残さない。
 * その場合も `showLocked` を呼んだ後で、例外を投げ直す。
 *
 * @param session 施錠するセッション。
 * @param hooks 画面との接点。
 * @returns 成功を伝える表示の文。
 * @throws 施錠の確認に失敗した場合は、その例外。
 */
export async function lockByUser(
  session: LockableSession,
  hooks: LockHooks,
): Promise<string> {
  const lost = hooks.hasUnsavedChanges();
  try {
    await session.lock();
  } finally {
    hooks.showLocked();
  }
  return lost
    ? '施錠に成功。保存していない変更は破棄しました。'
    : '施錠に成功。';
}
