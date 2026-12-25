import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { getScrollBehavior } from '../../../scripts/reducedMotion';
import { needsRevealExplanation } from './hexReveal';
import { stickyTopInset } from './stickyInset';
import { ScrollRegion } from './ScrollRegion';
import {
  describeVaultLayout,
  type SegmentKind,
  type SegmentRole,
  type VaultSegment,
} from './vaultLayout';

/** 区間を選ぶ前の案内。JSX の折り返しは、行を空白でつなぐため、文字列で持つ。 */
const HEX_HINT =
  'バイトをタップ(またはカーソルを合わせる)と、その区間の説明が出ます。';

/** 1 行に並べるバイト数。 */
const BYTES_PER_ROW = 16;

/** 区間の種類ごとの、凡例の名前と、枠と中身の背景のクラス。 */
const KIND_STYLES: Record<
  SegmentKind,
  { name: string; frame: string; body: string }
> = {
  header: {
    name: 'ヘッダー',
    frame: 'bg-accent-cyan/65',
    body: 'bg-accent-cyan/30',
  },
  slotCount: {
    name: 'スロットの数',
    frame: 'bg-accent-cyan/35',
    body: 'bg-accent-cyan/35',
  },
  slot0: {
    name: 'KEK スロット',
    frame: 'bg-accent-green/65',
    body: 'bg-accent-green/30',
  },
  slot1: {
    name: 'KEK スロット',
    frame: 'bg-accent-green/65',
    body: 'bg-accent-green/30',
  },
  slot2: {
    name: 'KEK スロット',
    frame: 'bg-accent-green/65',
    body: 'bg-accent-green/30',
  },
  unknownSlot: {
    name: '未知のスロット',
    frame: 'bg-accent-purple/65',
    body: 'bg-accent-purple/30',
  },
  recordCount: {
    name: 'レコードの数',
    frame: 'bg-accent-coral/35',
    body: 'bg-accent-coral/35',
  },
  manifest: {
    name: 'マニフェスト',
    frame: 'bg-accent-coral/70',
    body: 'bg-accent-coral/32',
  },
  entry: {
    name: 'エントリのチャンク',
    frame: 'bg-accent-coral/55',
    body: 'bg-accent-coral/26',
  },
  unknownRecord: {
    name: '未知のレコード',
    frame: 'bg-accent-purple/65',
    body: 'bg-accent-purple/30',
  },
  unparsed: {
    name: '未解析',
    frame: 'bg-border-strong/60',
    body: 'bg-border-strong/35',
  },
};

/** 区間の先頭に付ける、境目の縦線。隣り合う同系色の区間を見分けるために使う。 */
const SEGMENT_START_CLASS =
  'shadow-[inset_1px_0_0_0_var(--color-text-secondary)]';

/** 凡例に並べる順序。同じ名前の種類は、先に現れたものだけを出す。 */
const LEGEND_ORDER: readonly SegmentKind[] = [
  'header',
  'slotCount',
  'slot0',
  'unknownSlot',
  'recordCount',
  'manifest',
  'entry',
  'unknownRecord',
  'unparsed',
];

/** 区間の役割の表示名。 */
const ROLE_NAMES: Record<SegmentRole, string> = {
  frame: '枠',
  body: '中身',
};

interface HexViewProps {
  /** 表示する Vault ファイルのバイト列。無い場合は案内を出す。 */
  readonly bytes: Uint8Array | undefined;
}

/** 16 進数 2 桁にする。 */
function toHex(value: number): string {
  return value.toString(16).padStart(2, '0');
}

/** 印字できる ASCII はそのまま、それ以外は `.` にする。 */
function toAscii(value: number): string {
  return value >= 0x20 && value < 0x7f ? String.fromCharCode(value) : '.';
}

/** 1 行の中で、同じ区間に属する連続したバイト。 */
interface Run {
  readonly segmentIndex: number;
  readonly start: number;
  readonly end: number;
}

/**
 * Vault ファイルの hex 表示。ヘッダー、KEK スロット、レコードを色分けする。
 *
 * バイトか区間の一覧の行にカーソルを合わせる (タップする) と、その区間を強調し、説明を出す。
 * 区間はファイルの平文の構造 (長さとタグ) から求めたもので、復号はしない。
 *
 * @returns hex 表示の JSX 要素。
 */
