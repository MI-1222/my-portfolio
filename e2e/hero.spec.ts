/**
 * トップの最初の画面の E2E テスト。
 */
import { profile } from '../src/data/profile';
import { expect, gotoHydrated, test } from './fixtures';
import { expectTargetSizes } from './targetSizes';

test.describe('トップの最初の画面', () => {
  // 登場の演出の途中の位置を読まないようにする。
  test.use({
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  });

  test('幅 390px で、紹介文と行き先のボタンが、ターミナルより上で、スクロールせずに見える。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    const hero = page.locator('[data-animate="hero-container"]');
    const links = hero.getByRole('link');
    await expect(links).toHaveText([/Explore Works/, /GitHub/, /History/]);
    for (const [index, href] of [
      '#works',
      profile.githubUrl,
      '/history/',
    ].entries()) {
      await expect(links.nth(index)).toHaveAttribute('href', href);
    }
    await expectTargetSizes(links, '最初の画面のボタン', 3);

    const affiliation = hero.getByText(profile.affiliation);
    for (const target of [
      hero.getByText('学生開発者です。'),
      affiliation,
      ...(await links.all()),
    ]) {
      await expect(target).toBeInViewport({ ratio: 1 });
    }

    // 画面の高さが足りると、並びを入れ替えても見えるため、上下の順も確かめる。
    const tops: number[] = [];
    for (const target of [
      hero.getByRole('heading', { level: 1 }),
      hero.getByText('日常や開発で感じた'),
      affiliation,
      links.first(),
      hero.locator('[data-animate="hero-terminal"]'),
    ]) {
      const box = await target.boundingBox();
      if (box === null) {
        throw new Error('最初の画面の要素が描画されていない。');
      }
      tops.push(box.y);
    }
    expect(tops).toEqual([...tops].sort((first, second) => first - second));
  });
});
