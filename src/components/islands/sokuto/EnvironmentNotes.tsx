import type { JSX } from 'preact';
import type { PrecomputedMeta } from '../../../lib/sokuto/types';

/** sokuto の評価の文書へのリンク。 */
const DOCS_BASE = 'https://github.com/MI-1222/sokuto/blob/main/docs';

/** 外部リンクのクラス。 */
const LINK_CLASS =
  'text-accent-cyan underline underline-offset-2 hover:text-text-primary';

/** 「調整後」の閾値の来歴の注記。JSX の折り返しで、半角英数字の前後の空白が乱れるため、文字列で持つ。 */
const TUNED_THRESHOLD_NOTE =
  '「調整後」(サーバーでの Tier 1 の判定だけで選べる設定)のエネルギーの閾値2.5は、sokutoがINT8のモデルと手作りの26件で選んだ値です。FP32のモデルで同じ26件を測ると、想定内の13件のうち2件をOODと判定し、OODの13件のうち11件を検知しました (INT8の文書の値は、2件と12件)。確信度が低いためのフォールバックは、この数に含みません。閾値は変えずに使っています。ここの例文はその26件とは別に書いたもので、閾値の選択には使っていません。26件は少なく、他の入力で同じように働くとは言えません。';

/**
 * 実行環境の表の行を作る。
 *
 * @param meta 事前計算を行った環境の記録。
 * @returns 項目の名前と値の組。
 */
function environmentRows(
  meta: PrecomputedMeta,
): readonly (readonly [string, string])[] {
  const { sokuto, machine, server, models } = meta;
  return [
    ['sokuto', `v${sokuto.version} (コミット${sokuto.commit})`],
    ['機械', `${machine.chip} / ${machine.os} (${machine.arch})`],
    [
      'モデル',
      `${models.tier1.name}, ${models.tier2.name} (ONNX Runtime のCPUで実行)`,
    ],
    [
      'サーバーの設定',
      `セッションのプール${server.poolSize}, スレッド${server.intraThreads}(演算内) / ${server.interThreads}(演算間)`,
    ],
    ['基準時刻', `${meta.referenceTime} (UTC)`],
  ];
}

interface EnvironmentNotesProps {
  /**
   * 事前計算を行った環境の記録。事前計算のエンジンのときだけ渡す。
   * 渡すと、再生であることの注記と、サーバー内の時間の注記、実行環境の表を足す。
   */
  readonly meta?: PrecomputedMeta;
  /** 相対日時を解決しない実行環境 (WASM モード) のとき `false`。省略すると、サーバーと同じく解決する。 */
  readonly resolvesRelativeDates?: boolean;
}

/**
 * 結果の読み方の注記。事前計算のときは、実行した環境の記録も出す。
 * 確率の較正、調整後の閾値、相対日時の注記は、エンジンによらず出す。
 *
 * @returns 注記の JSX 要素。
 */
export default function EnvironmentNotes({
  meta,
  resolvesRelativeDates = true,
}: EnvironmentNotesProps): JSX.Element {
  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-notes-heading"
    >
      <h2
        id="sokuto-notes-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        結果の読み方
      </h2>

      <ul class="list-disc space-y-2 pl-5 text-xs leading-relaxed text-text-secondary sm:text-sm">
        {meta !== undefined && (
          <li>
            この画面の結果はあらかじめ手元で推論して保存した値の再生です。
            ブラウザは推論しておらず、入力欄も無く、サーバーへ何も送りません。
          </li>
        )}
        <li>
          確率の較正は不十分です。
          表示している確率をそのまま「当たる確率」として読まないでください。
          測定の条件と値は、sokutoの
          <a
            href={`${DOCS_BASE}/benchmarks/accuracy-calibration.md`}
            target="_blank"
            rel="noopener noreferrer"
            class={LINK_CLASS}
          >
            精度と確率較正の文書
          </a>
          にあります。OODの判定の評価は、
          <a
            href={`${DOCS_BASE}/benchmarks/ood-evaluation.md`}
            target="_blank"
            rel="noopener noreferrer"
            class={LINK_CLASS}
          >
            OOD検知性能評価の文書
          </a>
          にあります。
          どちらの文書も、主な値はINT8のモデルの測定です。この画面の結果はFP32のモデルのものなので、値は同じとは限りません。
        </li>
        <li>
          既定の設定では、当てはまる候補がある入力でも、Choiceの判定がフォールバックになることが多くあります。
          フォールバックは判定を採用せず、別の手段に回す経路で、選んだ候補が誤りという意味ではありません。
        </li>
        <li>{TUNED_THRESHOLD_NOTE}</li>
        <li>
          {resolvesRelativeDates
            ? '「昨日」などの相対日時は基準時刻のUTCの日付で解決されます。日本時間の日付とずれうるため、例文は相対日時を使わずに書いています。'
            : 'このモードは「昨日」などの相対日時を解決せず、基準時刻も追記しません。例文は相対日時を使わずに書いています。'}
        </li>
        {meta !== undefined && (
          <li>
            サーバー内の時間は1回の呼び出しの前後で
            <code class="font-mono text-text-primary">/metrics</code>
            を読んだ差を、温めた後の複数回の中央値にしたものです。手元の機械での値で、Cloud
            Run, ブラウザ の値ではありません。
          </li>
        )}
      </ul>

      {meta !== undefined && (
        <div class="space-y-2">
          <h3 class="font-mono text-xs font-semibold text-text-primary">
            実行環境
          </h3>
          <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
            {environmentRows(meta).map(([name, value]) => (
              <div key={name} class="contents">
                <dt class="text-text-secondary">{name}</dt>
                <dd class="min-w-0 font-mono wrap-anywhere text-text-primary">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <details class="text-xs">
            <summary class="cursor-pointer text-text-secondary hover:text-text-primary">
              モデルのSHA-256
            </summary>
            <dl class="mt-2 space-y-1.5">
              {(['tier1', 'tier2'] as const).map((tier) => (
                <div key={tier}>
                  <dt class="text-text-secondary">
                    {meta.models[tier].name}のmodel.onnx
                  </dt>
                  <dd class="font-mono wrap-anywhere text-text-primary">
                    {meta.models[tier].sha256}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </section>
  );
}
