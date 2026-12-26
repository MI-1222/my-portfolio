import type { JSX } from 'preact';
import {
  SUCCEEDED,
  judgeProbe,
  judgeTimeDifference,
  judgeUniformity,
  summarizeSamples,
  type FailureSource,
  type ProbeStep,
} from './apiAttacks';
import {
  FAILURE_PROBES,
  SANDBOX_PASSWORD,
  WARM_UP_ROUNDS,
  type ProbeRun,
} from './apiScenarios';
import { ARGON2_MEMORY_LABEL } from './argon2Load';
import {
  AttackCard,
  LoadNotice,
  Verdict,
  formatMs,
  type VerdictTone,
} from './attackerParts';
import { PRIMARY_BUTTON_CLASS } from './panelStyles';
import { ScrollRegion } from './ScrollRegion';
import {
  MEASURE_ROUNDS,
  type ApiAttackId,
  type ApiAttacker,
} from './useApiAttacker';
import type { VaultPlayground } from './useVaultPlayground';
import { unavailableButtonProps } from '../unavailableButton';

/** 誤った秘密での解錠が、仕様の上で返す失敗の識別子。 */
const AUTHENTICATION_FAILED = 'authenticationFailed';

/** 拒否した層の表示名。 */
const SOURCE_NAMES: Record<FailureSource, string> = {
  wasm: 'Wasm',
  sdk: 'SDK の JS',
  other: '想定外の失敗',
};

/** 拒否した層の並びを、判定の「止めた層」の文にする。 */
function describeLayers(layers: readonly FailureSource[]): string {
  return layers.map((layer) => SOURCE_NAMES[layer]).join(' と ');
}

/** 時間の差の倍率を書く。 */
function formatRatio(value: number): string {
  return value >= 10 ? `${Math.round(value)} 倍` : `${value.toFixed(1)} 倍`;
}

/** 小さい時間も読めるように、ミリ秒を小数点以下 2 桁で書く。 */
function formatFineMs(value: number): string {
  return `${value.toFixed(2)} ms`;
}

interface RunButtonProps {
  readonly attacker: ApiAttacker;
  readonly attack: ApiAttackId;
  readonly children: string;
}

/** 攻撃を実行するボタン。ほかの攻撃を実行中は押せない。 */
function RunButton({
  attacker,
  attack,
  children,
}: RunButtonProps): JSX.Element {
  const running = attacker.running === attack;
  return (
    <button
      type="button"
      {...unavailableButtonProps(
        !attacker.ready || attacker.running !== undefined,
        () => void attacker.run(attack),
      )}
      class={PRIMARY_BUTTON_CLASS}
    >
      {running ? '実行中…' : children}
    </button>
  );
}

/** 攻撃を実行できなかった場合の表示。 */
function RunError({
  attacker,
  attack,
}: {
  readonly attacker: ApiAttacker;
  readonly attack: ApiAttackId;
}): JSX.Element | null {
  const { error } = attacker;
  if (error === undefined || error.attack !== attack) {
    return null;
  }
  return (
    <p
      role="alert"
      class="rounded-md border border-accent-coral/50 bg-accent-coral/10 px-3 py-2 font-sans text-xs text-text-primary"
    >
      攻撃を実行できませんでした: {error.message} ({error.code})
    </p>
  );
}

/** 手順の結果の表示。成功は「成功」、失敗は識別子にする。 */
function describeResult(step: ProbeStep): string {
  return step.code === SUCCEEDED ? '成功' : step.code;
}

/** 手順の結果が、期待どおりか。 */
function matchesExpectation(step: ProbeStep): boolean {
  return step.expect === 'accepted'
    ? step.code === SUCCEEDED
    : step.code !== SUCCEEDED && step.source !== 'other';
}

/**
 * 手順の表。区分ごとにまとめ、呼び出しと、結果の識別子と、拒否した層を並べる。
 * 結果の点は、期待どおりなら緑、外れたら珊瑚色にする。
 *
 * @returns 表の JSX 要素。
 */