export default function HexView({ bytes }: HexViewProps): JSX.Element {
  const [activeIndex, setActiveIndex] = useState<number | undefined>();
  const explanationRef = useRef<HTMLDivElement>(null);
  /** 直近に枠の中で押したポインタの種類。クリックの種類は、ブラウザによって取れないため、押した時点で記録する。 */
  const lastPointerType = useRef('mouse');
  /**
   * タッチとペンのタップで区間を選んだ回数。カーソルを合わせただけの選択と、マウスのクリックでは増えない。
   * タッチでは、タップの前にポインタの進入で同じ区間が選ばれているため、選んだ区間の変化では、タップを検出できない。
   */
  const [tapCount, setTapCount] = useState(0);

  /**
   * タップで区間を選んだ後に、説明が画面から外れていれば、説明へ画面を移す。
   * マウスでは移さない。画面が動くと、カーソルの下のバイトが入れ替わり、選んだ区間が変わるため。
   */
  const selectByClick = (index: number): void => {
    setActiveIndex(index);
    if (lastPointerType.current !== 'mouse') {
      setTapCount((count) => count + 1);
    }
  };

  // 別のファイルに切り替わったら、強調する区間を解除する。
  useEffect(() => {
    setActiveIndex(undefined);
  }, [bytes]);

  // 説明の欄は枠の直下にあり、横向きなどの低い画面では、下にはみ出しやすい。
  // 選んだ直後に、説明が全部見えていなければ、見える最小限の量だけ画面を移す。
  useEffect(() => {
    const explanation = explanationRef.current;
    if (tapCount === 0 || explanation === null) {
      return;
    }
    const { top, bottom } = explanation.getBoundingClientRect();
    const topInset = stickyTopInset();
    if (needsRevealExplanation(top, bottom, window.innerHeight, topInset)) {
      // 貼り付いた部品の下に、説明の上端が隠れないよう、移す位置の余白を合わせる。
      explanation.style.scrollMarginTop = `${topInset + 16}px`;
      explanation.scrollIntoView({
        block: 'nearest',
        behavior: getScrollBehavior(),
      });
    }
  }, [tapCount]);

  const layout = useMemo(
    () => (bytes ? describeVaultLayout(bytes) : undefined),
    [bytes],
  );

  /** バイトごとの、属する区間の番号。 */
  const segmentOf = useMemo(() => {
    const table = new Int32Array(bytes?.length ?? 0).fill(-1);
    layout?.segments.forEach((segment, index) => {
      table.fill(index, segment.start, segment.end);
    });
    return table;
  }, [bytes, layout]);

  const rows = useMemo(() => {
    if (!bytes) {
      return [];
    }
    const result: { offset: number; runs: Run[] }[] = [];
    for (let offset = 0; offset < bytes.length; offset += BYTES_PER_ROW) {
      const end = Math.min(offset + BYTES_PER_ROW, bytes.length);
      const runs: Run[] = [];
      for (let position = offset; position < end; position += 1) {
        const segmentIndex = segmentOf[position] ?? -1;
        const last = runs[runs.length - 1];
        if (last && last.segmentIndex === segmentIndex) {
          runs[runs.length - 1] = { ...last, end: position + 1 };
        } else {
          runs.push({ segmentIndex, start: position, end: position + 1 });
        }
      }
      result.push({ offset, runs });
    }
    return result;
  }, [bytes, segmentOf]);

  if (!bytes || !layout) {
    return (
      <p class="rounded-lg border border-dashed border-border-subtle p-6 text-center font-sans text-xs text-text-muted">
        Vault を作成すると、保管しているファイルのバイト列がここに表示されます。
      </p>
    );
  }

  const segments = layout.segments;
  const active: VaultSegment | undefined =
    activeIndex === undefined ? undefined : segments[activeIndex];

  /** 区間の背景のクラス。区間の先頭のバイトには、境目の縦線を足す。 */
  const classOf = (run: Run): string => {
    const segment = segments[run.segmentIndex];
    if (!segment) {
      return '';
    }
    const style = KIND_STYLES[segment.kind];
    const edge = run.start === segment.start ? ` ${SEGMENT_START_CLASS}` : '';
    const highlight =
      run.segmentIndex === activeIndex
        ? ' underline decoration-text-primary decoration-2 underline-offset-2'
        : '';
    return `${segment.role === 'frame' ? style.frame : style.body}${edge}${highlight}`;
  };

  /** 凡例の 1 項目が表す区間か。3 種の KEK スロットは、1 項目にまとめる。 */
  const isInLegendItem = (kind: SegmentKind, segment: VaultSegment): boolean =>
    segment.kind === kind ||
    (kind === 'slot0' && /^slot[12]$/.test(segment.kind));

  const legendKinds = LEGEND_ORDER.filter((kind) =>
    segments.some((segment) => isInLegendItem(kind, segment)),
  );

  return (
    <div class="space-y-3">
      <ul
        class="flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-[11px] text-text-secondary max-sm:text-xs"
        aria-label="色の凡例"
      >
        {legendKinds.map((kind) => (
          <li key={kind} class="inline-flex items-center gap-1.5">
            <span class="inline-flex" aria-hidden="true">
              <span
                class={`inline-block h-3 w-4 rounded-l-sm ${KIND_STYLES[kind].frame}`}
              ></span>
              {segments.some(
                (segment) =>
                  segment.role === 'body' && isInLegendItem(kind, segment),
              ) && (
                <span
                  class={`inline-block h-3 w-4 rounded-r-sm ${KIND_STYLES[kind].body}`}
                ></span>
              )}
            </span>
            {KIND_STYLES[kind].name}
          </li>
        ))}
        <li class="font-sans text-text-muted">
          見本の左 (濃い色) が枠 (ID、長さ、タグ)、右 (薄い色)
          が中身で、区間の先頭に縦線が入ります。
        </li>
      </ul>

      <ScrollRegion
        label="Vault ファイルの hex 表示"
        class="max-h-[clamp(8rem,calc(100svh-13rem),24rem)] overflow-auto rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-xs leading-6 text-text-primary"
        alwaysFocusable
        onPointerDown={(event) => {
          lastPointerType.current = event.pointerType;
        }}
        onPointerLeave={() => setActiveIndex(undefined)}
      >
        {rows.map((row) => (
          <div key={row.offset} class="flex gap-4 whitespace-pre">
            <span class="text-text-muted select-none">
              {row.offset.toString(16).padStart(6, '0')}
            </span>
            <span class="inline-block w-[48ch]">
              {row.runs.map((run) => (
                <span
                  key={run.start}
                  class={classOf(run)}
                  onPointerEnter={() => setActiveIndex(run.segmentIndex)}
                  onClick={() => selectByClick(run.segmentIndex)}
                >
                  {`${Array.from(bytes.subarray(run.start, run.end), toHex).join(' ')} `}
                </span>
              ))}
            </span>
            <span
              class="hidden text-text-secondary sm:inline"
              aria-hidden="true"
            >
              {Array.from(
                bytes.subarray(row.offset, row.offset + BYTES_PER_ROW),
                toAscii,
              ).join('')}
            </span>
          </div>
        ))}
      </ScrollRegion>

      <div
        ref={explanationRef}
        class="min-h-16 scroll-mb-4 rounded-lg border border-border-subtle bg-surface-subtle/40 p-3 font-mono text-xs leading-relaxed text-text-secondary"
        aria-live="polite"
      >
        {active ? (
          <>
            <p class="text-text-primary">
              {active.label} ({ROLE_NAMES[active.role]})
            </p>
            <p class="text-text-secondary">
              オフセット {active.start} から {active.end - 1}、
              {active.end - active.start} バイト
            </p>
            <p class="font-sans">{active.detail}</p>
          </>
        ) : (
          <p class="font-sans text-text-secondary">{HEX_HINT}</p>
        )}
      </div>

      {layout.error && (
        <p class="rounded-lg border border-accent-coral/40 bg-accent-coral/10 p-3 font-sans text-xs text-accent-coral">
          構造を解析できませんでした: {layout.error}
        </p>
      )}

      <details class="rounded-lg border border-border-subtle bg-surface/60 font-mono text-xs">
        <summary class="cursor-pointer px-3 py-2 text-text-secondary hover:text-text-primary max-sm:py-3.5 pointer-coarse:py-3.5">
          区間の一覧 ({segments.length} 件)
        </summary>
        <div class="max-h-64 overflow-auto border-t border-border-subtle">
          <table class="w-full text-left">
            <thead class="sticky top-0 bg-surface text-text-muted">
              <tr>
                <th class="px-3 py-1.5 font-normal">オフセット</th>
                <th class="px-3 py-1.5 font-normal">長さ</th>
                <th class="px-3 py-1.5 font-normal">区分</th>
                <th class="px-3 py-1.5 font-normal">名前</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((segment, index) => (
                <tr
                  key={segment.start}
                  class={
                    index === activeIndex
                      ? 'bg-surface-subtle text-text-primary'
                      : 'text-text-secondary'
                  }
                  tabindex={0}
                  onPointerEnter={() => setActiveIndex(index)}
                  onPointerLeave={() => setActiveIndex(undefined)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex(undefined)}
                >
                  <td class="px-3 py-1 max-sm:py-3.5 pointer-coarse:py-3.5">
                    {segment.start}
                  </td>
                  <td class="px-3 py-1 max-sm:py-3.5 pointer-coarse:py-3.5">
                    {segment.end - segment.start}
                  </td>
                  <td class="px-3 py-1 max-sm:py-3.5 pointer-coarse:py-3.5">
                    {ROLE_NAMES[segment.role]}
                  </td>
                  <td class="px-3 py-1 max-sm:py-3.5 pointer-coarse:py-3.5">
                    {segment.label}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
