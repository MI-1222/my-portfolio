/**
 * sokuto の Playground の E2E テスト。
 *
 * 事前計算の結果を引く画面を、Worker が付ける CSP と COOP / COEP のもとで実際に操作する。
 * 期待する値は、結果の JSON と例文のデータから求める。結果を作り直しても、テストの値を手で直さずに済む。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { precomputed } from '../src/data/sokuto/precomputedData';
import { SAMPLE_KINDS, samples } from '../src/data/sokuto/samples';
import { PLAYGROUND_INDEX_PATH, playgroundPath } from '../src/data/playgrounds';
import { evaluateExpectation } from '../src/lib/sokuto/expected';
import { availableGatingModes } from '../src/lib/sokuto/request';
import type { GatingMode, SokutoSample, Tier } from '../src/lib/sokuto/types';
import {
  probabilityRows,
  ROUTE_INFO,
  summarizeAnswer,
  TIER_LABELS,
} from '../src/lib/sokuto/view';
import {
  expect,
  gotoHydrated,
  hasDocumentMark,
  markDocument,
  test,
} from './fixtures';
import { MIN_TARGET_SIZE } from './targetSizes';
import { MOBILE_VIEWPORT } from './pageCases';

/** sokuto の Playground のパス。 */
const SOKUTO_PATH = playgroundPath('sokuto');

/** ゲーティングの設定の、画面での名前。 */
const MODE_LABELS: Readonly<Record<GatingMode, string>> = {
  default: '既定値',
  tuned: '調整後',
};

/** 結果の領域。 */
function results(page: Page): Locator {
  return page.getByRole('region', { name: '判定結果' });
}

/**
 * 先頭が一致する名前の正規表現を作る。名前の中の記号は、文字として一致させる。
 *
 * @param text 名前の先頭の文字列。
 * @returns 正規表現。
 */
function startsWith(text: string): RegExp {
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
async function pick(page: Page, name: string | RegExp): Promise<void> {
  const radio = page.getByRole('radio', {
    name,
    exact: typeof name === 'string',
  });
  await page.locator('label').filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

/**
 * 例文、階層、設定を選ぶ。選択肢はラジオボタンで、見える文字が名前になる。
 *
 * @param page 対象のページ。
 * @param sample 例文。
 * @param tier 階層。
 * @param mode ゲーティングの設定。
 */
async function choose(
  page: Page,
  sample: SokutoSample,
  tier: Tier,
  mode: GatingMode,
): Promise<void> {
  await pick(page, sample.title);
  // 幅の狭い画面では、判定の条件が畳まれている。
  const toggle = page.getByRole('button', { name: '条件を変える' });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) === 'false'
  ) {
    await toggle.click();
  }
  await pick(page, startsWith(TIER_LABELS[tier]));
  await pick(page, startsWith(MODE_LABELS[mode]));
}

/**
 * ライブ推論の状態の取得に、準備完了を模した応答を返す。通信は Worker に届かない。
 *
 * @param page 対象のページ。
 */
