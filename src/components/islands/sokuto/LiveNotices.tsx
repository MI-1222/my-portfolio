import type { JSX } from 'preact';

/** 外部リンクのクラス。 */
const LINK_CLASS =
  'text-accent-cyan underline underline-offset-2 hover:text-text-primary';

/** 起動時間の注記。JSX の折り返しで、半角英数字の前後の空白が乱れるため、文字列で持つ。 */
const COLD_START_NOTE =
  '停止中のサーバーを起こすため、起動に時間がかかります。現在の構成とは別の設定で、手元の機械から Cloud Run へ直接測った1回の値は約10秒でした。画面を通した計測ではありません。起動を待つ上限は2分です。';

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
          入力した文は判定のためにCloudflare(Workers)を経由して Google
          Cloud(Cloud Run)へ送られます。
          このWorkerは入力を保存せず、ログにも残しませんが、個人情報や機密を入力しないでください。
        </li>
        <li>
          「実行の準備」では、Cloudflare Turnstile
          で、人間による操作かを確かめます。
          確認のために、Cloudflareへ、ブラウザの情報が送られます。詳しくは、
          <a
            href="https://www.cloudflare.com/privacypolicy/"
            target="_blank"
            rel="noopener noreferrer"
            class={LINK_CLASS}
          >
            Cloudflareのプライバシーポリシー
          </a>
          を確認してください。確認の仕組みはこのボタンを押すまで読み込みません。
        </li>
        <li>
          セッションは約15分で切れ、1つのセッションで判定できるのは20回までです。
          1日の全体の回数にも上限があります。
        </li>
        <li>
          ライブ推論は Tier 1 だけに対応します。Tier 2
          は事前計算の結果で見られます。
        </li>
        <li>{COLD_START_NOTE}</li>
        <li>
          「昨日」などの相対日時はUTCの日付で解決されます。
          日本時間とずれうるため、絶対の日付で書くことを勧めます。
        </li>
      </ul>
    </section>
  );
}
