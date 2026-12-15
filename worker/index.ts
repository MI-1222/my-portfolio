/**
 * Cloudflare Workers Static Assets 用のエッジ Fetch Handler。
 * 静的アセット(Astro SSG出力)の配信に先立ち、CSPやHSTS等のセキュリティヘッダーと、
 * 検索結果に載せない応答への `X-Robots-Tag` を付与し、テキストの応答の文字コードを補う。
 */
import { SITE_ORIGIN } from '../src/data/site';
import { isTurnstilePath, isWasmPath } from '../src/lib/isolation/wasmPaths';
import { withTextCharset } from './contentType';
import { resolveRobotsTag } from './robotsTag';
import {
  handleSokutoApi,
  type SokutoEnv,
  type WaitUntilContext,
} from './sokuto/api';

// Durable Object のクラスは、エントリーポイントから公開する (`wrangler.jsonc` の `durable_objects` が名前で参照する)。
export { SokutoGuard } from './sokuto/guardObject';

/** 正とする公開ホスト名。これ以外のホストへの応答は検索結果に載せない。 */
const CANONICAL_HOST = new URL(SITE_ORIGIN).hostname;

/**
 * Worker環境バインディングのインターフェース。
 */
export interface Env extends SokutoEnv {
  /** 静的アセット配信用の組み込みバインディング。 */
  ASSETS: {
    fetch: (_request: Request | string) => Promise<Response>;
  };
}

/**
 * 全パス共通の CSP のディレクティブ。
 */
const BASE_CSP_DIRECTIVES: Record<string, string> = {
  'default-src': "'self'",
  'script-src': "'self' 'unsafe-inline'",
  'style-src': "'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src': "'self' https://fonts.gstatic.com data:",
  'img-src': "'self' data: https:",
  'connect-src': "'self'",
  'frame-src': "'self'",
  'frame-ancestors': "'self'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

/**
 * Wasm を実行するパスで、共通の CSP に上書きまたは追加するディレクティブ。
 * `'wasm-unsafe-eval'` はページと `worker.js` の応答の両方に要る。
 * Firefox と WebKit は、Worker の CSP に無いと Wasm のインスタンスを作れない。
 */
const WASM_CSP_OVERRIDES: Record<string, string> = {
  'script-src': "'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  'worker-src': "'self'",
};

/**
 * Archify の図を配信するパスの接頭辞。`public/diagrams/` のディレクトリ名と一致させる。
 * 図は、エクスポート (PNG / JPEG / WebP / WebM) で SVG を `blob:` の URL にして画像として読み込む。
 */
const DIAGRAM_PATH_PREFIX = '/diagrams/';

/**
 * Archify の図のパスで、共通の CSP に上書きするディレクティブ。
 * `img-src` に `blob:` を足す。無いと、ラスター形式のエクスポートの画像の読み込みが拒否される。
 * `blob:` は、そのページ自身が作った Blob だけを指す。サイト全体には広げない。
 */
const DIAGRAM_CSP_OVERRIDES: Record<string, string> = {
  'img-src': "'self' data: blob: https:",
};

/** Turnstile の配信元。ウィジェットのスクリプト、iframe、検証用の通信がここへ向かう。 */
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

/**
 * sokuto の Playground の WASM モードで、モデルなどを取得する配信元 (Hugging Face Hub)。
 * `huggingface.co` からのダウンロードは、`*.hf.co` の CDN へリダイレクトされる。
 * 足すのは、`connect-src` の sokuto の Playground のパス ({@link isTurnstilePath}) だけで、ほかのパスには広げない。
 */
const MODEL_ORIGINS = 'https://huggingface.co https://*.hf.co';

/**
 * Turnstile を読み込むパス ({@link isTurnstilePath}、sokuto の Playground) で、Wasm 用の CSP にさらに上書きするディレクティブ。
 * `script-src` は、Wasm 用の値に配信元を足す。
 * `connect-src` には、Turnstile の検証用の通信と、WASM モードのモデルの取得先 ({@link MODEL_ORIGINS}) を足す。
 */
const TURNSTILE_CSP_OVERRIDES: Record<string, string> = {
  'script-src': `'self' 'unsafe-inline' 'wasm-unsafe-eval' ${TURNSTILE_ORIGIN}`,
  'frame-src': `'self' ${TURNSTILE_ORIGIN}`,
  'connect-src': `'self' ${TURNSTILE_ORIGIN} ${MODEL_ORIGINS}`,
};

/**
 * ディレクティブのマップを CSP のヘッダー値に直列化する。
 *
 * @param directives ディレクティブ名と値のマップ。
 * @returns `; ` で連結した CSP の文字列。
 */
function serializeCsp(directives: Record<string, string>): string {
  return Object.entries(directives)
    .map(([name, value]) => `${name} ${value}`)
    .join('; ');
}

/**
 * セキュリティヘッダー定義マップ。
 */
const SECURITY_HEADERS: Record<string, string> = {
  // MIMEタイプのスニッフィングを防止。
  'X-Content-Type-Options': 'nosniff',

  // クリックジャッキング対策(同一オリジンからのiframe埋め込みのみ許可)。
  'X-Frame-Options': 'SAMEORIGIN',

  // リファラー情報の漏洩制御。
  'Referrer-Policy': 'strict-origin-when-cross-origin',

  // 不要なブラウザ機能・APIの無効化。
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), interest-cohort=()',

  // HTTPS通信の強制(HSTS)。
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',

  // コンテンツセキュリティポリシー(CSP)。
  'Content-Security-Policy': serializeCsp(BASE_CSP_DIRECTIVES),
};

