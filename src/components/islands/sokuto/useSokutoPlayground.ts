import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  NotPrecomputedError,
  type SokutoEngine,
} from '../../../lib/sokuto/engine';
import {
  availableGatingModes,
  buildRequest,
  requestKey,
} from '../../../lib/sokuto/request';
import type {
  GatingMode,
  JudgeRequest,
  JudgeResult,
  SokutoSample,
  Tier,
} from '../../../lib/sokuto/types';

/** 判定の状況。 */
export type JudgeOutcome =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly result: JudgeResult }
  | { readonly status: 'error'; readonly message: string };

/** 画面の状態と操作。 */
export interface SokutoPlayground {
  readonly sample: SokutoSample;
  readonly tier: Tier;
  /** 選べない設定を選んでいた場合は、既定値に戻した後の値。 */
  readonly gatingMode: GatingMode;
  /** 今の選択から作った、判定の要求。 */
  readonly request: JudgeRequest;
  /** 今の要求に対する判定の状況。要求を変えた直後は `loading`。 */
  readonly outcome: JudgeOutcome;
  readonly selectSample: (id: string) => void;
  readonly selectTier: (tier: Tier) => void;
  readonly selectGatingMode: (mode: GatingMode) => void;
}

/** 判定の完了を、要求の鍵と共に覚える。古い要求の結果を、今の要求の結果と取り違えないため。 */
type Settled = { readonly key: string; readonly outcome: JudgeOutcome };

/**
 * Playground の状態を持つフック。
 * 例文、階層、ゲーティングの設定から要求を作り、エンジンの `judge` を呼ぶ。
 *
 * @param engine 判定のエンジン。
 * @param samples 例文の一覧。1 件以上であること。
 * @returns 状態と操作。
 */
export function useSokutoPlayground(
  engine: SokutoEngine,
  samples: readonly SokutoSample[],
): SokutoPlayground {
  const [sampleId, setSampleId] = useState(samples[0]?.id ?? '');
  const [tier, setTier] = useState<Tier>('tier1');
  // 選んだ設定は、階層を変えても覚えておく。その階層に無い設定は、表示の間だけ既定値にする (Tier 2 から Tier 1 に戻すと、選んでいた設定に戻る)。
  const [requestedMode, setRequestedMode] = useState<GatingMode>('default');
  const [settled, setSettled] = useState<Settled | undefined>();

  const sample = samples.find((item) => item.id === sampleId) ?? samples[0];
  if (sample === undefined) {
    throw new Error('例文が 1 件もありません。');
  }
  const gatingMode = availableGatingModes(tier).includes(requestedMode)
    ? requestedMode
    : 'default';
  const request = useMemo(
    () => buildRequest(sample, tier, gatingMode),
    [sample, tier, gatingMode],
  );
  const key = useMemo(() => requestKey(request), [request]);

  useEffect(() => {
    let cancelled = false;
    engine.judge(request).then(
      (result) => {
        if (!cancelled) {
          setSettled({ key, outcome: { status: 'ready', result } });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          const message =
            error instanceof NotPrecomputedError
              ? error.message
              : '判定に失敗しました。';
          setSettled({ key, outcome: { status: 'error', message } });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [engine, request, key]);

  const outcome: JudgeOutcome =
    settled?.key === key ? settled.outcome : { status: 'loading' };

  return {
    sample,
    tier,
    gatingMode,
    request,
    outcome,
    selectSample: setSampleId,
    selectTier: setTier,
    selectGatingMode: setRequestedMode,
  };
}
