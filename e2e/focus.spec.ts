/**
 * ボタンを押した後に、フォーカスがページの先頭へ外れないことの E2E テスト。
 *
 * 押したボタンが無効になる、または要素ごと消えると、フォーカスは `body` へ外れ、
 * キーボードと読み上げの利用者は、操作していた場所を失う。
 * 操作は、フォーカスを置いて Enter を押すキーボードの経路で行う。
 */
import type { Locator, Page } from '@playwright/test';
import precomputed from '../src/data/sokuto/precomputed.json' with { type: 'json' };
import { samples } from '../src/data/sokuto/samples';
import { expect, gotoHydrated, test } from './fixtures';
import { pick, SOKUTO_PATH, startsWith } from './sokutoSteps';
import { terminal, terminalInput, terminalTrigger } from './terminalSteps';
import {
  attackCard,
  createVault,
  PASSWORD,
  unlockVault,
  userPanel,
  userStatus,
  VAULT_PATH,
  waitForSdk,
} from './vaultSteps';

/** 鍵の導出 (Argon2id) を挟む表示を待つ時間。並列の実行では、既定の時間を超えることがある。 */
const DERIVATION = { timeout: 20_000 } as const;

/**
 * ライブ推論の API と Turnstile を、代用の応答に差し替える。通信は Worker にも Cloudflare にも届かない。
 *
 * @param page 対象のページ。
 * @param turnstile `window.turnstile` のメンバーを書いた、JavaScript の断片。
 */
async function routeLive(page: Page, turnstile: string): Promise<void> {
  const sample = samples[0]!;
  const entry = precomputed.results.find(
    (item) =>
      item.sampleId === sample.id &&
      item.request.tier === 'tier1' &&
      item.gatingMode === 'default',
  )!;
  let warmedUp = false;
  await page.route('**/api/sokuto/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        turnstileSiteKey: '1x00000000000000000000AA',
        session: warmedUp
          ? { remainingJudges: 20, expiresAt: Date.now() + 600_000 }
          : null,
        instance: { phase: warmedUp ? 'ready' : 'cold' },
        dailyJudgesExhausted: false,
      }),
    }),
  );
  await page.route('**/api/sokuto/warmup', (route) => {
    warmedUp = true;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ instance: { phase: 'ready' } }),
    });
  });
  await page.route('**/api/sokuto/judge', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(entry.response),
    }),
  );
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: `window.turnstile = { ${turnstile} };`,
    }),
  );
}

/** 要素にフォーカスを置いて、Enter で押す。 */
async function activate(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Enter');
}

test.describe('Vault の利用者のパネル', () => {
  test('画面の外へ移っている間に画面が切り替わっても、パネルまで引き戻さない。', async ({
    page,
  }) => {
    // 滑らかなスクロールの途中で判定しないよう、移動をすぐに終える設定にする。
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);
    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    // 作成 (非同期) が終わる前に、ページの末尾へ移る。
    await panel
      .getByRole('button', { name: '作成' })
      .evaluate((button: HTMLButtonElement) => {
        button.focus();
        button.click();
        window.scrollTo({
          top: document.body.scrollHeight,
          behavior: 'instant',
        });
      });

    const heading = panel.getByRole('heading', { name: '利用者のパネル' });
    await expect(heading).toBeFocused(DERIVATION);
    await expect(heading).not.toBeInViewport();
  });

  test('画面が切り替わる操作の後はパネルの見出しに、同じ画面に残る操作の後は押したボタンに、フォーカスがある。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);
    const heading = panel.getByRole('heading', { name: '利用者のパネル' });

    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await activate(page, panel.getByRole('button', { name: '作成' }));
    await expect(panel.getByRole('button', { name: '控えた' })).toBeVisible(
      DERIVATION,
    );
    await expect(heading).toBeFocused();

    await activate(page, panel.getByRole('button', { name: '控えた' }));
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
    await expect(heading).toBeFocused();

    const unlock = panel.getByRole('button', { name: '解錠' });
    await panel.getByLabel('マスターパスワード').fill('wrong-password');
    await activate(page, unlock);
    await expect(userStatus(page)).toContainText(
      'authenticationFailed',
      DERIVATION,
    );
    await expect(unlock).toBeFocused();

    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await activate(page, unlock);
    await expect(panel.getByText('解錠中', { exact: true })).toBeVisible(
      DERIVATION,
    );
    await expect(heading).toBeFocused();

    const add = panel.getByRole('button', { name: '追加' });
    await panel.getByLabel('タイトル').fill('例');
    await activate(page, add);
    await expect(panel.getByText('例', { exact: true })).toBeVisible();
    await expect(add).toBeFocused();

    const save = panel.getByRole('button', { name: '保存' });
    await activate(page, save);
    await expect(panel.getByText('変更なし')).toBeVisible();
    await expect(save).toBeFocused();

    await activate(page, panel.getByRole('button', { name: '施錠' }));
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
    await expect(heading).toBeFocused();

    await activate(
      page,
      panel.getByRole('button', { name: 'Vault を捨てて作り直す' }),
    );
    // 確認を出した直後の「やめる」への移動を待つ。待たないと、後から移動して、押す先が入れ替わる。
    await expect(panel.getByRole('button', { name: 'やめる' })).toBeFocused();
    await activate(page, panel.getByRole('button', { name: '捨てる' }));
    await expect(panel.getByRole('button', { name: '作成' })).toBeVisible();
    await expect(heading).toBeFocused();
  });
});

