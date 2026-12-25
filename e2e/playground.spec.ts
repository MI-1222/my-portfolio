/**
 * fidelogic-vault の Playground の E2E テスト。
 *
 * Worker が付ける COOP / COEP と Wasm 用の CSP のもとで、配布物の SDK と Wasm を実際に動かす。
 * 利用者のパネルの一連の操作、攻撃者のパネル (ファイルを読む・書く攻撃と API の攻撃)、無操作の期限による自動施錠、
 * Wasm を実行するパスの境界をまたぐページ遷移を検査する。
 * CSP の違反とコンソールのエラーが無いことは、fixture がテストごとに確かめる。
 */
import type { Locator, Page } from '@playwright/test';
import { PLAYGROUND_INDEX_PATH, playgroundPath } from '../src/data/playgrounds';
import { expect, hasDocumentMark, markDocument, test } from './fixtures';

/** fidelogic-vault の Playground のパス。 */
const VAULT_PATH = playgroundPath('fidelogic-vault');

/** 検証用の仮のマスターパスワード。 */
const PASSWORD = 'e2e-correct-password';

/**
 * SDK の既定の無操作の期限 (300 秒) に、まだ届かない時間。
 * SDK は実際に経った時間も経過に数えるため、テストの処理にかかる実時間の分 (5 秒) の余裕を残す。
 */
const BEFORE_IDLE_LIMIT_MS = 295_000;

/** {@link BEFORE_IDLE_LIMIT_MS} の後に進めると、期限を確実に超える時間。 */
const PAST_IDLE_LIMIT_MS = 6_000;

/** リカバリーコードの表示の形。5 文字の組を、ハイフンでつないだ 6 組。 */
const RECOVERY_CODE_PATTERN = /^[0-9A-Z]{5}(-[0-9A-Z]{5}){5}$/;

/** 実時間で数秒かかる攻撃 (無操作の期限を待つものなど) の、結果を待つ上限。 */
const SLOW_ATTACK_TIMEOUT_MS = 20_000;

/**
 * 時計を進めた後に、ページの中の処理 (SDK の Worker との通信) が進むのを待つ実時間。
 * 「まだ施錠しない」ことを確かめるために、処理の機会を与えてから表示を読む。
 */
const SETTLE_MS = 500;

/** 利用者のパネル。 */
function userPanel(page: Page): Locator {
  return page.getByRole('region', { name: '利用者のパネル' });
}

/** 利用者のパネルの、結果の表示。 */
function userStatus(page: Page): Locator {
  return userPanel(page).getByRole('status');
}

/**
 * 攻撃者のパネルの、題名が一致するカード。
 *
 * @param page 対象のページ。
 * @param title カードの見出し。
 */
function attackCard(page: Page, title: string): Locator {
  return page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}

/** SDK と Wasm の読み込みが終わるまで待つ。 */
async function waitForSdk(page: Page): Promise<void> {
  await expect(userStatus(page)).toContainText(
    'SDK の読み込みに成功。Vault を作成できます。',
  );
}

/**
 * Vault を作成し、リカバリーコードの確認を済ませて、施錠中の状態にする。
 *
 * @returns 表示されたリカバリーコード。
 */
async function createVault(page: Page): Promise<string> {
  const panel = userPanel(page);
  await panel.getByLabel('マスターパスワード').fill(PASSWORD);
  await panel.getByRole('button', { name: '作成' }).click();

  const confirm = panel.getByRole('button', { name: '控えた' });
  await expect(confirm).toBeVisible();
  const recoveryCode =
    (await panel.getByText(RECOVERY_CODE_PATTERN).textContent()) ?? '';
  await confirm.click();

  await expect(userStatus(page)).toContainText('Vault の作成に成功。');
  await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();
  return recoveryCode.trim();
}

/**
 * パスワードで解錠を試みる。
 *
 * @param secret 入力する秘密。
 */
async function submitUnlock(page: Page, secret: string): Promise<void> {
  const panel = userPanel(page);
  await panel.getByLabel('マスターパスワード').fill(secret);
  await panel.getByRole('button', { name: '解錠' }).click();
}