/**
 * Wasm を実行するパス ({@link isWasmPath}) にだけ適用するヘッダー。
 * 共通のヘッダーの後にセットし、同じキーを上書きする。
 * COOP / COEP / CORP は、別オリジンのリソースの読み込みを制限するため、サイト全体には付けない。
 * ヘッダーは文書の読み込み時にだけ効くため、ブラウザ側は境界をまたぐ遷移を通常の読み込みにする (`Layout.astro`)。
 */
const WASM_HEADERS: Record<string, string> = {
  'Content-Security-Policy': serializeCsp({
    ...BASE_CSP_DIRECTIVES,
    ...WASM_CSP_OVERRIDES,
  }),
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/**
 * Turnstile を読み込むパスに付ける CSP。Wasm 用の CSP に、Turnstile の配信元を足したもの。
 * COOP / COEP / CORP は Wasm 用と同じで、COEP `require-corp` の下でも Turnstile が動くことを
 * Chromium、Firefox、WebKit で確かめてある。
 */
const TURNSTILE_CSP = serializeCsp({
  ...BASE_CSP_DIRECTIVES,
  ...WASM_CSP_OVERRIDES,
  ...TURNSTILE_CSP_OVERRIDES,
});

/** Archify の図のパスに付ける CSP。共通の CSP に、`blob:` の画像の許可を足したもの。 */
const DIAGRAM_CSP = serializeCsp({
  ...BASE_CSP_DIRECTIVES,
  ...DIAGRAM_CSP_OVERRIDES,
});

export default {
  /**
   * 受信したHTTPリクエストを処理し、セキュリティヘッダーを付与したレスポンスを返却する。
   *
   * @param request 受信したHTTPリクエストオブジェクト。
   * @param env Worker環境変数およびアセットバインディング。
   * @param ctx 応答の後も続ける処理を登録する窓口。
   * @returns セキュリティヘッダーと、必要なら `X-Robots-Tag` が付与され、テキストの文字コードを補ったResponseオブジェクト。
   */
  async fetch(
    request: Request,
    env: Env,
    ctx: WaitUntilContext = { waitUntil: () => undefined },
  ): Promise<Response> {
    // ライブ推論の API は Worker が処理し、それ以外は静的アセットからレスポンスを取得。
    const response =
      (await handleSokutoApi(request, env, ctx)) ??
      (await env.ASSETS.fetch(request));

    // 既存のヘッダーを保持したまま新しいヘッダーオブジェクトを生成。
    const newHeaders = new Headers(response.headers);

    // 各種セキュリティヘッダーをセット。
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      newHeaders.set(key, value);
    }

    // Wasm を実行するパスには、共通の値を上書きして厳しいヘッダーを付与。
    const url = new URL(request.url);
    if (isWasmPath(url.pathname)) {
      for (const [key, value] of Object.entries(WASM_HEADERS)) {
        newHeaders.set(key, value);
      }
      if (isTurnstilePath(url.pathname)) {
        newHeaders.set('Content-Security-Policy', TURNSTILE_CSP);
      }
    }

    // Archify の図には、エクスポートに要る `blob:` の画像の許可を足した CSP を付与。
    if (url.pathname.startsWith(DIAGRAM_PATH_PREFIX)) {
      newHeaders.set('Content-Security-Policy', DIAGRAM_CSP);
    }

    // 検索結果に載せない応答 (正とするホスト以外、埋め込み用の図、配布物) への指示。
    const robotsTag = resolveRobotsTag(url, CANONICAL_HOST);
    if (robotsTag !== null) {
      newHeaders.set('X-Robots-Tag', robotsTag);
    }

    // charset の無い text/plain (llms.txt など) に utf-8 を補う。
    const contentType = withTextCharset(newHeaders.get('Content-Type'));
    if (contentType !== null) {
      newHeaders.set('Content-Type', contentType);
    }

    // 静的キャッシュ制御(不変なハッシュ付きファイル等の最適化)。
    if (url.pathname.startsWith('/_astro/')) {
      newHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: newHeaders,
    });
  },
};