test.describe('Vault の攻撃のカード', () => {
  test('幅の狭い画面で書く攻撃をしても、フォーカスのある見出しが貼り付いた部品に隠れない。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);
    const tamper = attackCard(page, '1 バイトの改ざん');
    const button = tamper.getByRole('button', { name: '改ざんする' });
    const heading = tamper.getByRole('heading', { name: '1 バイトの改ざん' });
    // ボタンを画面の上端の近くに置き、カードの見出しが固定した部品の裏になる位置にする。
    await button.evaluate((element) => {
      window.scrollBy({
        top: element.getBoundingClientRect().top - 150,
        behavior: 'instant',
      });
    });

    await activate(page, button);

    await expect(heading).toBeFocused();
    await expect
      .poll(async () => {
        const band = await page
          .locator('[data-vault-state-band]')
          .boundingBox();
        const box = await heading.boundingBox();
        return box!.y - (band!.y + band!.height);
      })
      .toBeGreaterThanOrEqual(0);
  });

  test('改ざんと巻き戻しの操作の後も、フォーカスはカードの中にある。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);

    const tamper = attackCard(page, '1 バイトの改ざん');
    const tamperButton = tamper.getByRole('button', { name: '改ざんする' });
    await activate(page, tamperButton);
    await expect(
      tamper.getByRole('button', { name: '元に戻す' }),
    ).toBeVisible();
    const tamperHeading = tamper.getByRole('heading', {
      name: '1 バイトの改ざん',
    });
    await expect(tamperHeading).toBeFocused();
    await expect(tamperButton).toHaveAccessibleDescription(/元に戻してから/u);

    await activate(page, tamper.getByRole('button', { name: '元に戻す' }));
    await expect(tamper.getByRole('button', { name: '元に戻す' })).toHaveCount(
      0,
    );
    await expect(tamperHeading).toBeFocused();

    await unlockVault(page);
    await userPanel(page).getByRole('button', { name: '保存' }).click();
    await userPanel(page).getByRole('button', { name: '施錠' }).click();
    await expect(
      userPanel(page).getByText('施錠中', { exact: true }),
    ).toBeVisible();

    const rollback = attackCard(page, '巻き戻し');
    await activate(page, rollback.getByRole('button', { name: '置き換える' }));
    await expect(
      rollback.getByRole('button', { name: '元に戻す' }),
    ).toBeVisible();
    await expect(
      rollback.getByRole('heading', { name: '巻き戻し' }),
    ).toBeFocused();
  });

  test('攻撃の実行、記録の再生、辞書攻撃の後も、押したボタンにフォーカスが残る。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);

    const locked = attackCard(page, '施錠中と破棄したセッションの呼び出し');
    const call = locked.getByRole('button', { name: '呼び出す' });
    await activate(page, call);
    await expect(locked.getByText(/施錠中の拒否は/u)).toBeVisible();
    await expect(call).toBeFocused();

    const replay = attackCard(page, '線形メモリの走査 (記録の再生)');
    const all = replay.getByRole('button', { name: '全行を表示' });
    await activate(page, all);
    await expect(all).toBeDisabled();
    await expect(all).toBeFocused();
    const clear = replay.getByRole('button', { name: 'Clear' });
    await activate(page, clear);
    await expect(clear).toBeDisabled();
    await expect(clear).toBeFocused();

    const dictionary = attackCard(page, '辞書攻撃');
    const start = dictionary.getByRole('button', { name: /件を試す$/u });
    await activate(page, start);
    await expect(start).toBeDisabled();
    await expect(start).toBeFocused();
    const cancel = dictionary.getByRole('button', { name: '中止' });
    await activate(page, cancel);
    await expect(dictionary.getByText(/中止しました/u)).toBeVisible();
    await expect(cancel).toBeDisabled();
    await expect(cancel).toBeFocused();
  });
});

