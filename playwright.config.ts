import { defineConfig, devices } from '@playwright/test';

/**
 * 実ブラウザの E2E テストの設定。
 *
 * `wrangler dev` で Worker ごと配信したサイトを、Chromium で検査する。
 * セキュリティヘッダーと CSP は Worker でしか付かないため、`astro preview` ではなく `wrangler dev` を使う。
 * `wrangler.jsonc` の `build.command` により、起動のたびに `astro build` が走る。
 * 古いビルドを検査しないよう、起動済みのサーバーは使い回さない。
 */

/** E2E 専用のポート。手元で動かす `wrangler dev` の既定 (8787) と重ならない値にする。 */
const PORT = 8789;

/**
 * 配信元。WebAuthn は IP アドレスを RP ID にできないため、`localhost` で配信する。
 */
const BASE_URL = `http://localhost:${PORT}`;

const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: isCI,
  // 不安定なテストを再試行で隠さない。
  retries: 0,
  // CI では、失敗の箇所を PR の差分に注記する `github` を足す。
  reporter: isCI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm exec wrangler dev --port ${PORT} --ip localhost`,
    url: `${BASE_URL}/`,
    reuseExistingServer: false,
    // ビルドを含むため長めに取る。
    timeout: 180_000,
    env: {
      WRANGLER_SEND_METRICS: 'false',
    },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
