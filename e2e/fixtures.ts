/**
 * E2E テストの共通の fixture と補助関数。
 *
 * 各テストは `@playwright/test` ではなく、このモジュールの `test` と `expect` を使う。
 * - 外部の Web フォント (Google Fonts) への要求を、空の応答に差し替える。ネットワークの状態でテストの結果が変わらないようにするためである
 * - ページのコンソールのエラーと警告、CSP の違反、捕捉されなかった例外を集め、テストの終わりに 0 件であることを確かめる
 */
import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { THEME_STORAGE_KEY, type Theme } from '../src/scripts/theme';

/** 空の応答に差し替える、Web フォントの配信元。 */
const FONT_ORIGINS = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
];

/**
 * どのテストでも確認から外す、既知のコンソールの文。
 * Worker が付ける `Permissions-Policy` の `interest-cohort` を、Chromium は未知の機能として警告する。
 * ヘッダーの見直しは別の課題として扱い、それまではここで外す。
 */
const KNOWN_MESSAGES: readonly RegExp[] = [
  /^console\.warning: Error with Permissions-Policy header: Unrecognized feature: 'interest-cohort'\./,
];

/** CSP の違反をテストの側へ伝える、ページに公開する関数の名前。 */
const VIOLATION_BINDING = '__e2eReportCspViolation';

/**
 * テストの間にページで起きた問題の記録。
 *
 * CSP の違反は、コンソールのエラーと `securitypolicyviolation` イベントの両方から集める。
 * Chromium は、捕捉された `eval` の違反などをコンソールに出さないため、イベントでも拾う。
 * 同じ違反が両方から入ることがある。
 * Worker の `console.error` は、ページのコンソールにも届くため集まる。
 * 一方、Worker の中で起きた CSP の違反のイベントは、文書に届かないため集まらない。
 * Worker の中の違反は、その Worker を使う操作 (Playground の SDK など) の失敗として検出する。
 */
export interface BrowserIssues {
  /**
   * 集めた問題の文。`console.error` と `console.warn` の文とその発生元の URL、CSP の違反のイベント、捕捉されなかった例外の文を含む。
   * 記事の図の描画や演出の読み込みの失敗は `console.warn` で出るため、警告も集める。
   */
  readonly messages: readonly string[];
  /**
   * 意図して起こす問題を、終わりの確認から外す。
   *
   * @param pattern 外す問題の文に一致する正規表現。
   */
  ignore(pattern: RegExp): void;
}

interface Fixtures {
  /** ページで起きた問題の記録。テストの終わりに、外していない問題が 0 件であることを自動で確かめる。 */
  readonly browserIssues: BrowserIssues;
}

export const test = base.extend<Fixtures>({
  context: async ({ context }, use) => {
    for (const origin of FONT_ORIGINS) {
      await context.route(`${origin}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/css',
          body: '',
          // COEP: require-corp のページ (Playground) でも読み込めるよう、外部の配信元と同じく CORS と CORP を付ける。
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin',
          },
        }),
      );
    }
    await use(context);
  },

  browserIssues: [
    async ({ page }, use) => {
      const messages: string[] = [];
      const ignored: RegExp[] = [...KNOWN_MESSAGES];
      page.on('console', (message) => {
        const type = message.type();
        if (type === 'error' || type === 'warning') {
          // 資源の読み込みの失敗の文は URL を含まないため、発生元の URL を添えて区別できるようにする。
          messages.push(
            `console.${type}: ${message.text()} (${message.location().url})`,
          );
        }
      });
      page.on('pageerror', (error) => {
        messages.push(`pageerror: ${error.message}`);
      });
      await page.exposeBinding(VIOLATION_BINDING, (_source, detail: string) => {
        messages.push(`csp: ${detail}`);
      });
      // iframe を含む各フレームで、文書の読み込みのたびに登録する。
      await page.addInitScript((bindingName) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const report = (window as unknown as Record<string, unknown>)[
            bindingName
          ];
          if (typeof report === 'function') {
            void report(
              `${event.effectiveDirective} が ${event.blockedURI || '(インライン)'} を拒否 (${event.sourceFile}:${event.lineNumber})`,
            );
          }
        });
      }, VIOLATION_BINDING);

      await use({
        messages,
        ignore: (pattern) => {
          ignored.push(pattern);
        },
      });

      const unexpected = messages.filter(
        (message) => !ignored.some((pattern) => pattern.test(message)),
      );
      expect(unexpected, 'ページでエラーが発生しました。').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * 以後に開くページのテーマを、保存済みの値として与える。
 * ページの読み込みの前に呼ぶ。
 *
 * @param context テーマを与えるブラウザのコンテキスト。
 * @param theme 与えるテーマ。
 */
export async function useStoredTheme(
  context: BrowserContext,
  theme: Theme,
): Promise<void> {
  await context.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    [THEME_STORAGE_KEY, theme] as const,
  );
}

/** 文書の読み込みを区別する印の、`window` のプロパティ名。 */
const DOCUMENT_MARK = '__e2eDocumentMark';

/**
 * 文書の読み込みを区別する印を、現在の文書に付ける。
 * クライアントルーターのページ遷移 (ソフト遷移) では印が残り、文書を読み込み直すと消える。
 *
 * @param page 印を付けるページ。
 */
export async function markDocument(page: Page): Promise<void> {
  await page.evaluate((key) => {
    (window as unknown as Record<string, unknown>)[key] = true;
  }, DOCUMENT_MARK);
}

/**
 * {@link markDocument} で付けた印が、現在の文書に残っているかを返す。
 *
 * @param page 調べるページ。
 * @returns 印が残っていれば `true` (ソフト遷移だった)。
 */
export async function hasDocumentMark(page: Page): Promise<boolean> {
  return page.evaluate(
    (key) => (window as unknown as Record<string, unknown>)[key] === true,
    DOCUMENT_MARK,
  );
}

/**
 * ページを開き、すべての Island (Preact の部品) の hydration と、その購読の登録が終わるまで待つ。
 *
 * Astro は、描画を終えた `astro-island` 要素から `ssr` 属性を外す。
 * ターミナルやコマンドパレットのキーとイベントの購読は `useEffect` で登録され、
 * Preact は `useEffect` を描画の後の `requestAnimationFrame` に続く `setTimeout` で実行する。
 * そのため、属性が外れた後に、同じ順でフレームとタスクを 1 つずつ待つ。
 *
 * @param page 開くページ。
 * @param path 開くパス。
 */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(
    () => document.querySelector('astro-island[ssr]') === null,
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 0);
        });
      }),
  );
}

/**
 * axe の検査に伴うコンソールのエラーを、確認の対象から外す。
 * axe は検査のために外部の CSS を fetch で先読みし、CSP の connect-src に阻まれて 3 つのエラーを出す。サイトの問題ではない。
 *
 * @param browserIssues ページの問題の記録。
 */
export function ignoreAxePreload(browserIssues: BrowserIssues): void {
  browserIssues.ignore(/Couldn't load preload assets/);
  browserIssues.ignore(
    /Connecting to 'https:\/\/fonts\.googleapis\.com\/.*connect-src 'self'/,
  );
  browserIssues.ignore(
    /^csp: connect-src が https:\/\/fonts\.googleapis\.com\//,
  );
}