function StepTable({
  steps,
  cardTitle,
}: {
  readonly steps: readonly ProbeStep[];
  /** 表を置くカードの題名。同じ表が複数のカードに出るため、読み上げで区別する名前に使う。 */
  readonly cardTitle: string;
}): JSX.Element {
  return (
    <ScrollRegion label={`${cardTitle}の手順の結果の表 (横にスクロールできる)`}>
      <table class="w-full border-collapse font-mono text-xs">
        <thead>
          <tr class="text-left text-text-muted">
            <th class="min-w-36 py-1 pr-3 font-normal">呼び出し</th>
            <th class="py-1 pr-3 font-normal">結果</th>
            <th class="py-1 font-normal">拒否した層</th>
          </tr>
        </thead>
        {groupByStage(steps).map(([stage, group]) => (
          <tbody key={stage}>
            <tr>
              <th
                colSpan={3}
                class="border-t border-border-subtle pt-2 pb-1 text-left font-semibold text-text-secondary"
              >
                {stage}
              </th>
            </tr>
            {group.map((step, index) => (
              <tr key={`${step.operation}-${index}`} class="text-text-primary">
                <td class="py-0.5 pr-3 break-all">{step.operation}</td>
                <td class="py-0.5 pr-3 whitespace-nowrap">
                  <span
                    class={`mr-1.5 inline-block size-2 rounded-full ${matchesExpectation(step) ? 'bg-accent-green' : 'bg-accent-coral'}`}
                    aria-hidden="true"
                  ></span>
                  {describeResult(step)}
                  {step.elapsedMs !== undefined && (
                    <span class="text-text-muted">
                      {' '}
                      (再認証から {formatMs(step.elapsedMs)} 後)
                    </span>
                  )}
                </td>
                <td class="py-0.5 whitespace-nowrap text-text-secondary">
                  {step.source === undefined ? '-' : SOURCE_NAMES[step.source]}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </ScrollRegion>
  );
}

/** 手順を、区分ごとにまとめる。区分と区分の中の順序は、手順の順を保つ。 */
function groupByStage(
  steps: readonly ProbeStep[],
): ReadonlyArray<readonly [string, readonly ProbeStep[]]> {
  const groups: Array<[string, ProbeStep[]]> = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last[0] === step.stage) {
      last[1].push(step);
    } else {
      groups.push([step.stage, [step]]);
    }
  }
  return groups;
}

interface CardProps {
  readonly attacker: ApiAttacker;
}

/** 認証の失敗の一様性と、失敗までの所要時間のカード。 */
function UniformityCard({ attacker }: CardProps): JSX.Element {
  const { uniformity } = attacker;
  const uniform = uniformity && judgeUniformity(uniformity.kinds);
  const timing = uniformity && judgeTimeDifference(uniformity.kinds);
  const attemptCount = uniformity?.kinds.reduce(
    (sum, kind) => sum + kind.attempts.length,
    0,
  );

  let uniformityTone: VerdictTone = 'pending';
  let uniformityLabel = '判定できない';
  if (uniform !== undefined) {
    if (uniform.uniform && uniform.codes[0] === AUTHENTICATION_FAILED) {
      uniformityTone = 'blocked';
      uniformityLabel = '失敗の種類を、識別子と文から区別できない';
    } else if (uniform.uniform) {
      uniformityLabel = '識別子は揃ったが、認証の失敗ではない';
    } else if (uniform.codes.includes(SUCCEEDED)) {
      uniformityTone = 'notBlocked';
      uniformityLabel = '失敗するはずの解錠が成功した';
    } else if (uniform.codes.length > 1 || uniform.messages.length > 1) {
      uniformityTone = 'notBlocked';
      uniformityLabel = '失敗の種類を、識別子か文から区別できた';
    }
  }

  return (
    <AttackCard
      title="認証の失敗の一様性と所要時間"
      ranAttacks={uniformity ? ['uniformity'] : []}
      access="API"
      class="md:col-span-2"
      description={`パスワードを知らない攻撃者として、施錠中のセッションに、失敗する解錠を${FAILURE_PROBES.length}種類、${WARM_UP_ROUNDS + MEASURE_ROUNDS}回ずつ流します。それぞれ最初の${WARM_UP_ROUNDS}回は標本に含めません。返る失敗の識別子と文が、失敗の原因によらず同じか、失敗までの時間に差があるかを調べます。`}
    >
      <LoadNotice>
        {`誤ったパスワードの解錠は、1回ごとに${ARGON2_MEMORY_LABEL} のメモリでArgon2idを計算します。`}
      </LoadNotice>
      <div class="flex flex-wrap items-center gap-2">
        <RunButton attacker={attacker} attack="uniformity">
          失敗を流す
        </RunButton>
        <span class="font-sans text-[11px] text-text-muted max-sm:text-xs">
          試験用の Vault (パスワードは {SANDBOX_PASSWORD}) の複製を使います。
        </span>
      </div>
      <RunError attacker={attacker} attack="uniformity" />
      {uniformity && uniform && timing && (
        <div class="space-y-3">
          <ScrollRegion label="失敗の種類ごとの識別子と所要時間の表 (横にスクロールできる)">
            <table class="w-full border-collapse font-mono text-xs">
              <thead>
                <tr class="text-left text-text-muted">
                  <th class="min-w-28 py-1 pr-3 font-normal">失敗の種類</th>
                  <th class="py-1 pr-3 font-normal">識別子</th>
                  <th class="py-1 pr-3 text-right font-normal">最小</th>
                  <th class="py-1 pr-3 text-right font-normal">中央値</th>
                  <th class="py-1 text-right font-normal">最大</th>
                </tr>
              </thead>
              <tbody>
                {uniformity.kinds.map((kind) => {
                  const summary = summarizeSamples(
                    kind.attempts.map((attempt) => attempt.elapsedMs),
                  );
                  const codes = [
                    ...new Set(kind.attempts.map((attempt) => attempt.code)),
                  ];
                  return (
                    <tr key={kind.id} class="text-text-primary">
                      <td class="py-0.5 pr-3">{kind.label}</td>
                      <td class="py-0.5 pr-3">{codes.join(', ')}</td>
                      <td class="py-0.5 pr-3 text-right whitespace-nowrap">
                        {summary && formatFineMs(summary.min)}
                      </td>
                      <td class="py-0.5 pr-3 text-right whitespace-nowrap">
                        {summary && formatFineMs(summary.median)}
                      </td>
                      <td class="py-0.5 text-right whitespace-nowrap">
                        {summary && formatFineMs(summary.max)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
          <Verdict
            tone={uniformityTone}
            label={uniformityLabel}
            layer={
              uniformityTone === 'blocked'
                ? 'Wasm (認証の失敗を 1 つの状態コードにまとめる)'
                : undefined
            }
            basis={
              uniformityTone === 'blocked'
                ? `Rocq の定理 (unlock_failure_single_status、unlock_failure_indistinguishable。手書きのモデルについて) と Rust のテスト。この実行では、標本の${attemptCount}回すべてが ${uniform.codes.join(', ')} で、文も1種類でした。`
                : `この実行で現れた識別子は ${uniform.codes.join(', ') || 'なし'}、文は ${uniform.messages.length} 種類でした。${uniform.uniform ? '認証の失敗として揃っていないため、一様性の根拠にしません。' : ''}`
            }
          />
          {timing.verdict === 'differs' && timing.fastest && timing.slowest ? (
            <Verdict
              tone="notBlocked"
              label="失敗までの時間に差がある (止まらない)"
              basis={`実行時間は保証の対象外です。中央値は、最も速い「${timing.fastest.label}」が ${formatFineMs(timing.fastest.medianMs)}、最も遅い「${timing.slowest.label}」が ${formatFineMs(timing.slowest.medianMs)} で、${formatRatio(timing.ratio ?? 0)}でした。「誤ったパスワード」の解錠だけがArgon2idを実行します。制御文字を含むパスワードと形式が正しくないリカバリーコードは鍵導出の前に失敗し、PRFでの解錠は Slot 1 が無いためダミーのHKDFを実行します。差はこの違いによると見られますが、この実測では原因まで確かめていません。この差は、攻撃者が選んだ入力の種類ごとの差で、Vault の秘密に依存するかどうかは、この実測では分かりません。`}
            />
          ) : (
            <Verdict
              tone="pending"
              label="この標本では、時間差を判定できない"
              basis={`中央値の差が ${timing.ratio === undefined ? '比べられません' : formatRatio(timing.ratio)}で、判定の閾値 (2 倍) に届きませんでした。差が無いことは示しません。標本は種類ごとに ${uniformity.rounds} 回で、時計の粒度と揺らぎがあります。実行時間は保証の対象外です。`}
            />
          )}
        </div>
      )}
    </AttackCard>
  );
}

/** 手順の列の判定のバッジに出す文言。 */
interface ProbeVerdictText {
  /**
   * 「止めた層」に出す文。省略すると、実際に拒否した層を並べる。
   * 拒否した層と、止める判断をした層が違う場合 (期限の判定は Wasm、施錠後の拒否は SDK の JS) に指定する。
   */
  readonly layer?: string;
  /** 判定の名前。 */
  readonly blockedLabel: string;
  /** 止めたときの根拠。 */
  readonly blockedBasis: string;
  /** 止めていないときの名前。 */
  readonly notBlockedLabel: string;
}

/**
 * 手順の列から、判定のバッジを作る。
 *
 * @returns 判定の JSX 要素。手順が無い場合は `null`。
 */
function ProbeVerdict({
  run,
  text,
  requireNotice = false,
}: {
  readonly run: ProbeRun | undefined;
  readonly text: ProbeVerdictText;
  /** 真なら、`onLocked` の通知が無い場合は、止めたと判定しない。施錠の理由が、呼び出しの拒否だけでは言えないため。 */
  readonly requireNotice?: boolean;
}): JSX.Element | null {
  if (run === undefined) {
    return null;
  }
  const judgement = judgeProbe(run.steps);
  if (
    judgement.verdict === 'blocked' &&
    requireNotice &&
    run.notice === undefined
  ) {
    return (
      <Verdict
        tone="pending"
        label="判定できない"
        basis="呼び出しは拒否されましたが、施錠の通知 (onLocked) が届きませんでした。拒否の理由を、期限や上限での施錠とは言えません。"
      />
    );
  }
  if (judgement.verdict === 'blocked') {
    return (
      <Verdict
        tone="blocked"
        label={text.blockedLabel}
        layer={text.layer ?? describeLayers(judgement.layers)}
        basis={text.blockedBasis}
      />
    );
  }
  if (judgement.verdict === 'notBlocked') {
    return (
      <Verdict
        tone="notBlocked"
        label={text.notBlockedLabel}
        basis="拒否されるはずの呼び出しが、成功しました。"
      />
    );
  }
  return (
    <Verdict
      tone="pending"
      label="判定できない"
      basis="期待した結果が得られませんでした (成功するはずの呼び出しの失敗、または SDK のエラーでない失敗)。"
    />
  );
}

/** 施錠中と破棄後のハンドルのカード。 */
function HandlesCard({ attacker }: CardProps): JSX.Element {
  return (
    <AttackCard
      title="施錠中と破棄したセッションの呼び出し"
      ranAttacks={attacker.handles ? ['handles'] : []}
      access="API"
      description="解錠していないセッションと、lock() で破棄したセッションに、エントリの一覧、追加、保存、再認証、パスワードの変更を呼びます。破棄したセッションを、再び使えるかを調べます。"
    >
      <div class="flex flex-wrap items-center gap-2">
        <RunButton attacker={attacker} attack="handles">
          呼び出す
        </RunButton>
      </div>
      <RunError attacker={attacker} attack="handles" />
      {attacker.handles && (
        <div class="space-y-3">
          <StepTable
            steps={attacker.handles.steps}
            cardTitle="施錠中と破棄したセッションの呼び出し"
          />
          <ProbeVerdict
            run={attacker.handles}
            text={{
              blockedLabel: '施錠中と破棄後の呼び出しは、すべて拒否',
              blockedBasis:
                '施錠中の拒否は、Rocq の定理 (table_access_requires_unlocked。手書きのモデルについて) と Rust のテストが根拠です。破棄後は、Worker が停止しているため SDK の JS が closed で拒否し、Wasm のハンドル表には届きません。そのため、破棄したハンドルの定理 (destroyed_handle_always_rejected) は、この操作の根拠になりません。JavaScript 側の処理は保証の対象外で、根拠はこの実行の観測だけです。',
              notBlockedLabel: '拒否されるはずの呼び出しが成功した',
            }}
          />
        </div>
      )}
    </AttackCard>
  );
}

/** 再認証の無い特権操作のカード。 */
function PrivilegedCard({ attacker }: CardProps): JSX.Element {
  const { limits } = attacker;
  return (
    <AttackCard
      title="再認証の無い特権操作"
      ranAttacks={attacker.privileged ? ['privileged'] : []}
      access="API"
      description={`解錠済みのセッションを手にした攻撃者として、パスワードの変更と、Slot 1 の追加と削除を呼びます。再認証が無い場合、誤ったパスワードで再認証した場合、正しいパスワードで再認証した場合、有効期間 (この試験では ${limits.reauthWindowMs / 1000} 秒) の後の場合を試します。`}
    >
      <div class="flex flex-wrap items-center gap-2">
        <RunButton attacker={attacker} attack="privileged">
          特権操作を呼ぶ
        </RunButton>
        <span class="font-sans text-[11px] text-text-muted max-sm:text-xs">
          有効期間の経過まで、数秒かかります。
        </span>
      </div>
      <RunError attacker={attacker} attack="privileged" />
      {attacker.privileged && (
        <div class="space-y-3">
          <StepTable
            steps={attacker.privileged.steps}
            cardTitle="再認証の無い特権操作"
          />
          <ProbeVerdict
            run={attacker.privileged}
            text={{
              blockedLabel:
                '再認証が無いか、有効期間の外の特権操作は、すべて拒否',
              blockedBasis:
                'Rocq の定理 (privileged_requires_reauth、privileged_without_reauth_rejected。手書きのモデルについて) と Rust のテストが根拠です。正しいパスワードで再認証した後の許可は、正しい挙動で、攻撃が成り立つのは、正しいパスワードを知っている場合に限ります。有効期間の判定に使う経過は、SDK の JS が 1 秒ごとに通知するため (保証の対象外)、終わりは設定から 1 秒ほどずれることがあります。',
              notBlockedLabel: '再認証の無い特権操作が成功した',
            }}
          />
        </div>
      )}
    </AttackCard>
  );
}

/** 連続失敗と期限のカード。 */
function LimitsCard({ attacker }: CardProps): JSX.Element {
  const { limits, failureLimit, idleLimit } = attacker;
  return (
    <AttackCard
      title="連続失敗と無操作の期限"
      ranAttacks={[
        ...(failureLimit ? (['failureLimit'] as const) : []),
        ...(idleLimit ? (['idleLimit'] as const) : []),
      ]}
      access="API"
      description={`解錠済みのセッションを、再認証の連続失敗 (上限 ${limits.maxReauthFailures} 回) と、無操作 (期限 ${limits.idleLimitMs / 1000} 秒) で、施錠させられるかを調べます。SDK の既定は、上限 5 回、期限 300 秒です。`}
      class="md:col-span-2"
    >
      <div class="grid gap-4 md:grid-cols-2">
        <div class="min-w-0 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <RunButton attacker={attacker} attack="failureLimit">
              誤った再認証を続ける
            </RunButton>
          </div>
          <RunError attacker={attacker} attack="failureLimit" />
          {failureLimit && (
            <div class="space-y-3">
              <StepTable
                steps={failureLimit.steps}
                cardTitle="連続失敗の上限"
              />
              <p class="font-mono text-xs text-text-secondary">
                onLocked の通知:{' '}
                {failureLimit.notice
                  ? `${failureLimit.notice.reason} (最初の失敗から ${formatMs(failureLimit.notice.afterMs)} 後)`
                  : 'なし'}
              </p>
              <ProbeVerdict
                run={failureLimit}
                requireNotice
                text={{
                  blockedLabel:
                    '連続失敗の上限で施錠し、その後は正しいパスワードも拒否',
                  blockedBasis:
                    'Rocq の定理 (reauth_consecutive_failures_lock、expired_handle_rejected。手書きのモデルについて) と Rust のテストが根拠です。施錠後の拒否は、Worker が停止しているため SDK の JS が行います。連続失敗でも、通知の理由は期限と同じ expired で、区別できません。',
                  notBlockedLabel: '上限の後も、呼び出しが成功した',
                }}
              />
              <p class="font-sans text-[11px] leading-relaxed text-text-muted max-sm:text-xs">
                この回数の上限は再認証だけに掛かります。施錠中の解錠の失敗には、上限がありません
                (L1 の辞書攻撃を参照)。
              </p>
            </div>
          )}
        </div>
        <div class="min-w-0 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <RunButton attacker={attacker} attack="idleLimit">
              操作せずに待つ
            </RunButton>
            <span class="font-sans text-[11px] text-text-muted max-sm:text-xs">
              期限の通知まで、数秒かかります。
            </span>
          </div>
          <RunError attacker={attacker} attack="idleLimit" />
          {idleLimit && (
            <div class="space-y-3">
              <StepTable steps={idleLimit.steps} cardTitle="無操作の期限" />
              <p class="font-mono text-xs text-text-secondary">
                onLocked の通知:{' '}
                {idleLimit.notice
                  ? `${idleLimit.notice.reason} (解錠から ${formatMs(idleLimit.notice.afterMs)} 後)`
                  : 'なし'}
              </p>
              <ProbeVerdict
                run={idleLimit}
                requireNotice
                text={{
                  layer:
                    'Wasm (期限の判定)、SDK の JS (経過の通知と、施錠後の Worker の停止)',
                  blockedLabel: '無操作の期限で施錠し、その後の呼び出しは拒否',
                  blockedBasis:
                    'Rocq の定理 (elapse_locks_expired、expired_handle_rejected。手書きのモデルについて) と Rust のテストが根拠です。経過は SDK の JS が 1 秒ごとに通知し、保証の対象外です。通知が止まると、期限では施錠されません。施錠後の拒否は、Worker が停止しているため SDK の JS が行います。',
                  notBlockedLabel: '期限を過ぎても、呼び出しが成功した',
                }}
              />
            </div>
          )}
        </div>
      </div>
    </AttackCard>
  );
}

interface ApiAttackerCardsProps {
  readonly playground: VaultPlayground;
  /** 攻撃の状態と操作。実行した攻撃を、ほかの表示 (保証のマトリクス) でも使うため、呼び出し側が持つ。 */
  readonly attacker: ApiAttacker;
}

/**
 * 攻撃者のパネルのうち、API を呼べる者 (L2) の攻撃のカード。
 *
 * 利用者の Vault には触れず、パスワードを知っている試験用の Vault で、SDK を実際に呼ぶ。
 * 判定のバッジは、実際の結果と、止めた層・根拠 (保証の範囲) を示す。
 *
 * @returns カードの並びの JSX 要素。
 */
export default function ApiAttackerCards({
  playground,
  attacker,
}: ApiAttackerCardsProps): JSX.Element {
  return (
    <div class="space-y-3">
      {!attacker.ready && (
        <p class="rounded-lg border border-dashed border-border-subtle p-6 text-center font-sans text-xs text-text-muted">
          {playground.phase === 'loadFailed'
            ? 'SDK の読み込みに失敗したため、攻撃を試せません。'
            : 'SDK を読み込み中です。'}
        </p>
      )}
      <div class="grid gap-4 md:grid-cols-2">
        <UniformityCard attacker={attacker} />
        <HandlesCard attacker={attacker} />
        <PrivilegedCard attacker={attacker} />
        <LimitsCard attacker={attacker} />
      </div>
    </div>
  );
}