/** 正しいパスワードで解錠し、解錠中になるまで待つ。 */
async function unlock(page: Page): Promise<void> {
  await submitUnlock(page, PASSWORD);
  await expect(userStatus(page)).toContainText('解錠に成功。');
  await expect(
    userPanel(page).getByText('解錠中', { exact: true }),
  ).toBeVisible();
}

test.describe('直接開いた場合', () => {
  test('オリジンが分離され、再読み込みせずに SDK と Wasm を読み込める。', async ({
    page,
  }) => {
    const documentRequests: string[] = [];
    page.on('request', (request) => {
      if (
        request.resourceType() === 'document' &&
        request.frame() === page.mainFrame()
      ) {
        documentRequests.push(request.url());
      }
    });

    await page.goto(VAULT_PATH);
    await waitForSdk(page);

    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    expect(documentRequests).toHaveLength(1);
  });

  test('Vault の作成、解錠、エントリの追加、保存、施錠ができる。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);

    const recoveryCode = await createVault(page);
    expect(recoveryCode).toMatch(RECOVERY_CODE_PATTERN);

    await unlock(page);
    await expect(panel.getByText('エントリ (0 件)')).toBeVisible();
    await expect(panel.getByText('変更なし')).toBeVisible();

    await panel.getByLabel('タイトル').fill('e2e-entry');
    await panel.getByLabel('ユーザー名').fill('e2e-user');
    await panel.getByRole('button', { name: '追加' }).click();
    await expect(panel.getByText('エントリ (1 件)')).toBeVisible();
    await expect(panel.getByText('e2e-entry', { exact: true })).toBeVisible();
    await expect(panel.getByText('保存していない変更あり')).toBeVisible();

    await panel.getByRole('button', { name: '保存' }).click();
    await expect(userStatus(page)).toContainText('保存に成功。世代は 2');
    await expect(panel.getByText('変更なし')).toBeVisible();

    await panel.getByRole('button', { name: '施錠' }).click();
    await expect(panel.getByText('施錠中', { exact: true })).toBeVisible();

    // リカバリーコードでも解錠でき、保存したエントリが残っている。
    await panel.getByRole('button', { name: 'リカバリーコード' }).click();
    await panel.getByLabel('リカバリーコード').fill(recoveryCode);
    await panel.getByRole('button', { name: '解錠' }).click();
    await expect(userStatus(page)).toContainText(
      '解錠に成功。エントリは 1 件。',
    );
  });

  test('誤ったパスワードでは解錠できない。', async ({ page }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);

    await submitUnlock(page, 'e2e-wrong-password');

    await expect(userStatus(page)).toHaveAttribute(
      'data-code',
      'authenticationFailed',
    );
    await expect(
      userPanel(page).getByText('施錠中', { exact: true }),
    ).toBeVisible();
  });

  test('無操作の期限の直前までは解錠中のままで、期限を過ぎると自動で施錠する。', async ({
    page,
  }) => {
    // SDK の経過時間の通知は 1 秒ごとのタイマーで行うため、読み込みの前に時計を差し替える。
    await page.clock.install();
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);
    await unlock(page);

    await page.clock.fastForward(BEFORE_IDLE_LIMIT_MS);
    await page.waitForTimeout(SETTLE_MS);
    await expect(
      userPanel(page).getByText('解錠中', { exact: true }),
    ).toBeVisible();

    await page.clock.fastForward(PAST_IDLE_LIMIT_MS);
    await expect(userStatus(page)).toContainText(
      '無操作の期限か再認証の連続失敗により、自動で施錠。',
    );
    await expect(
      userPanel(page).getByText('施錠中', { exact: true }),
    ).toBeVisible();
  });
});

