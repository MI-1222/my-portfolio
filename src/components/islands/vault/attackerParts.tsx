/**
 * 攻撃者のパネルの各段階 (ファイルを持ち出した者、API を呼べる者、メモリを覗ける者) で共通に使う、判定のバッジとカードの部品。
 */
import type { ComponentChildren, JSX } from 'preact';
import type { AttackId } from './assuranceMatrix';
import { RelatedProperties } from './RelatedProperties';
import { useRef } from 'preact/hooks';
import { useFocusFallback } from '../useFocusFallback';

/** 判定の種類。 */
export type VerdictTone = 'blocked' | 'notBlocked' | 'pending';

/** 判定の種類ごとの、枠と点のクラス。文字の色は、ライトテーマで読めるよう `text-text-primary` にそろえる。 */
const VERDICT_STYLES: Record<VerdictTone, { frame: string; dot: string }> = {
  blocked: {
    frame: 'border-accent-green/50 bg-accent-green/10',
    dot: 'bg-accent-green',
  },
  notBlocked: {
    frame: 'border-accent-coral/50 bg-accent-coral/10',
    dot: 'bg-accent-coral',
  },
  pending: {
    frame: 'border-border-subtle bg-surface-subtle/40',
    dot: 'bg-text-muted',
  },
};

/** ミリ秒を、小数点以下 0 桁で書く。 */
export function formatMs(value: number): string {
  return `${Math.round(value).toLocaleString('ja-JP')} ms`;
}

interface LoadNoticeProps {
  /** 注記の主語になる、負荷のかかる操作の説明。 */
  readonly children: ComponentChildren;
}

/**
 * 実行前に出す、Argon2id の負荷の注記。
 * 所要時間は端末で大きく変わるため、数値は書かない。
 *
 * @returns 注記の JSX 要素。
 */
export function LoadNotice({ children }: LoadNoticeProps): JSX.Element {
  return (
    <p class="font-sans text-xs leading-relaxed text-text-muted">
      {children}端末によっては、時間がかかります。
    </p>
  );
}

interface VerdictProps {
  readonly tone: VerdictTone;
  /** 判定の名前。 */
  readonly label: string;
  /** 止めた層。止めていない場合は `undefined`。 */
  readonly layer?: string;
  /** 判定の根拠。 */
  readonly basis: string;
}

/**
 * 攻撃の判定のバッジ。止めた層と根拠を、実際の結果と保証の範囲に合わせて示す。
 *
 * @returns 判定の JSX 要素。
 */
export function Verdict({
  tone,
  label,
  layer,
  basis,
}: VerdictProps): JSX.Element {
  const style = VERDICT_STYLES[tone];
  return (
    <div
      class={`space-y-1 rounded-md border px-3 py-2 font-mono text-xs leading-relaxed text-text-primary ${style.frame}`}
    >
      <p class="flex items-center gap-2 font-semibold">
        <span
          class={`inline-block size-2 shrink-0 rounded-full ${style.dot}`}
          aria-hidden="true"
        ></span>
        判定: {label}
      </p>
      {layer && <p class="text-text-secondary">止めた層: {layer}</p>}
      <p class="font-sans text-text-secondary">根拠: {basis}</p>
    </div>
  );
}

/** 攻撃の手段。見出しの横の印になる。 */
export type AttackAccess = '読む' | '書く' | 'API' | 'メモリ';

/** 攻撃の手段ごとの、印の文言。 */
const ACCESS_LABELS: Record<AttackAccess, string> = {
  読む: 'ファイルを読む',
  書く: 'ファイルを書く',
  API: 'API を呼ぶ',
  メモリ: 'メモリを覗く (記録の再生)',
};

interface AttackCardProps {
  /** 見出し。 */
  readonly title: string;
  /** 見出しの横に付ける、攻撃の手段の印。 */
  readonly access: AttackAccess;
  /** 攻撃の説明。 */
  readonly description: string;
  /** カードが扱う攻撃のうち、結果が表示されているもの。関係する保証の行を、カードの末尾に出す。 */
  readonly ranAttacks: readonly AttackId[];
  /** 見出しの `id`。指定すると、他の場所からの移動の先になる。見出しは、指定の有無によらずフォーカスを受けられる。 */
  readonly headingId?: string;
  /** 追加のクラス。 */
  readonly class?: string;
  readonly children: ComponentChildren;
}

/**
 * 攻撃 1 つ分のカード。
 *
 * @returns カードの JSX 要素。
 */
export function AttackCard({
  title,
  access,
  description,
  ranAttacks,
  headingId,
  class: extraClass = '',
  children,
}: AttackCardProps): JSX.Element {
  const cardRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 「元に戻す」のように、押すと消えるボタンがある。
  useFocusFallback(cardRef, headingRef);
  return (
    <article
      ref={cardRef}
      class={`min-w-0 space-y-3 rounded-lg border border-border-subtle bg-canvas/60 p-4 ${extraClass}`}
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4
          ref={headingRef}
          id={headingId}
          tabindex={-1}
          class="font-mono text-sm font-semibold text-text-primary"
        >
          {title}
        </h4>
        <span class="rounded-full border border-border-subtle px-2 py-0.5 font-mono text-[11px] text-text-secondary max-sm:text-xs">
          {ACCESS_LABELS[access]}
        </span>
      </div>
      <p class="text-sm leading-relaxed text-text-secondary">{description}</p>
      {children}
      <RelatedProperties cardTitle={title} attacks={ranAttacks} />
    </article>
  );
}
