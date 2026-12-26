import { useEffect, useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { AttackCard, Verdict, type VerdictTone } from './attackerParts';
import {
  classifyTest,
  parseSpecLine,
  judgeRecord,
  summarizeRecord,
  visibleLines,
  type RecordJudgement,
  type SpecLine,
  type TestRole,
} from './memoryScan';
import { SCAN_RECORD } from './memoryScanRecord';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from './panelStyles';
import { ScrollRegion } from './ScrollRegion';
import { unavailableButtonProps } from '../unavailableButton';

/** 再生で、次の行を出すまでの間隔 (ミリ秒)。画面の演出の速さで、テストの所要時間とは関係しない。 */
const REPLAY_INTERVAL_MS = 140;

/** 走査が確かめない範囲。題材の保証の範囲の記述に基づく。 */
const UNCHECKED_SCOPE: readonly string[] = [
  '解錠中の DEK と、読み込んだ Vault。解錠中は線形メモリにある',
  '決めた操作の列にない操作と失敗の経路',
  '探す値と形の外にある中間値',
  '線形メモリの外の値 (レジスタ、エンジンのスタック、JIT の生成物) と、ブラウザでの実行',
  '処理が使うスタックの深さ。消去する範囲は固定の 64 KiB',
  'Wasmのトラップによる故障の後の上書き。本番ビルドでは確かめない',
  'AES-256-GCM-SIVのVault。走査のテストが作るVaultはXChaCha20-Poly1305のみ',
  '応答しないWorkerと、スレッドが終了したWorkerの線形メモリ。上書きされず、ブラウザかプロセスが解放するまで残る',
];

/** テストの役割ごとの、行の横に出す印の文言。準備の確認には出さない。 */
const ROLE_LABELS: Readonly<Record<TestRole, string | undefined>> = {
  control: '対照',
  absence: '残らない確認',
  setup: undefined,
};

/** テストの役割ごとの、印の色。 */
const ROLE_CLASSES: Readonly<Record<TestRole, string>> = {
  control: 'border-accent-cyan/60 text-text-primary',
  absence: 'border-accent-green/60 text-text-primary',
  setup: 'border-border-subtle text-text-muted',
};

/** 再生であることを伝える注記。JSX の折り返しで、半角英数字の前後の空白が落ちるため、文字列で持つ。 */
const REPLAY_NOTICE =
  'これはテスト記録の再生です。CIと同じテストをNode.jsで事前に実行して記録した出力を、加工せずに再生しています(ブラウザ上では走査していません)。記録に使った Wasm は Release とは別にビルドしたバイナリであり、この Playground の配布物とは一致しません(条件の詳細は下部の「この記録の取得条件」を参照)。';

/** 記録の判定ごとの、バッジの種類。 */
const ABSENCE_TONES: Readonly<Record<RecordJudgement, VerdictTone>> = {
  sound: 'blocked',
  failed: 'notBlocked',
  inconclusive: 'pending',
};

/** 記録の判定ごとの、バッジの見出し。 */
const ABSENCE_LABELS: Readonly<Record<RecordJudgement, string>> = {
  sound: '決めた操作の列の後に、探した値は見つからなかった (記録)',
  failed: '記録に、失敗したテストがある',
  inconclusive: '記録の件数や対照が足りず、判定できない',
};

/** 動きを減らす設定か。 */
function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 解析した行の、文字の色。 */
function lineColor(line: SpecLine | undefined): string {
  if (line === undefined) {
    return 'text-text-secondary';
  }
  if (line.passed === false) {
    return 'text-accent-coral';
  }
  if (line.kind === 'summary') {
    return 'text-text-muted';
  }
  if (line.kind === 'suiteStart') {
    return 'text-text-secondary';
  }
  return 'text-text-primary';
}

interface ReplayLineProps {
  readonly raw: string;
}

/** 記録の 1 行。元の行は加工せずに出し、テストには役割の印を添える。 */
function ReplayLine({ raw }: ReplayLineProps): JSX.Element {
  const line = parseSpecLine(raw);
  const role = line?.kind === 'test' ? classifyTest(line.title) : undefined;
  const roleLabel = role === undefined ? undefined : ROLE_LABELS[role];
  return (
    <li class="flex items-start justify-between gap-3">
      <span class={`wrap-break-word whitespace-pre-wrap ${lineColor(line)}`}>
        {raw}
      </span>
      {role !== undefined && roleLabel !== undefined && (
        <span
          class={`shrink-0 rounded-full border px-1.5 text-[10px] max-sm:text-xs ${ROLE_CLASSES[role]}`}
        >
          {roleLabel}
        </span>
      )}
    </li>
  );
}

/** 別途ビルドと Release ビルドの比較説明。JSX の折り返しで空白が落ちないよう文字列で持つ。 */
const PROVENANCE_NOTE =
  '記録した出力は本番ビルドの profile-vault を CI のサイズゲートと同じ関数で別途ビルドして得ました。このビルドの Wasm は Release の vault.wasm とバイト列が一致しないため、この記録は Release の配布物そのものを走査した結果ではありません。同じテストは対象タグ時点の CI でも成功しています。';

/** 取得の条件の表示。 */
function Provenance(): JSX.Element {
  const record = SCAN_RECORD;
  const rows: readonly (readonly [string, JSX.Element | string])[] = [
    ['対象リポジトリ', `${record.repository} ${record.tag} (${record.commit})`],
    ['コマンド', record.command],
    ['取得した日', record.recordedOn],
    ['環境', record.environment],
    ['記録時の Wasm (SHA-256)', record.builtWasmSha256],
    ['この Playground の Wasm (SHA-256)', record.releaseWasmSha256],
  ];
  return (
    <div class="space-y-2">
      <dl class="space-y-1 font-mono text-[11px] leading-relaxed max-sm:text-xs">
        {rows.map(([term, description]) => (
          <div key={term} class="sm:flex sm:gap-2">
            <dt class="shrink-0 text-text-muted sm:w-56">{term}</dt>
            <dd class="min-w-0 break-all text-text-secondary">{description}</dd>
          </div>
        ))}
      </dl>
      <p class="text-xs leading-relaxed text-text-secondary">
        {PROVENANCE_NOTE}
      </p>
      <p class="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
        <a
          href={record.ciRunUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="text-accent-cyan underline underline-offset-2"
        >
          タグの時点の CI の実行
        </a>
        <a
          href={record.testSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          class="text-accent-cyan underline underline-offset-2"
        >
          走査のテストのソース
        </a>
      </p>
    </div>
  );
}

interface MemoryScanReplayProps {
  /** 再生を始めたときに呼ぶ。「再生」と「全行を表示」の両方が当たる。 */
  readonly onReplay?: () => void;
}

/**
 * 攻撃者のパネルのうち、メモリを覗ける者 (L3) のカード。
 *
 * ブラウザでは線形メモリを走査しない。題材のテストの出力の記録を、1 行ずつ再生して見せる。
 * 再生が終わると、記録から求めた判定と、走査が確かめない範囲を示す。
 *
 * @returns カードの JSX 要素。
 */
export default function MemoryScanReplay({
  onReplay,
}: MemoryScanReplayProps): JSX.Element {
  const lines = SCAN_RECORD.lines;
  const summary = useMemo(() => summarizeRecord(lines), [lines]);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const finished = step >= lines.length;

  useEffect(() => {
    if (!playing) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setStep((current) => current + 1);
    }, REPLAY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    if (playing && finished) {
      setPlaying(false);
    }
  }, [playing, finished]);

  function play(): void {
    onReplay?.();
    if (prefersReducedMotion()) {
      setStep(lines.length);
      return;
    }
    setStep(0);
    setPlaying(true);
  }

  function showAll(): void {
    onReplay?.();
    setPlaying(false);
    setStep(lines.length);
  }

  function reset(): void {
    setPlaying(false);
    setStep(0);
  }

  const judgement = judgeRecord(summary);
  const absenceTone: VerdictTone = ABSENCE_TONES[judgement];

  return (
    <AttackCard
      title="線形メモリの走査 (記録の再生)"
      ranAttacks={step > 0 ? ['memoryScan'] : []}
      access="メモリ"
      description="Wasmの線形メモリを覗ける攻撃者を想定し、Vaultの作成の後, 操作列の各操作(解錠の失敗を含む)の後, 施錠と破棄の後 に、秘密や鍵の断片が残っていないかを確かめるテストです(作成の後と、施錠と破棄の後の走査はDEKを含み、各操作の後の走査はDEKを除きます。解錠中のDEKは線形メモリにあるためです)。fidelogic-vaultのCIテストでは、決められた操作列を本番ビルドで実行した後に線形メモリの全体を走査します。"
      class="md:col-span-2"
    >
      <p
        role="note"
        class="rounded-md border border-accent-purple/50 bg-accent-purple/10 px-3 py-2 font-sans text-xs leading-relaxed text-text-primary"
      >
        {REPLAY_NOTICE}
      </p>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class={PRIMARY_BUTTON_CLASS}
          {...unavailableButtonProps(playing, play)}
        >
          {finished ? '最初から再生' : '再生'}
        </button>
        <button
          type="button"
          class={SECONDARY_BUTTON_CLASS}
          {...unavailableButtonProps(finished, showAll)}
        >
          全行を表示
        </button>
        <button
          type="button"
          class={SECONDARY_BUTTON_CLASS}
          {...unavailableButtonProps(step === 0, reset)}
        >
          Clear
        </button>
        <span class="font-mono text-xs text-text-muted">
          {Math.min(step, lines.length)} / {lines.length} 行
        </span>
      </div>

      <ScrollRegion
        label="線形メモリの走査のテストの出力の記録 (横にスクロールできる)"
        class="min-h-24 rounded-md border border-border-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed max-sm:text-xs"
        alwaysFocusable
      >
        {step === 0 ? (
          <p class="font-sans text-text-muted">
            「再生」で、記録を 1 行ずつ流します。
          </p>
        ) : (
          <ol class="space-y-0.5">
            {visibleLines(lines, step).map((raw, index) => (
              <ReplayLine key={index} raw={raw} />
            ))}
          </ol>
        )}
      </ScrollRegion>

      <p role="status" class="sr-only">
        {finished
          ? `再生が終わりました。${summary.tests} 件中 ${summary.passed} 件が成功しました。`
          : ''}
      </p>

      {finished && (
        <div class="space-y-3">
          <p class="text-sm leading-relaxed text-text-secondary">
            {summary.tests} 件のうち、{summary.passed} 件が成功。内訳は、対照が{' '}
            {summary.controls} 件、値が残らないことの確認が {summary.absences}{' '}
            件、準備の確認が{' '}
            {summary.tests - summary.controls - summary.absences}{' '}
            件です。対照は、探す値の計算が正しいことと、走査が値を検出できることの確認で、これが無ければ「残らない」確認に意味がありません。
          </p>
          <Verdict
            tone={absenceTone}
            label={ABSENCE_LABELS[judgement]}
            layer={judgement === 'sound' ? 'Wasm (消去)' : undefined}
            basis="決めた操作の列のどの走査でも、探した値と形は見つかりませんでした。ただし、作成の後と、施錠と破棄の後の走査はDEKを含み、各操作(解錠の失敗を含む)の後の走査はDEKを除きます。解錠中に未知の要求で故障させた Worker の線形メモリは、停止の直前に全体がゼロでした。根拠は Rust のテストと、線形メモリの走査(決めた操作の列と、探す値と形の範囲)で、Rocq の定理はありません。記録は再生で、ブラウザでの実行の結果でも、Release の配布物の走査でもありません。"
          />
          <Verdict
            tone="notBlocked"
            label="解錠中は、線形メモリに DEK がある"
            basis="DEK と読み込んだ Vault は、解錠中は線形メモリにあります。対照のテストは、解錠中の線形メモリで DEK を検出しています。メモリを覗ける攻撃者には、この間は防げません。"
          />
          <div class="space-y-1">
            <p class="font-mono text-xs font-semibold text-text-primary">
              走査が確かめないこと
            </p>
            <ul class="list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-text-secondary">
              {UNCHECKED_SCOPE.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <details class="rounded-md border border-border-subtle">
        <summary class="cursor-pointer p-3 font-mono text-xs text-text-secondary max-sm:py-3.5 pointer-coarse:py-3.5">
          この記録の取得条件
        </summary>
        <div class="px-3 pb-3">
          <Provenance />
        </div>
      </details>
    </AttackCard>
  );
}
