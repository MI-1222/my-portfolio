/**
 * sokuto の Playground を操作する E2E テストの共通の手順。
 */
import type { Locator, Page } from '@playwright/test';
import { playgroundPath } from '../src/data/playgrounds';
import type { GatingMode } from '../src/lib/sokuto/types';
import { expect } from './fixtures';

/** sokuto の Playground のパス。 */
export const SOKUTO_PATH = playgroundPath('sokuto');

/** ゲーティングの設定の、画面での名前。 */
export const MODE_LABELS: Readonly<Record<GatingMode, string>> = {
  default: '既定値',
  tuned: '調整後',
};

/** 結果の領域。 */
export function results(page: Page): Locator {
  return page.getByRole('region', { name: '判定結果' });
}

/**
 * 先頭が一致する名前の正規表現を作る。名前の中の記号は、文字として一致させる。
 *
 * @param text 名前の先頭の文字列。
 * @returns 正規表現。
 */
export function startsWith(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u');
}

/**
 * ラジオボタンを、囲むラベルの押下で選ぶ。
 * 入力は見えない要素 (`sr-only`) で、見えるカードが重なるため、入力そのものは押せない。
 * 利用者が押すのは、見えるカードの側である。
 *
 * @param page 対象のページ。
 * @param name ラジオボタンの名前。
 */
export async function pick(page: Page, name: string | RegExp): Promise<void> {
  const radio = page.getByRole('radio', {
    name,
    exact: typeof name === 'string',
  });
  await page.locator('label').filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

/**
 * ライブ推論の状態の取得に、準備完了を模した応答を返す。通信は Worker に届かない。
 *
 * @param page 対象のページ。
 */
export async function routeLiveReady(page: Page): Promise<void> {
  await page.route('**/api/sokuto/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        turnstileSiteKey: '1x00000000000000000000AA',
        session: { remainingJudges: 20, expiresAt: Date.now() + 600_000 },
        instance: { phase: 'ready' },
        dailyJudgesExhausted: false,
      }),
    }),
  );
}

/** 縦積みの順序と判定後の画面の移動を確かめる、スマートフォンの画面。 */
export const PHONE_VIEWPORT = { width: 390, height: 664 };