test.describe('入力欄の属性', () => {
  /**
   * 入力した文字列を書き換えない属性 (自動の大文字化と修正の無効) と、パスワードマネージャへの指定が付いていることを確かめる。
   *
   * @param field 入力欄。
   * @param autocomplete 期待する `autocomplete` の値。既定は無効の `off`。
   */
  async function expectLiteralField(
    field: Locator,
    autocomplete = 'off',
  ): Promise<void> {
    await expect(field).toHaveAttribute('autocomplete', autocomplete);
    await expect(field).toHaveAttribute('autocapitalize', 'off');
    await expect(field).toHaveAttribute('autocorrect', 'off');
    await expect(field).toHaveAttribute('spellcheck', 'false');
    await expect(field).toHaveAttribute('data-1p-ignore');
    await expect(field).toHaveAttribute('data-lpignore', 'true');
  }

  test('パスワードは作成と解錠で用途の属性を付け、他の欄は文字列を書き換えない属性を付けている。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    const panel = userPanel(page);

    await expectLiteralField(
      panel.getByLabel('マスターパスワード'),
      'new-password',
    );

    await createVault(page);
    await expectLiteralField(
      panel.getByLabel('マスターパスワード'),
      'current-password',
    );
    await panel.getByRole('button', { name: 'リカバリーコード' }).click();
    await expectLiteralField(panel.getByLabel('リカバリーコード'));
    // 切り替えて戻しても、用途の属性が付いている。
    await panel.getByRole('button', { name: 'パスワード' }).click();
    await expectLiteralField(
      panel.getByLabel('マスターパスワード'),
      'current-password',
    );

    await unlock(page);
    for (const label of ['タイトル', 'ユーザー名', 'パスワード', 'URL']) {
      await expectLiteralField(panel.getByLabel(label, { exact: true }));
    }
    await expect(panel.getByLabel('URL', { exact: true })).toHaveAttribute(
      'inputmode',
      'url',
    );
  });

  test('解錠の方法を切り替えると、入力していた値を引き継がない。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await createVault(page);
    const panel = userPanel(page);

    await expect(panel.getByLabel('マスターパスワード')).toHaveAttribute(
      'type',
      'password',
    );

    // 伏せ字の欄の値が、切り替え先の平文の欄に現れない。
    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await panel.getByRole('button', { name: 'リカバリーコード' }).click();
    await expect(panel.getByLabel('リカバリーコード')).toHaveValue('');

    await panel.getByLabel('リカバリーコード').fill('AAAAA-BBBBB');
    await panel.getByRole('button', { name: 'パスワード' }).click();
    await expect(panel.getByLabel('マスターパスワード')).toHaveValue('');

    // 選んでいる方法を押し直しても、入力は消えない。
    await panel.getByLabel('マスターパスワード').fill(PASSWORD);
    await panel.getByRole('button', { name: 'パスワード' }).click();
    await expect(panel.getByLabel('マスターパスワード')).toHaveValue(PASSWORD);
  });

  test('攻撃者のパネルの、探す文字列と追加の候補は、文字列を書き換えない属性を付けている。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    // 辞書攻撃のカードは、Vault があるときに表示される。
    await createVault(page);

    await expectLiteralField(
      attackCard(page, '平文の探索').getByLabel('探す文字列'),
    );
    await expectLiteralField(page.getByLabel(/^追加の候補/u));
  });
});