test.describe('sokuto の Playground', () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
  });

  test('ライブ推論の準備、質問の追加、判定の後も、押したボタンにフォーカスが残る。', async ({
    page,
  }) => {
    // 確認欄は、描画の直後に成功する。
    await routeLive(
      page,
      `render: (_container, options) => {
        setTimeout(() => options.callback('test-token'), 0);
        return 'widget';
      },
      remove: () => {},`,
    );

    await pick(page, startsWith('ライブ推論'));
    const prepare = page.getByRole('button', { name: '実行の準備' });
    await activate(page, prepare);
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await expect(prepare).toBeFocused();

    const judge = page.getByRole('button', { name: '判定する' });
    await activate(page, judge);
    await expect(page.getByText('残りの判定:')).toContainText('19');
    await expect(judge).toBeFocused();

    const add = page.getByRole('button', { name: /^質問を追加/u });
    const initial = Number(
      /(\d+) \/ 3/u.exec((await add.textContent()) ?? '')?.[1],
    );
    for (let count = initial + 1; count <= 3; count += 1) {
      await activate(page, add);
      await expect(add).toContainText(`${count} / 3`);
    }
    await expect(add).toBeDisabled();
    await expect(add).toBeFocused();
  });

  test('確認欄を操作して準備を済ませると、欄が消えた後のフォーカスは「実行の準備」にある。', async ({
    page,
  }) => {
    // 確認欄の代わりに、押すと成功するボタンを置く。欄を取り除くと、ボタンも消える。
    await routeLive(
      page,
      `render: (container, options) => {
        const check = document.createElement('button');
        check.type = 'button';
        check.id = 'turnstile-stub';
        check.textContent = '確認する';
        check.addEventListener('click', () => options.callback('test-token'));
        container.append(check);
        return 'widget';
      },
      remove: () => document.getElementById('turnstile-stub')?.remove(),`,
    );
    await pick(page, startsWith('ライブ推論'));
    const prepare = page.getByRole('button', { name: '実行の準備' });
    await activate(page, prepare);

    await activate(page, page.locator('#turnstile-stub'));

    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await expect(prepare).toBeFocused();
  });

  test('WASM モードのモデルの削除の操作の後も、フォーカスは状態の欄にある。', async ({
    page,
  }) => {
    await page.evaluate(async () => {
      const response = await fetch('/demos/sokuto/0.4.0-beta.2/manifest.json');
      const manifest = (await response.json()) as {
        model: { files: { url: string }[] };
      };
      const cache = await caches.open('sokuto-wasm-model');
      for (const file of manifest.model.files) {
        await cache.put(file.url, new Response('dummy'));
      }
    });
    await gotoHydrated(page, SOKUTO_PATH);
    await pick(page, startsWith('WASM'));
    await expect(page.getByTestId('wasm-download-note')).toContainText(
      '保存されています',
    );
    const opener = page.getByRole('button', { name: '保存したモデルを削除' });
    await activate(page, opener);
    const cancel = page.getByRole('button', { name: 'やめる' });
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(opener).toBeFocused();

    await page.keyboard.press('Enter');
    await activate(page, page.getByRole('button', { name: '削除する' }));
    await expect(page.getByTestId('wasm-download-note')).toContainText(
      '取得します',
    );
    await expect(
      page.getByRole('heading', { name: 'WASMモードの状態' }),
    ).toBeFocused();
  });

  test('WASM モードの準備を始めると「中断する」に、中断すると準備のボタンに、フォーカスがある。', async ({
    page,
  }) => {
    await pick(page, startsWith('WASM'));
    const prepare = page.getByRole('button', { name: /^同意して準備する/u });
    await activate(page, prepare);
    const cancel = page.getByRole('button', { name: '中断する' });
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(prepare).toBeFocused();
  });

  test('WASM モードの配布物の確認をやり直した後も、フォーカスは状態の欄にある。', async ({
    page,
    browserIssues,
  }) => {
    browserIssues.ignore(/Failed to load resource/);
    const manifest = '**/demos/sokuto/**/manifest.json';
    await page.route(manifest, (route) => route.fulfill({ status: 500 }));
    await pick(page, startsWith('WASM'));
    const retry = page.getByRole('button', { name: 'もう一度確認する' });
    await expect(retry).toBeVisible();
    await page.unroute(manifest);
    await activate(page, retry);
    await expect(page.getByTestId('wasm-download-note')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'WASMモードの状態' }),
    ).toBeFocused();
  });
});

test.describe('重ねて開く画面', () => {
  test('パレットの Clear を押すと、検索欄にフォーカスが戻る。', async ({
    page,
  }) => {
    await gotoHydrated(page, '/');
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
    const input = palette.getByRole('combobox');
    await expect(input).toBeFocused();
    await input.fill('history');
    await activate(page, palette.getByRole('button', { name: 'Clear' }));
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
  });

  for (const name of ['clear', '画面を消去する']) {
    test(`ターミナルの「${name}」を押した後は、入力欄にフォーカスがある。`, async ({
      page,
    }) => {
      await gotoHydrated(page, '/');
      await terminalTrigger(page).click();
      await expect(terminalInput(page)).toBeFocused();
      await activate(
        page,
        terminal(page).getByRole('button', { name, exact: true }),
      );
      await expect(terminalInput(page)).toBeFocused();
    });
  }

  test('メニューの中にフォーカスがある状態でパレットを開くと、閉じた後は開閉ボタンへ戻る。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHydrated(page, '/');
    const banner = page.getByRole('banner');
    const toggle = banner.locator('details[data-mobile-menu] > summary');
    await toggle.click();
    await banner
      .locator('details[data-mobile-menu]')
      .getByRole('link', { name: 'History' })
      .focus();
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'コマンドパレット' });
    await expect(palette.getByRole('combobox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(toggle).toBeFocused();
  });
});
