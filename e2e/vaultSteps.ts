/**
 * fidelogic-vault の Playground を操作する E2E テストの共通の手順。
 *
 * 利用者のパネルの操作 (作成、解錠) と、操作部と hex 表示の参照を持つ。
 */
import type { Locator, Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import { expect } from './fixtures';

/** fidelogic-vault の Playground のパス。 */
export const VAULT_PATH = playgroundPath('fidelogic-vault');

/** 検証用の仮のマスターパスワード。 */
export const PASSWORD = 'e2e-correct-password';

/** リカバリーコードの表示の形。5 文字の組を、ハイフンでつないだ 6 組。 */
export const RECOVERY_CODE_PATTERN = /^[0-9A-Z]{5}(-[0-9A-Z]{5}){5}$/;

/** 利用者のパネル。 */
export function userPanel(page: Page): Locator {
  return page.getByRole('region', { name: '利用者のパネル' });
}

/** 利用者のパネルの、結果の表示。 */
export function userStatus(page: Page): Locator {
  return userPanel(page).getByRole('status');
}

/**
 * 攻撃者のパネルの、題名が一致するカード。
 *
 * @param page 対象のページ。
 * @param title カードの見出し。
 */
export function attackCard(page: Page, title: string): Locator {
  return page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}

/** SDK と Wasm の読み込みが終わるまで待つ。 */
export async function waitForSdk(page: Page): Promise<void> {
  await expect(userStatus(page)).toContainText(
    'SDK の読み込みに成功。Vault を作成できます。',
  );
}

/**
 * Vault を作成し、リカバリーコードの確認を済ませて、施錠中の状態にする。
 * Playground を開き、SDK の読み込みを終えた状態で呼ぶ。
 *
 * @param page 対象のページ。
 * @param password マスターパスワード。
 * @returns 表示されたリカバリーコード。
 */
export async function createVault(
  page: Page,
  password: string = PASSWORD,
): Promise<string> {
  const panel = userPanel(page);
  await panel.getByLabel('マスターパスワード').fill(password);
  await panel.getByRole('button', { name: '作成' }).click();

  // Vault の作成 (Argon2id) の時間を含むため、要素の出現は、テストの制限時間まで待つ。
  const recoveryCode =
    (await panel.getByText(RECOVERY_CODE_PATTERN).textContent()) ?? '';
  await panel.getByRole('button', { name: '控えた' }).click();

  await expect(userStatus(page)).toContainText('Vault の作成に成功。');
  await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
  return recoveryCode.trim();
}

/**
 * Playground を開き、Vault を作成して、施錠中の状態にする。
 *
 * @param page 対象のページ。
 */
export async function openAndCreateVault(page: Page): Promise<void> {
  await page.goto(VAULT_PATH);
  await waitForSdk(page);
  await createVault(page);
}

/**
 * パスワードで解錠を試みる。結果は待たない。
 *
 * @param page 対象のページ。
 * @param secret 入力する秘密。
 */
export async function submitUnlock(page: Page, secret: string): Promise<void> {
  const panel = userPanel(page);
  await panel.getByLabel('マスターパスワード').fill(secret);
  await panel.getByRole('button', { name: '解錠' }).click();
}

/**
 * 正しいパスワードで解錠し、解錠中になるまで待つ。
 *
 * @param page 対象のページ。
 */
export async function unlockVault(page: Page): Promise<void> {
  await submitUnlock(page, PASSWORD);
  await expect(userStatus(page)).toContainText('解錠に成功。');
  await expect(
    userPanel(page).getByText('解錠中', { exact: true }),
  ).toBeVisible();
}

/** Playground の操作部 (ボタン、入力欄、選択欄、`<summary>`)。 */
export function controls(page: Page): Locator {
  return page.locator(
    'main button, main summary, main select, main textarea, main input:not([type="hidden"])',
  );
}

/**
 * hex 表示のパネルを開き、hex の枠を返す。
 * 幅 1024px 未満では、パネルは畳まれているため、開閉のボタンを押す。それ以上の幅では、常に開いている。
 *
 * @param page 対象のページ。
 * @returns hex 表示の枠。
 */
export async function showHexPanel(page: Page): Promise<Locator> {
  const toggle = page.getByRole('button', {
    name: 'hex 表示',
    expanded: false,
  });
  if (await toggle.isVisible()) {
    await toggle.click();
  }
  const hex = page.getByRole('region', { name: 'Vault ファイルの hex 表示' });
  await expect(hex).toBeVisible();
  return hex;
}
