/**
 * タップ対象の大きさを確かめる E2E テストの共通の手順。
 */
import type { Locator } from '@playwright/test';
import { expect } from './fixtures';

/** 幅の狭い画面で、タップ対象に求める最小の大きさ (px)。 */
export const MIN_TARGET_SIZE = 44;

/**
 * 対象の要素の数の条件。
 * 数値はちょうどその数、`atLeast` はその数以上。
 */
export type ExpectedCount = number | { readonly atLeast: number };

/**
 * 対象の要素のうち、表示されているものの大きさを集める。
 *
 * @param targets 測る要素。
 * @returns 要素ごとの名前と大きさ。閉じた `<details>` の中身と、大きさの無い要素は除く。
 */
export async function visibleBoxes(
  targets: Locator,
): Promise<{ name: string; width: number; height: number }[]> {
  return targets.evaluateAll((elements) =>
    elements
      // 閉じた `<details>` の中身は、矩形を持っても表示されていない。
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          name: (
            element.textContent ||
            element.getAttribute('aria-label') ||
            element.getAttribute('name') ||
            ''
          )
            .trim()
            .slice(0, 20),
          width,
          height,
        };
      })
      .filter(({ width, height }) => width > 0 && height > 0),
  );
}

/**
 * 対象の要素の、表示されているものすべての大きさが {@link MIN_TARGET_SIZE} 以上であることを確かめる。
 *
 * @param targets 検査する要素。
 * @param label 失敗時の説明に使う、対象のまとまりの名前。
 * @param expectedCount 表示されているはずの要素の数。要素が減っても、何も検査せずに成功するのを防ぐ。
 */
export async function expectTargetSizes(
  targets: Locator,
  label: string,
  expectedCount: ExpectedCount,
): Promise<void> {
  const boxes = await visibleBoxes(targets);
  if (typeof expectedCount === 'number') {
    expect(boxes.length, `${label}の対象の数`).toBe(expectedCount);
  } else {
    expect(boxes.length, `${label}の対象の数`).toBeGreaterThanOrEqual(
      expectedCount.atLeast,
    );
  }
  for (const { name, width, height } of boxes) {
    expect(
      Math.min(width, height),
      `${label}の「${name}」の大きさ (${Math.round(width)}x${Math.round(height)})`,
    ).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
  }
}