test.describe('攻撃者のパネル', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
  });

  test('平文の探索で、エントリの値はファイルに見つからず、ヘッダーの magic は見つかる。', async ({
    page,
  }) => {
    await createVault(page);
    await unlock(page);
    const panel = userPanel(page);
    await panel.getByLabel('タイトル').fill('e2e-plaintext-marker');
    await panel.getByRole('button', { name: '追加' }).click();
    await panel.getByRole('button', { name: '保存' }).click();
    await expect(userStatus(page)).toContainText('保存に成功。');
    const savedSize = (await userStatus(page).textContent())?.match(
      /ファイルは (\d+) バイト/,
    )?.[1];
    expect(savedSize).toBeDefined();

    const card = attackCard(page, '平文の探索');
    await card.getByLabel('探す文字列').fill('e2e-plaintext-marker');
    await card.getByRole('button', { name: '探す', exact: true }).click();
    // 保存した後のファイル (保存の結果と同じ大きさ) を探している。
    await expect(card).toContainText(`${savedSize} バイトから探索: 0 件`);

    await card.getByRole('button', { name: '対照: FVAU' }).click();
    await expect(card).toContainText(
      /「FVAU」\(4 バイト\) を \d+ バイトから探索: [1-9]\d* 件/,
    );
  });

  test('メタデータの読み取りで、復号せずに世代を読める。', async ({ page }) => {
    await createVault(page);

    const card = attackCard(page, 'メタデータの読み取り');
    await card.getByRole('button', { name: '読み取る' }).click();

    await expect(card.locator('pre').first()).toContainText('epoch: 1n');
  });

  test('1 バイトの改ざんを解錠で検知し、元に戻すと解錠できる。', async ({
    page,
  }) => {
    await createVault(page);

    const card = attackCard(page, '1 バイトの改ざん');
    const targetSelect = card.getByLabel('改ざんする位置');
    // 選択肢の文はオフセットを含むため、部分一致で探して値で選ぶ。
    const slotTag = await targetSelect
      .locator('option', { hasText: 'Slot 0 (パスワード) の認証タグ' })
      .getAttribute('value');
    expect(slotTag).toBeTruthy();
    await targetSelect.selectOption(slotTag as string);
    await card.getByRole('button', { name: '改ざんする' }).click();
    // 書き換えが保管先に残っている間だけ、元に戻すボタンが出る。
    await expect(card.getByRole('button', { name: '元に戻す' })).toBeVisible();

    await submitUnlock(page, PASSWORD);
    await expect(userStatus(page)).toHaveAttribute(
      'data-code',
      'authenticationFailed',
    );
    await expect(card).toContainText('判定: 拒否');

    await card.getByRole('button', { name: '元に戻す' }).click();
    await unlock(page);
  });

  test('巻き戻しは、古い世代のファイルで置き換えても検知されない (保証の外)。', async ({
    page,
  }) => {
    await createVault(page);
    await unlock(page);
    const panel = userPanel(page);
    await panel.getByLabel('タイトル').fill('e2e-rollback-entry');
    await panel.getByRole('button', { name: '追加' }).click();
    await panel.getByRole('button', { name: '保存' }).click();
    await expect(userStatus(page)).toContainText('保存に成功。世代は 2');
    await panel.getByRole('button', { name: '施錠' }).click();

    const card = attackCard(page, '巻き戻し');
    await expect(
      card.getByLabel('置き換えに使うファイル').locator('option'),
    ).toHaveText([/^世代 1 /]);
    await card.getByRole('button', { name: '置き換える' }).click();

    // 保存の前の世代 1 のファイルが、エラーなく開ける。
    await submitUnlock(page, PASSWORD);
    await expect(userStatus(page)).toContainText(
      '解錠に成功。エントリは 0 件。',
    );
    await expect(card).toContainText('判定: 検知されず');
  });

  test('辞書攻撃は、候補に含まれる弱いパスワードを見つける。', async ({
    page,
  }) => {
    const panel = userPanel(page);
    // 既定の候補に含まれる、弱いパスワードで作る。
    await panel.getByLabel('マスターパスワード').fill('password');
    await panel.getByRole('button', { name: '作成' }).click();
    await panel.getByRole('button', { name: '控えた' }).click();
    await expect(userStatus(page)).toContainText('Vault の作成に成功。');

    const card = attackCard(page, '辞書攻撃');
    await card.getByRole('button', { name: /件を試す$/ }).click();

    await expect(card).toContainText('判定: 防げない (「password」で解錠');
  });

  test('施錠中と破棄したセッションの呼び出しは、すべて拒否される。', async ({
    page,
  }) => {
    const card = attackCard(page, '施錠中と破棄したセッションの呼び出し');
    const run = card.getByRole('button', { name: '呼び出す' });

    await run.click();

    await expect(card).toContainText(
      '判定: 施錠中と破棄後の呼び出しは、すべて拒否',
    );
    await expect(run).toBeEnabled();
  });

  test('再認証の無い特権操作は、すべて拒否される。', async ({ page }) => {
    const card = attackCard(page, '再認証の無い特権操作');

    await card.getByRole('button', { name: '特権操作を呼ぶ' }).click();

    await expect(card).toContainText(
      '判定: 再認証が無いか、有効期間の外の特権操作は、すべて拒否',
      { timeout: SLOW_ATTACK_TIMEOUT_MS },
    );
  });

  test('再認証の連続失敗と無操作の期限で、セッションが施錠される。', async ({
    page,
  }) => {
    const card = attackCard(page, '連続失敗と無操作の期限');

    await card.getByRole('button', { name: '誤った再認証を続ける' }).click();
    await expect(card).toContainText(
      '判定: 連続失敗の上限で施錠し、その後は正しいパスワードも拒否',
      { timeout: SLOW_ATTACK_TIMEOUT_MS },
    );

    await card.getByRole('button', { name: '操作せずに待つ' }).click();
    await expect(card).toContainText(
      '判定: 無操作の期限で施錠し、その後の呼び出しは拒否',
      { timeout: SLOW_ATTACK_TIMEOUT_MS },
    );
  });

  test('線形メモリの走査の記録を、最後まで表示できる。', async ({ page }) => {
    const card = attackCard(page, '線形メモリの走査 (記録の再生)');

    await card.getByRole('button', { name: '全行を表示' }).click();

    await expect(card.getByRole('status')).toHaveText(
      /^再生が終わりました。(\d+) 件中 \1 件が成功しました。$/,
    );
    await expect(card).toContainText('解錠中は、線形メモリに DEK がある');
  });
});

