import type { JSX } from 'preact';

/** 外部リンクのクラス。 */
const LINK_CLASS =
  'text-accent-cyan underline underline-offset-2 hover:text-text-primary';

/**
 * WASM モードの注意書き。入力の扱い、取得と保存、ライブ推論との違いを示す。
 *
 * @returns 注意書きの JSX 要素。
 */
export default function WasmNotices(): JSX.Element {
  return (
    <section
      class="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-wasm-notes-heading"
    >
      <h2
        id="sokuto-wasm-notes-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        WASMモードの注意
      </h2>
      <ul class="list-disc space-y-2 pl-5 text-xs leading-relaxed text-text-secondary sm:text-sm">
        <li>
          スマートフォン, タブレット では推奨しません。約 512 MiB
          の取得と数GBのメモリが要るため、通信量が増え、動作が重くなり、タブが閉じられることがあります。パソコンの利用を勧めます。
        </li>
        <li>
          判定はこのブラウザの中で行います。入力した文はどこにも送信しません。
          通信するのは、このモードへ切り替えたときの配布物の情報の確認,
          準備のときの取得 だけです。 準備では モデルのファイル,
          実行ライブラリ(sokuto-wasm,
          onnxruntime-web。このサイトから、圧縮前で約 17 MiB)を取得します。
        </li>
        <li>
          モデルは、{' '}
          <a
            href="https://huggingface.co/MI-1222/sokuto-ja-130m-fp32"
            target="_blank"
            rel="noopener noreferrer"
            class={LINK_CLASS}
          >
            Hugging Face
          </a>{' '}
          から取得します。取得のとき、Hugging Face へ、通信の情報(IPアドレス,
          ...)が伝わります。
          版を固定したURLから取得し、SHA-256で想定どおりの内容かを確かめてから使います。
        </li>
        <li>
          取得したモデルはブラウザの Cache Storage に保存します。
          容量が足りない場合, ブラウザの設定で削除された場合
          は、保存されず、次回も取得します。
        </li>
        <li>
          準備では数GBのメモリを使うことがあります。メモリの少ない端末では、タブが閉じられることがあります。
        </li>
        <li>
          ライブ推論のサーバーは 基準時刻(
          <code class="font-mono text-text-primary">[Reference Time: ...]</code>
          )の追記, Noulの指示文の書き換え,
          Scoreの回答が二峰性のときの確信度と経路の引き下げ, 相対日時の絶対化,
          ... を行い、禁止された入力は拒否します。
          WASMモードはこれらの処理を行わず、階層のルーティングも持ちません。
          同じ入力でも、確率, 経路, 選ばれる候補 が、ライブ推論, 事前計算
          の結果と変わることがあります。
        </li>
        <li>
          Tier 1 だけに対応し、ゲーティングの設定は既定値で固定です。
          長すぎる入力は判定できません。
        </li>
      </ul>
    </section>
  );
}
