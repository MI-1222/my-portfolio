import type { JSX } from 'preact';

/** 外部リンクのクラス。 */
const LINK_CLASS =
  'text-accent-cyan underline underline-offset-2 hover:text-text-primary';

/**
 * ライブ推論の注意書き。入力の扱いと送信先、確認の仕組み、Tier の範囲を示す。
 *
 * @returns 注意書きの JSX 要素。
 */
export default function LiveNotices(): JSX.Element {
  return (
    <section
      class="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-live-notes-heading"
    >
      <h2
        id="sokuto-live-notes-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        ライブ推論の注意
      </h2>
      <ul class="list-disc space-y-2 pl-5 text-xs leading-relaxed text-text-secondary sm:text-sm">
        <li>
          入力した文は、判定のために Cloudflare (Workers) を経由して Google
          Cloud (Cloud Run) へ送られます。この Worker
          は入力を保存せず、ログにも残しませんが、個人情報や機密を入力しないでください。
        </li>
        <li>
          「実行の準備」では、Cloudflare Turnstile
          で、人間による操作かを確かめます。確認のために、Cloudflare
          へ、ブラウザの情報が送られます。詳しくは、
          <a
            href="https://www.cloudflare.com/privacypolicy/"
            target="_blank"
            rel="noopener noreferrer"
            class={LINK_CLASS}
          >
            Cloudflare のプライバシーポリシー
          </a>
          を確認してください。確認の仕組みは、このボタンを押すまで読み込みません。
        </li>
        <li>
          セッションは約 15 分で切れ、1 つのセッションで判定できるのは 20
          回までです。1 日の全体の回数にも上限があります。
        </li>
        <li>
          ライブ推論は Tier 1 だけに対応します。Tier 2
          は、事前計算の結果で見られます。
        </li>
        <li>
          停止中のサーバーを起こすため、起動に 1 分ほどかかることがあります。
        </li>
        <li>
          「昨日」などの相対日時は、UTC
          の日付で解決されます。日本時間とずれうるため、絶対の日付で書くことを勧めます。
        </li>
      </ul>
    </section>
  );
}