/**
 * クライアントルーターの遷移の準備 (`astro:before-preparation`) が始まった遷移先を、テストの側へ記録する。
 * 通常の読み込みに切り替わった場合も、記録は文書の外 (テストの側) に残る。
 *
 * @returns 記録した遷移先のパス。記録の後の文書の読み込みでも、同じ配列に追記される。
 */
async function recordRouterPreparations(page: Page): Promise<string[]> {
  const destinations: string[] = [];
  await page.exposeFunction('__e2eRecordPreparation', (path: string) => {
    destinations.push(path);
  });
  await page.evaluate(() => {
    document.addEventListener('astro:before-preparation', (event) => {
      const record = (window as unknown as Record<string, unknown>)
        .__e2eRecordPreparation;
      if (typeof record === 'function') {
        void record((event as Event & { to: URL }).to.pathname);
      }
    });
  });
  return destinations;
}

test.describe('Wasm を実行するパスの境界をまたぐページ遷移', () => {
  test('通常のページの間は、ソフト遷移のまま分離されない。', async ({
    page,
  }) => {
    await page.goto('/');
    await markDocument(page);

    await page
      .getByRole('banner')
      .getByRole('link', { name: 'History' })
      .click();
    await expect(page).toHaveURL(/\/history\/?$/);

    expect(await hasDocumentMark(page)).toBe(true);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(false);
  });

  test('通常のページから Playground へは、クライアントルーターの遷移でも文書を読み込み直す。', async ({
    page,
  }) => {
    await page.goto('/history');
    const playgroundLink = page
      .getByRole('banner')
      .getByRole('link', { name: 'Playground' });
    // ヘッダーのリンクは自ら通常の読み込みを指定している。指定を外し、クライアントルーターの遷移で境界の切り替えを確かめる。
    await playgroundLink.evaluate((link) =>
      link.removeAttribute('data-astro-reload'),
    );
    await markDocument(page);
    const preparations = await recordRouterPreparations(page);

    await playgroundLink.click();
    await expect(page).toHaveURL(new RegExp(`${PLAYGROUND_INDEX_PATH}$`));
    await page.waitForLoadState('load');

    // ルーターが遷移を引き受けた上で、通常の読み込みに切り替えた。
    expect(preparations).toEqual([PLAYGROUND_INDEX_PATH]);
    expect(await hasDocumentMark(page)).toBe(false);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });

  test('Playground の中はソフト遷移のまま、SDK と Wasm を読み込める。', async ({
    page,
  }) => {
    await page.goto(PLAYGROUND_INDEX_PATH);
    await markDocument(page);

    await page
      .getByRole('link', { name: 'fidelogic-vault Playground を開く' })
      .click();
    await expect(page).toHaveURL(new RegExp(`${VAULT_PATH}$`));
    await waitForSdk(page);

    expect(await hasDocumentMark(page)).toBe(true);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });

  test('Playground から通常のページへは、文書を読み込み直して分離を解く。', async ({
    page,
  }) => {
    await page.goto(VAULT_PATH);
    await waitForSdk(page);
    await markDocument(page);
    const preparations = await recordRouterPreparations(page);

    await page
      .getByRole('banner')
      .getByRole('link', { name: 'MI-1222' })
      .click();
    // 始点の URL も `/` で終わるため、パス全体で比べて遷移を待つ。
    await page.waitForURL((url) => url.pathname === '/');
    await page.waitForLoadState('load');

    expect(preparations).toEqual(['/']);
    expect(await hasDocumentMark(page)).toBe(false);
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(false);
  });
});
