/**
 * sokuto の Playground の WASM モードの E2E テスト。
 *
 * モデルの取得の同意、準備の中断、分離された文書への遷移、保存したモデルの削除を検査する。
 */
import { PLAYGROUND_INDEX_PATH } from '../src/data/playgrounds';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { MOBILE_VIEWPORT } from './pageCases';
import { SOKUTO_PATH, startsWith, pick } from './sokutoSteps';

/** スマートフォンの User-Agent (`classifyDevice` が `mobile` と判定する値)。 */
const IPHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

test.describe('sokuto の Playground の WASM モード', () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
  });

  test('WASM モードに切り替えても、利用者が準備を押すまで、モデルもライブラリも取得せず、事前計算へ戻せる。', async ({
    page,
  }) => {
    const heavyRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (
        url.includes('huggingface.co') ||
        url.includes('hf.co') ||
        url.includes('/onnxruntime-web/') ||
        url.endsWith('sokuto_wasm_bg.wasm')
      ) {
        heavyRequests.push(url);
      }
    });
    await pick(page, startsWith('WASM'));
    await expect(page.getByTestId('wasm-state')).toHaveText('準備前');
    await expect(page.getByTestId('wasm-download-note')).toContainText('MiB');
    await expect(
      page.getByRole('button', { name: /^同意して準備する/u }),
    ).toBeEnabled();
    await expect(page.getByRole('button', { name: '判定する' })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: /^同意して準備する/u }),
    ).toHaveCSS('cursor', 'pointer');
    await expect(page.getByRole('button', { name: '判定する' })).toHaveCSS(
      'cursor',
      'not-allowed',
    );
    await expect(page.getByTestId('wasm-mobile-warning')).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'WASMモードの注意' }),
    ).toContainText('スマートフォン, タブレット では推奨しません。');
    expect(heavyRequests).toEqual([]);
    await pick(page, startsWith('事前計算'));
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    expect(heavyRequests).toEqual([]);
  });

  test('準備を始めた直後に中断すると、準備前に戻り、もう一度準備を始められる。', async ({
    page,
  }) => {
    await pick(page, startsWith('WASM'));
    const prepare = page.getByRole('button', { name: /^同意して準備する/u });
    await prepare.click();
    await expect(page.getByTestId('wasm-state')).toHaveText('準備中');
    await expect(page.getByTestId('wasm-progress')).toBeVisible();
    // モデルの取得は数分かかるため、準備中のまま、中断のボタンを押せる。
    await page.getByRole('button', { name: '中断する' }).click();
    await expect(page.getByTestId('wasm-state')).toHaveText('準備前');
    await expect(prepare).toBeEnabled();
  });

  test('トップのページと Playground の目次のどちらから遷移しても、分離された文書として開く。', async ({
    page,
  }) => {
    for (const startPath of ['/', PLAYGROUND_INDEX_PATH]) {
      await page.goto(startPath);
      await markDocument(page);
      if (startPath === '/') {
        await page
          .getByRole('banner')
          .getByRole('link', { name: 'Playground' })
          .click();
        await expect(page).toHaveURL(new RegExp(`${PLAYGROUND_INDEX_PATH}$`));
      }
      await page
        .getByRole('link', { name: 'sokuto Playground を開く' })
        .click();
      await expect(page).toHaveURL(new RegExp(`${SOKUTO_PATH}$`));
      await page.waitForLoadState('load');
      // sokuto の Playground は Turnstile 用の CSP が加わるため、文書を読み込み直す。
      expect(await hasDocumentMark(page)).toBe(false);
      expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    }
  });

  test('スマートフォンの幅で WASM モードを開いても、横にはみ出さない。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await pick(page, startsWith('WASM'));
    await expect(page.getByTestId('wasm-state')).toHaveText('準備前');
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('保存したモデルを、確認を経て削除すると、次は取得する表示に戻る。', async ({
    page,
  }) => {
    // ページを開いた (同じオリジンの) 状態で、保存先に、モデルのファイルの代わりの小さな内容を入れる。
    // 保存済みかは、保存先にあるかだけで判定する (内容の検証は、準備のときに行う)。モデルの取得は行わない。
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
    await page.getByRole('button', { name: '保存したモデルを削除' }).click();
    await expect(page.getByText(/改めて/u)).toBeVisible();
    // 確認で「やめる」と、削除されない。
    await page.getByRole('button', { name: 'やめる' }).click();
    await expect(page.getByTestId('wasm-download-note')).toContainText(
      '保存されています',
    );
    await page.getByRole('button', { name: '保存したモデルを削除' }).click();
    await page.getByRole('button', { name: '削除する' }).click();
    await expect(page.getByTestId('wasm-download-note')).toContainText(
      '取得します',
    );
    await expect(
      page.getByRole('button', { name: '保存したモデルを削除' }),
    ).toHaveCount(0);
    const remaining = await page.evaluate(() => caches.keys());
    expect(remaining).not.toContain('sokuto-wasm-model');
  });

  test('候補と段階の入力欄が、内容に合わせて伸び、隠れる行が無い。', async ({
    page,
  }) => {
    await pick(page, startsWith('WASM'));
    for (const label of ['候補', '段階']) {
      const hidden = await page
        .getByLabel(label)
        .evaluateAll((fields) =>
          fields.map((field) => field.scrollHeight - field.clientHeight),
        );
      expect(hidden.length).toBeGreaterThan(0);
      for (const overflow of hidden) {
        expect(overflow).toBeLessThanOrEqual(0);
      }
    }
  });

  test.describe('スマートフォンの端末', () => {
    test.use({ userAgent: IPHONE_USER_AGENT });

    test('確認に応じるまで、準備を押せない。', async ({ page }) => {
      await pick(page, startsWith('WASM'));
      await expect(page.getByTestId('wasm-mobile-warning')).toBeVisible();
      await expect(page.getByTestId('wasm-mobile-warning')).toContainText(
        '推奨しません',
      );
      const prepare = page.getByRole('button', { name: /^同意して準備する/u });
      await expect(prepare).toBeDisabled();
      await page.getByLabel('推奨されないことを理解した上で、続ける。').check();
      await expect(prepare).toBeEnabled();
    });
  });
});