async function routeLiveReady(page: Page): Promise<void> {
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

test.describe('sokuto の Playground', () => {
  test.beforeEach(async ({ page }) => {
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
  });

  test('COOP / COEP で分離された文書として開く。', async ({ page }) => {
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });

  test('ライブ推論に切り替えると、停止スイッチが閉じた環境では一時停止中と表示し、事前計算へ戻せる。', async ({
    page,
    browserIssues,
  }) => {
    // 停止スイッチが閉じていると、状態の取得が 503 になり、ブラウザがその失敗をコンソールに出す。
    browserIssues.ignore(/\/api\/sokuto\/status/u);
    // 監視を先に登録し、ページを開き直してから、切り替え前の通信が無いことを確かめる。
    const sokutoRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (
        url.includes('/api/sokuto/') ||
        url.includes('challenges.cloudflare.com')
      ) {
        sokutoRequests.push(url);
      }
    });
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    expect(sokutoRequests).toEqual([]);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('一時停止中');
    expect(
      sokutoRequests.some((url) => url.includes('/api/sokuto/status')),
    ).toBe(true);
    await expect(page.getByRole('button', { name: '判定する' })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: '実行の準備' }),
    ).toBeDisabled();
    await pick(page, startsWith('事前計算'));
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
  });

  test('ライブ推論の入力欄で、質問を足して消して足しても、質問の ID が重複しない。', async ({
    page,
  }) => {
    // 準備完了の状態を模した応答で、入力欄を操作できる状態にする。通信は Worker に届かない。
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
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    const ids = page.getByLabel('質問のID');
    const first = await ids.count();
    await page.getByRole('button', { name: /^質問を追加/u }).click();
    await expect(ids).toHaveCount(first + 1);
    await page.getByRole('button', { name: 'この質問を削除' }).first().click();
    await page.getByRole('button', { name: /^質問を追加/u }).click();
    await expect(ids).toHaveCount(first + 1);
    const values = await ids.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    );
    expect(new Set(values).size).toBe(values.length);
  });

  test('ライブ推論で質問を削除すると、削除した位置に来た質問の枠にフォーカスが移り、他の欄は作り直されない。', async ({
    page,
  }) => {
    await routeLiveReady(page);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    const groups = page.getByRole('group', { name: /^質問\d/u });
    const ids = page.getByLabel('質問のID');
    await page.getByRole('button', { name: /^質問を追加/u }).click();
    await expect(groups).toHaveCount(3);
    const [, secondId, thirdId] = await ids.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    );
    // 残る欄の DOM 要素に印を付け、削除の後も同じ要素であることを確かめる。
    await groups
      .nth(1)
      .evaluate((element) => element.setAttribute('data-mark', 'second'));
    await groups
      .nth(2)
      .evaluate((element) => element.setAttribute('data-mark', 'third'));

    // 先頭を削除すると、先頭の位置に来た元の 2 番目へ移る。
    await groups
      .first()
      .getByRole('button', { name: 'この質問を削除' })
      .click();
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).toBeFocused();
    await expect(groups.first()).toHaveAttribute('data-mark', 'second');
    await expect(groups.last()).toHaveAttribute('data-mark', 'third');
    await expect(ids.first()).toHaveValue(secondId!);

    // 末尾を削除すると、残った末尾へ移る。1 つになると削除のボタンが消えるが、フォーカスは失われない。
    await groups.last().getByRole('button', { name: 'この質問を削除' }).click();
    await expect(groups).toHaveCount(1);
    await expect(groups.first()).toBeFocused();
    await expect(groups.first()).toHaveAttribute('data-mark', 'second');
    await expect(ids).toHaveValue(secondId!);
    expect(thirdId).not.toBe(secondId);
  });

  test('入力中の下書きは、事前計算や WASM に切り替えて戻しても残り、ライブ推論と WASM で共有される。', async ({
    page,
  }) => {
    await routeLiveReady(page);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    const state = page.getByLabel('State (状況の文)');
    const draftText = '切り替えても残る下書き。';
    await state.fill(draftText);
    await page.getByLabel('質問のID').first().fill('keepme');

    await pick(page, startsWith('事前計算'));
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    await pick(page, startsWith('ライブ推論'));
    await expect(state).toHaveValue(draftText);
    await expect(page.getByLabel('質問のID').first()).toHaveValue('keepme');

    await pick(page, startsWith('WASM'));
    await expect(state).toHaveValue(draftText);
    await expect(page.getByLabel('質問のID').first()).toHaveValue('keepme');

    // WASM で編集した内容 (質問の追加と種類、指示文を含む) も、他のモードへ移って戻しても残る。
    const wasmText = 'WASM で書いた下書き。';
    await state.fill(wasmText);
    await page.getByRole('button', { name: /^質問を追加/u }).click();
    await page.getByLabel('種類').last().selectOption('noul');
    await page.getByLabel('指示文').last().fill('追加した質問の指示文。');
    await pick(page, startsWith('事前計算'));
    await pick(page, startsWith('WASM'));
    await expect(state).toHaveValue(wasmText);
    await expect(page.getByLabel('質問のID')).toHaveCount(3);
    await expect(page.getByLabel('種類').last()).toHaveValue('noul');
    await expect(page.getByLabel('指示文').last()).toHaveValue(
      '追加した質問の指示文。',
    );
    await pick(page, startsWith('ライブ推論'));
    await expect(state).toHaveValue(wasmText);
    await expect(page.getByLabel('質問のID')).toHaveCount(3);
  });

  test('入力の誤りの表示は、別のモードへ切り替えると消える。', async ({
    page,
  }) => {
    await routeLiveReady(page);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await page.getByLabel('State (状況の文)').fill('');
    await page.getByRole('button', { name: '判定する' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toBeVisible();

    await pick(page, startsWith('WASM'));
    await expect(page.getByLabel('State (状況の文)')).toBeVisible();
    await expect(alert).toHaveCount(0);
  });

  test('ライブ推論の質問の ID と段階の説明の入力欄は、文字列を書き換える自動の動作を無効にしている。', async ({
    page,
  }) => {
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
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');

    const fields = [
      ...(await page.getByLabel('質問のID').all()),
      ...(await page.locator('textarea[id$="-criteria"]').all()),
    ];
    // 質問の ID の欄と、段階の説明の欄の両方が、検査の対象に含まれる。
    expect(await page.getByLabel('質問のID').count()).toBeGreaterThan(0);
    expect(
      await page.locator('textarea[id$="-criteria"]').count(),
    ).toBeGreaterThan(0);
    for (const field of fields) {
      await expect(field).toHaveAttribute('autocomplete', 'off');
      await expect(field).toHaveAttribute('autocapitalize', 'off');
      await expect(field).toHaveAttribute('autocorrect', 'off');
      await expect(field).toHaveAttribute('spellcheck', 'false');
    }
  });

  test('ライブ推論で、準備から判定までを行うと、結果が表示され、残りの回数が減る。', async ({
    page,
  }) => {
    // Worker と Turnstile を模した応答で、画面の流れだけを確かめる。
    const sample = samples[0]!;
    const entry = precomputed.results.find(
      (item) =>
        item.sampleId === sample.id &&
        item.request.tier === 'tier1' &&
        item.gatingMode === 'default',
    )!;
    let warmedUp = false;
    let judgeBody: { gatingMode?: unknown; questions?: unknown } = {};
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
    await page.route('**/api/sokuto/judge', (route) => {
      judgeBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(entry.response),
      });
    });
    await page.route('https://challenges.cloudflare.com/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: `window.turnstile = {
          render: (_container, options) => {
            setTimeout(() => options.callback('test-token'), 0);
            return 'widget';
          },
          remove: () => {},
        };`,
      }),
    );
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('停止中');
    await page.getByRole('button', { name: '実行の準備' }).click();
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await expect(page.getByText('残りの判定:')).toContainText('20');
    await page.getByRole('button', { name: '判定する' }).click();
    for (const [id, question] of Object.entries(sample.questions)) {
      const article = results(page).getByRole('article', {
        name: new RegExp(`^${id}`, 'u'),
      });
      await expect(
        article.getByText(
          summarizeAnswer(question, entry.response.answers[id]!),
          { exact: true },
        ),
      ).toBeVisible();
    }
    await expect(page.getByText('残りの判定:')).toContainText('19');
    expect(judgeBody.gatingMode).toBe('default');
    expect(Object.keys(judgeBody)).toEqual(
      expect.arrayContaining(['state', 'questions', 'gatingMode']),
    );
  });

  test('ライブ推論で、判定の後にゲーティングの設定を変えると、結果が前の設定のものだと示し、判定し直すと消える。', async ({
    page,
  }) => {
    const sample = samples[0]!;
    const entry = precomputed.results.find(
      (item) =>
        item.sampleId === sample.id &&
        item.request.tier === 'tier1' &&
        item.gatingMode === 'default',
    )!;
    const sentModes: unknown[] = [];
    let releaseJudge: (() => void) | undefined;
    let hold = false;
    await routeLiveReady(page);
    await page.route('**/api/sokuto/judge', async (route) => {
      const body = route.request().postDataJSON() as { gatingMode?: unknown };
      sentModes.push(body.gatingMode);
      if (hold) {
        await new Promise<void>((resolve) => {
          releaseJudge = resolve;
        });
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(entry.response),
      });
    });
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await page.getByRole('button', { name: '判定する' }).click();
    await expect(results(page).getByRole('article').first()).toBeVisible();
    const notice = page.getByTestId('stale-result-notice');
    await expect(notice).toHaveCount(0);

    await pick(page, startsWith('調整後'));
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(
      'ゲーティングの設定が「既定値」のときのものです',
    );
    await expect(notice).toContainText('いまの「調整後」');

    // 元の設定に戻せば、結果はいまの設定のものに戻る。
    await pick(page, startsWith('既定値'));
    await expect(notice).toHaveCount(0);

    // 判定し直すと、いまの設定で判定され、注意は消える。
    await pick(page, startsWith('調整後'));
    await expect(notice).toBeVisible();
    await page.getByRole('button', { name: '判定する' }).click();
    await expect.poll(() => sentModes).toEqual(['default', 'tuned']);
    await expect(results(page).getByRole('article').first()).toBeVisible();
    await expect(notice).toHaveCount(0);

    // 逆向きでも、判定したときの設定を示す。
    await pick(page, startsWith('既定値'));
    await expect(notice).toContainText(
      'ゲーティングの設定が「調整後」のときのものです',
    );
    await expect(notice).toContainText('いまの「既定値」');

    // 判定の途中では、結果が無いため示さない。応答が届くと、判定したときの設定と比べて示す。
    hold = true;
    await page.getByRole('button', { name: '判定する' }).click();
    await expect(
      results(page).getByText('結果を読み込んでいます。'),
    ).toBeVisible();
    await pick(page, startsWith('調整後'));
    await expect(notice).toHaveCount(0);
    await expect.poll(() => releaseJudge !== undefined).toBe(true);
    releaseJudge!();
    await expect(results(page).getByRole('article').first()).toBeVisible();
    await expect(notice).toContainText('「既定値」のときのものです');
  });

  test('ライブ推論で、判定が失敗した後にゲーティングの設定を変えても、エラーの表示に結果の注意を重ねない。', async ({
    page,
    browserIssues,
  }) => {
    // 判定の失敗 (500) は、ブラウザがコンソールに出す。
    browserIssues.ignore(/\/api\/sokuto\/judge/u);
    await routeLiveReady(page);
    await page.route('**/api/sokuto/judge', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'internal' }),
      }),
    );
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    await page.getByRole('button', { name: '判定する' }).click();
    await expect(results(page).getByRole('alert')).toBeVisible();

    await pick(page, startsWith('調整後'));
    await expect(results(page).getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('stale-result-notice')).toHaveCount(0);
  });

  test('例文は、分類ごとに並び、すべて選べる。', async ({ page }) => {
    for (const { label } of SAMPLE_KINDS) {
      await expect(
        page.getByRole('group', { name: startsWith(label) }),
      ).toBeVisible();
    }
    for (const sample of samples) {
      await expect(
        page.getByRole('radio', { name: sample.title, exact: true }),
      ).toBeEnabled();
    }
    await expect(
      page.getByRole('radio', { name: samples[0]!.title }),
    ).toBeChecked();
  });

  test('例文、階層、設定のすべての組で、保存した結果の要点が表示される。', async ({
    page,
  }) => {
    for (const sample of samples) {
      for (const tier of ['tier1', 'tier2'] as const) {
        for (const mode of availableGatingModes(tier)) {
          await choose(page, sample, tier, mode);
          const entry = precomputed.results.find(
            (item) =>
              item.sampleId === sample.id &&
              item.request.tier === tier &&
              item.gatingMode === mode,
          );
          expect(entry, `${sample.id} / ${tier} / ${mode}`).toBeDefined();
          for (const [id, question] of Object.entries(sample.questions)) {
            const answer = entry!.response.answers[id]!;
            const article = results(page).getByRole('article', {
              name: new RegExp(`^${id}`, 'u'),
            });
            const label = `${sample.id} / ${tier} / ${mode} / ${id}`;
            await expect(
              article.getByText(summarizeAnswer(question, answer), {
                exact: true,
              }),
              label,
            ).toBeVisible();

            // 例文に決めた想定と、回答との比較。
            const expected = sample.expected?.[id];
            expect(expected, `${label} の想定の定義`).toBeDefined();
            const view = evaluateExpectation(expected!, answer);
            const expectation = article.getByTestId('expectation');
            await expect(expectation, `${label} の想定`).toContainText(
              view.text,
            );
            if (view.verdictLabel === undefined) {
              await expect(
                expectation.locator('[data-verdict]'),
                `${label} の比較`,
              ).toHaveCount(0);
            } else {
              await expect(
                expectation.locator('[data-verdict]'),
                `${label} の比較`,
              ).toContainText(view.verdictLabel);
            }

            // 確率の棒グラフ (先頭の行は確率が最大) と、ゲーティングの経路、OOD、エネルギー。
            const top = probabilityRows(question, answer)[0];
            if (top !== undefined) {
              const style = await article
                .locator('li')
                .first()
                .locator('[style*="width"]')
                .getAttribute('style');
              // ブラウザが幅の小数を丸めるため、許容誤差を持たせて比べる。
              expect(
                Number.parseFloat(
                  /width:\s*([\d.]+)%/u.exec(style ?? '')?.[1] ?? '',
                ),
                `${label} の棒`,
              ).toBeCloseTo(top.probability * 100, 2);
            }
            const gating = answer.gating;
            expect(gating, label).toBeDefined();
            await expect(
              article.locator('li[aria-current="step"]'),
              `${label} の経路`,
            ).toContainText(ROUTE_INFO[gating!.route].label);
            if (answer.type === 'choice') {
              await expect(
                article.locator('p', { hasText: 'OOD:' }),
                `${label} の OOD`,
              ).toContainText(gating!.is_ood ? '該当(' : '該当せず');
              await expect(
                article.getByText(gating!.energy!.toFixed(3), { exact: true }),
                `${label} のエネルギー`,
              ).toBeVisible();
            }
          }
        }
      }
    }
  });

  test('例文を選ぶと、State と質問が入れ替わる。', async ({ page }) => {
    const second = samples[1]!;
    await pick(page, second.title);
    await expect(
      page.getByRole('heading', { name: `入力: ${second.title}` }),
    ).toBeVisible();
    await expect(page.getByText(second.state, { exact: true })).toBeVisible();
    await expect(
      page.getByText(samples[0]!.state, { exact: true }),
    ).toHaveCount(0);
  });

  test('Tier 2 には「調整後」の設定が無く、選べない。', async ({ page }) => {
    await pick(page, /^調整後/u);

    await pick(page, startsWith('Tier 2'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /^既定値/u })).toBeChecked();
    await expect(page.getByText('Tier 2 には用意していない')).toBeVisible();

    await pick(page, startsWith('Tier 1'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeEnabled();
  });

  test('結果に、確率の棒グラフとゲーティングの経路、実行環境の注記が出る。', async ({
    page,
  }) => {
    const panel = results(page);
    await expect(panel.getByText('ゲーティングの経路').first()).toBeVisible();
    await expect(panel.getByText('サーバー内の時間')).toBeVisible();
    await expect(panel.getByText(/^HTTP \d/u)).toBeVisible();
    await expect(panel.getByTestId('results-reading-note')).toContainText(
      '正解かどうかは判定しません',
    );
    await expect(panel.getByTestId('expectation-note')).toContainText(
      '正解のデータではありません',
    );

    const notes = page.getByRole('region', { name: '結果の読み方' });
    await expect(
      notes.getByText('当てはまる候補がある入力でも', { exact: false }),
    ).toBeVisible();
    await expect(
      notes.getByText('Apple M4 Pro', { exact: false }),
    ).toBeVisible();
    await expect(
      notes.getByText(precomputed.meta.referenceTime, { exact: false }),
    ).toBeVisible();
    await expect(notes.getByText(/130M-FP32, 310M-FP32/u)).toBeVisible();
    await expect(
      notes.getByRole('link', { name: '精度と確率較正の文書' }),
    ).toHaveAttribute(
      'href',
      'https://github.com/MI-1222/sokuto/blob/main/docs/benchmarks/accuracy-calibration.md',
    );
  });

  test('スマートフォンの幅で、すべての例文を両方の階層で開いても、横にはみ出さない。', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    for (const sample of samples) {
      for (const tier of ['tier1', 'tier2'] as const) {
        await choose(page, sample, tier, 'default');
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${sample.id} / ${tier}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('調整後を選んだまま Tier 2 を経由しても、Tier 1 に戻すと調整後に戻る。', async ({
    page,
  }) => {
    await pick(page, startsWith('調整後'));
    await pick(page, startsWith('Tier 2'));
    await expect(page.getByRole('radio', { name: /^既定値/u })).toBeChecked();
    await pick(page, startsWith('Tier 1'));
    await expect(page.getByRole('radio', { name: /^調整後/u })).toBeChecked();
  });

  test('キーボードの矢印で、同じ群の選択が移る。', async ({ page }) => {
    const first = page.getByRole('radio', {
      name: samples[0]!.title,
      exact: true,
    });
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('radio', { name: samples[1]!.title, exact: true }),
    ).toBeChecked();
  });
});

/** スマートフォンの User-Agent (`classifyDevice` が `mobile` と判定する値)。 */
const IPHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/** 縦積みの順序を確かめる、スマートフォンの画面。 */
const PHONE_VIEWPORT = { width: 390, height: 664 };

/**
 * 要素の上端の、文書の上端からの位置を返す。
 *
 * @param target 測る要素。
 * @returns 位置 (px)。
 */
async function documentTop(target: Locator): Promise<number> {
  return target.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
}

test.describe('sokuto の Playground の事前計算モードの縦積み', () => {
  test.describe('スマートフォンの幅', () => {
    test.use({ viewport: PHONE_VIEWPORT });

    test.beforeEach(async ({ page }) => {
      await gotoHydrated(page, SOKUTO_PATH);
      await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    });

    test('例文、判定の条件、判定結果、入力の順に並ぶ。', async ({ page }) => {
      const tops = [
        await documentTop(page.locator('#sokuto-samples-heading')),
        await documentTop(page.locator('#sokuto-conditions-heading')),
        await documentTop(page.locator('#sokuto-results-heading')),
        await documentTop(page.locator('#sokuto-input-heading')),
      ];
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      expect(new Set(tops).size).toBe(4);
    });

    test('判定の条件は畳まれていて、現在の条件が見え、開くと選べる。', async ({
      page,
    }) => {
      const toggle = page.getByRole('button', { name: '条件を変える' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier1} / ${MODE_LABELS.default}`,
      );
      await expect(
        page.getByRole('radio', { name: startsWith('調整後') }),
      ).toBeHidden();

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await pick(page, startsWith('調整後'));
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier1} / ${MODE_LABELS.tuned}`,
      );

      // Tier 2 には「調整後」が無いため、いまの設定は「既定値」として示す。
      await toggle.click();
      await pick(page, startsWith(TIER_LABELS.tier2));
      await expect(page.getByTestId('conditions-summary')).toHaveText(
        `現在: ${TIER_LABELS.tier2} / ${MODE_LABELS.default}`,
      );
    });

    test('どの例文からも、最初の質問の結果まで、画面の高さの 1.4 倍以内である。', async ({
      page,
    }) => {
      for (const sample of samples) {
        const label = page.locator('label').filter({
          has: page.getByRole('radio', { name: sample.title, exact: true }),
        });
        await label.click();
        // 結果の位置は、選んだ例文の結果の長さで変わるため、選ぶたびに測る。
        const answerTop = await documentTop(
          page
            .getByRole('region', { name: '判定結果' })
            .getByRole('article')
            .first(),
        );
        const distance = answerTop - (await documentTop(label));
        expect(distance, `${sample.title} から結果まで`).toBeLessThanOrEqual(
          PHONE_VIEWPORT.height * 1.4,
        );
      }
    });
  });

  test('判定の条件の開閉ボタンは、幅 1023px まで出て、1024px で消える。', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1023, height: 800 });
    await gotoHydrated(page, SOKUTO_PATH);
    await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
    const toggle = page.getByRole('button', { name: '条件を変える' });
    await expect(toggle).toBeVisible();
    // タップ対象は、幅 640px 未満で 44px 以上にする。
    await page.setViewportSize({ width: 639, height: 800 });
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(
      MIN_TARGET_SIZE,
    );
    await page.setViewportSize({ width: 1024, height: 800 });
    await expect(toggle).toBeHidden();
    await expect(
      page.getByRole('radio', { name: startsWith('調整後') }),
    ).toBeVisible();
  });

  test.describe('広い画面', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('左に例文と入力、右に判定の条件と結果が並び、条件は畳まれない。', async ({
      page,
    }) => {
      await gotoHydrated(page, SOKUTO_PATH);
      await expect(page.getByText('事前計算の結果を表示中。')).toBeVisible();
      await expect(
        page.getByRole('button', { name: '条件を変える' }),
      ).toBeHidden();
      await expect(
        page.getByRole('radio', { name: startsWith('調整後') }),
      ).toBeVisible();
      await pick(page, startsWith('調整後'));
      const picker = page.locator('#sokuto-samples-heading');
      const detail = page.locator('#sokuto-input-heading');
      const conditions = page.locator('#sokuto-conditions-heading');
      const resultsHeading = page.locator('#sokuto-results-heading');
      const left = (await picker.boundingBox())!.x;
      const right = (await conditions.boundingBox())!.x;
      expect(right).toBeGreaterThan(left + 200);
      expect((await detail.boundingBox())!.x).toBeCloseTo(left, 0);
      expect((await resultsHeading.boundingBox())!.x).toBeCloseTo(right, 0);
      expect(await documentTop(detail)).toBeGreaterThan(
        await documentTop(picker),
      );
      expect(await documentTop(resultsHeading)).toBeGreaterThan(
        await documentTop(conditions),
      );
    });
  });
});

test.describe('sokuto の Playground のライブ推論と WASM の縦積み', () => {
  /** モードごとの、状態、判定の条件、結果の見出しの ID。入力の見出しは共通である。 */
  const MODES = [
    {
      name: 'ライブ推論',
      radio: 'ライブ推論',
      status: '#sokuto-live-status-heading',
      conditions: '#sokuto-live-conditions-heading',
      results: '#sokuto-live-results-heading',
    },
    {
      name: 'WASM',
      radio: 'WASM',
      status: '#sokuto-wasm-status-heading',
      conditions: '#sokuto-wasm-conditions-heading',
      results: '#sokuto-wasm-results-heading',
    },
  ] as const;

  for (const mode of MODES) {
    test.describe(`${mode.name}`, () => {
      test.describe('スマートフォンの幅', () => {
        test.use({ viewport: PHONE_VIEWPORT });

        test('状態、判定の条件、入力、判定する、結果の順に並ぶ。', async ({
          page,
          browserIssues,
        }) => {
          browserIssues.ignore(/\/api\/sokuto\/status/u);
          await gotoHydrated(page, SOKUTO_PATH);
          await pick(page, startsWith(mode.radio));
          const tops = [
            await documentTop(page.locator(mode.status)),
            await documentTop(page.locator(mode.conditions)),
            await documentTop(page.locator('#sokuto-live-input-heading')),
            await documentTop(page.getByRole('button', { name: /^判定/u })),
            await documentTop(page.locator(mode.results)),
          ];
          expect(tops).toEqual([...tops].sort((a, b) => a - b));
          expect(new Set(tops).size).toBe(5);
        });
      });

      test('2 列になるのは、幅 1024px 以上である。', async ({
        page,
        browserIssues,
      }) => {
        browserIssues.ignore(/\/api\/sokuto\/status/u);
        await page.setViewportSize({ width: 1023, height: 800 });
        await gotoHydrated(page, SOKUTO_PATH);
        await pick(page, startsWith(mode.radio));
        const xOf = async (selector: string): Promise<number> =>
          (await page.locator(selector).boundingBox())!.x;
        expect(await xOf(mode.conditions)).toBeCloseTo(
          await xOf(mode.status),
          0,
        );
        await page.setViewportSize({ width: 1024, height: 800 });
        expect(await xOf(mode.conditions)).toBeGreaterThan(
          (await xOf(mode.status)) + 200,
        );
      });

      test.describe('広い画面', () => {
        test.use({ viewport: { width: 1280, height: 800 } });

        test('左に状態と入力、右に判定の条件と結果が並ぶ。', async ({
          page,
          browserIssues,
        }) => {
          browserIssues.ignore(/\/api\/sokuto\/status/u);
          await gotoHydrated(page, SOKUTO_PATH);
          await pick(page, startsWith(mode.radio));
          const status = (await page.locator(mode.status).boundingBox())!;
          const input = (await page
            .locator('#sokuto-live-input-heading')
            .boundingBox())!;
          const conditions = (await page
            .locator(mode.conditions)
            .boundingBox())!;
          const results = (await page.locator(mode.results).boundingBox())!;
          expect(conditions.x).toBeGreaterThan(status.x + 200);
          expect(input.x).toBeCloseTo(status.x, 0);
          expect(results.x).toBeCloseTo(conditions.x, 0);

          // 各列の中は、枠の間隔 (24px) で続く。2 列を 1 つの格子に流すと、行の高さがそろい、余白が空く。
          const GAP = 24;
          const bottomOf = async (heading: string): Promise<number> =>
            page
              .locator(heading)
              .locator('xpath=ancestor::section')
              .evaluate(
                (element) =>
                  element.getBoundingClientRect().bottom + window.scrollY,
              );
          const topOf = async (heading: string): Promise<number> =>
            page
              .locator(heading)
              .locator('xpath=ancestor::section')
              .evaluate(
                (element) =>
                  element.getBoundingClientRect().top + window.scrollY,
              );
          expect(
            await topOf('#sokuto-live-input-heading'),
            '入力の枠は、状態の枠の 24px 下',
          ).toBeCloseTo((await bottomOf(mode.status)) + GAP, 0);
          expect(
            await topOf(mode.results),
            '結果の枠は、条件の枠の 24px 下',
          ).toBeCloseTo((await bottomOf(mode.conditions)) + GAP, 0);
        });
      });
    });
  }
});

test.describe('sokuto のライブ推論の判定の完了後の画面の移動', () => {
  const sample = samples[0]!;
  const entry = precomputed.results.find(
    (item) =>
      item.sampleId === sample.id &&
      item.request.tier === 'tier1' &&
      item.gatingMode === 'default',
  )!;

  /**
   * 判定の応答を差し替え、ライブ推論を開く。
   *
   * @param page 対象のページ。
   * @param failure 判定を失敗させる場合の、応答の状態と code。省略すると成功する。
   */
  async function openLive(
    page: Page,
    failure?: { status: number; code: string },
  ): Promise<void> {
    await routeLiveReady(page);
    await page.route('**/api/sokuto/judge', (route) =>
      route.fulfill(
        failure === undefined
          ? {
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(entry.response),
            }
          : {
              status: failure.status,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: failure.code, message: '失敗。' },
              }),
            },
      ),
    );
    await gotoHydrated(page, SOKUTO_PATH);
    await pick(page, startsWith('ライブ推論'));
    await expect(page.getByTestId('live-state')).toHaveText('準備完了');
    // フォントの読み込みによる、行の折り返しの変化 (位置のずれ) を待つ。
    await page.evaluate(() => document.fonts.ready);
  }

  /** 結果の見出しの上端の、画面の上端からの位置。 */
  async function headingTop(page: Page): Promise<number> {
    return results(page)
      .getByRole('heading', { name: '判定結果' })
      .evaluate((element) => element.getBoundingClientRect().top);
  }

  /**
   * 走っている CSS の遷移が、すべて終わるまで待つ。
   *
   * 動きを減らす設定の CSS は、全要素の遷移の時間を 0.01ms にする。
   * 遷移の対象の既定は全プロパティのため、行の追加で変わる余白も、後のフレームで反映される。
   * 待たずに位置を測ると、直後に数 px 動く。
   * 動いている間のクリックは、Playwright が画面を移してやり直すことがあり、見出しの位置が大きく変わる。
   */
  async function waitForTransitions(page: Page): Promise<void> {
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((animation) => !(animation instanceof CSSTransition)),
    );
  }

  /**
   * 結果の見出しの上端が、画面の上端から `top` の位置に来るよう、画面を移す。
   * スクロール量は整数に丸まりうるため、1px までのずれは許す。
   *
   * @param page 対象のページ。
   * @param top 見出しの上端の位置 (px)。
   */
  async function placeResultsHeading(page: Page, top: number): Promise<void> {
    await waitForTransitions(page);
    const current = await headingTop(page);
    await page.evaluate((delta) => window.scrollBy(0, delta), current - top);
    expect(Math.abs((await headingTop(page)) - top)).toBeLessThanOrEqual(1);
  }

  /** 描画の後の処理が終わるまで待つ (2 フレーム)。 */
  async function settle(page: Page): Promise<void> {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  }

  test.describe('スマートフォンの幅', () => {
    test.use({ viewport: PHONE_VIEWPORT });

    // 結果の見出しが、この位置より下 (画面の高さから 120px を引いた位置より下) にあれば、移す。
    const REVEAL_LIMIT = PHONE_VIEWPORT.height - 120;

    test('判定が完了したとき、結果の見出しが画面の外にあれば、画面の中に入る。', async ({
      page,
    }) => {
      // 動きを止める設定では、即座に移る。移動の途中の位置を測らずに済む。
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      // 結果の見出しが、画面の下端の外にある。
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await expect
        .poll(async () => {
          const top = await headingTop(page);
          return top >= 65 && top <= REVEAL_LIMIT;
        })
        .toBe(true);
    });

    test('判定が失敗したとき、エラーの表示が画面の外にあれば、画面の中の読める位置に入る。', async ({
      page,
      browserIssues,
    }) => {
      browserIssues.ignore(/\/api\/sokuto\/judge/u);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      // 3 行になる、最も長いエラー文。
      await openLive(page, { status: 429, code: 'session_limit' });
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      const alert = results(page).getByRole('alert');
      await expect(alert).toBeVisible();
      await expect(alert).toBeInViewport({ ratio: 1 });
      // 固定ヘッダー (65px) に隠れない。
      expect(
        await alert.evaluate((element) => element.getBoundingClientRect().top),
      ).toBeGreaterThanOrEqual(65);
    });

    test('結果の見出しが画面の中の読める位置にあるときは、画面を移さない。', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      await placeResultsHeading(page, 300);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await settle(page);
      // 見出しが、画面の中の同じ位置に残る。数 px のずれは許す。移したのであれば、見出しは画面の上端近くへ動く。
      expect(Math.abs((await headingTop(page)) - 300)).toBeLessThan(16);
    });

    test('2 回目の判定でも、結果の見出しが画面の外にあれば移す。', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLive(page);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect(results(page).getByRole('article').first()).toBeAttached();
      await settle(page);
      await placeResultsHeading(page, PHONE_VIEWPORT.height + 40);
      await page.getByRole('button', { name: '判定する' }).click();
      await expect
        .poll(async () => {
          const top = await headingTop(page);
          return top >= 65 && top <= REVEAL_LIMIT;
        })
        .toBe(true);
    });
  });
});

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
