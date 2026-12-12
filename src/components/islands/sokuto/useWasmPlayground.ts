import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  createWasmController,
  type WasmControllerState,
} from '../../../lib/sokuto/wasmController';
import {
  classifyDevice,
  type DeviceClassification,
} from '../../../lib/sokuto/wasmEnvironment';
import {
  createWasmRuntime,
  deleteSavedWasmModel,
  inspectWasmDistribution,
  type WasmDistributionInspection,
} from '../../../lib/sokuto/wasmRuntime';
import type { JudgeRequest, SokutoSample } from '../../../lib/sokuto/types';
import { useDraftEditor, type DraftEditor } from './useDraftEditor';

/** 配布物の情報の取得の状況。 */
export type InspectionState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: WasmDistributionInspection }
  | { readonly status: 'error' };

/** 保存したモデルの削除の状況。 */
export type DeletionState = 'idle' | 'deleting' | 'failed';

/** WASM モードの画面の状態と操作。 */
export interface WasmPlayground {
  /** コントローラーの状態 (準備、判定の状況)。 */
  readonly controller: WasmControllerState;
  /** ダウンロード前に示す、配布物の量と保存済みかどうか。 */
  readonly inspection: InspectionState;
  /** 端末の種類。スマートフォンやタブレットでは、準備の前に確認を求める。 */
  readonly device: DeviceClassification;
  /** スマートフォンやタブレットでの、続行の確認に応じたか。 */
  readonly mobileAcknowledged: boolean;
  /** 準備を始められるか。配布物の情報を取得済みで、確認が必要なら応じていること。 */
  readonly canPrepare: boolean;
  /** 直近に判定した要求。結果の表示で、質問の並びと文に使う。 */
  readonly lastRequest: JudgeRequest | undefined;
  readonly editor: DraftEditor;
  readonly setMobileAcknowledged: (value: boolean) => void;
  /** 保存したモデルの削除の状況。 */
  readonly deletion: DeletionState;
  /** 保存したモデルを削除する。準備中は何もしない。読み込み済みの実行環境には影響しない。 */
  readonly deleteSavedModel: () => void;
  /** 配布物の量と保存済みかの確認を、もう一度行う。確認に失敗したときの再試行に使う。 */
  readonly retryInspection: () => void;
  readonly prepare: () => void;
  readonly cancel: () => void;
  readonly judge: () => void;
}

/** 実行しているブラウザから、端末を判定する。 */
function detectDevice(): DeviceClassification {
  const { userAgent, platform, maxTouchPoints } = navigator;
  const userAgentData = (
    navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  ).userAgentData;
  return classifyDevice({
    userAgent,
    platform,
    maxTouchPoints,
    userAgentDataMobile: userAgentData?.mobile,
  });
}

/**
 * WASM モードの画面の状態を持つフック。マウントした時点で、配布物の量と保存済みかを調べる。
 * モデルの取得は、`prepare` を呼ぶまで行わない。アンマウントすると、実行環境を解放する。
 *
 * @param samples 例文の一覧。1 件以上であること。
 * @returns 状態と操作。
 */
export function useWasmPlayground(
  samples: readonly SokutoSample[],
): WasmPlayground {
  const [inspection, setInspection] = useState<InspectionState>({
    status: 'loading',
  });
  // 確認は並行して走りうる。最後に始めた確認の結果だけを反映する。
  const latestInspection = useRef(0);
  const controller = useMemo(
    () =>
      createWasmController({
        createRuntime: ({ onProgress, signal }) =>
          createWasmRuntime({
            environment: {
              crossOriginIsolated: window.crossOriginIsolated,
              hardwareConcurrency: navigator.hardwareConcurrency,
            },
            onProgress,
            signal,
          }),
        checkModelCached: async () => {
          latestInspection.current += 1;
          const order = latestInspection.current;
          try {
            const value = await inspectWasmDistribution();
            if (order === latestInspection.current) {
              setInspection({ status: 'ready', value });
            }
            return value.modelCached;
          } catch (error) {
            if (order === latestInspection.current) {
              // 取得済みの結果がある間の再確認の失敗では、その結果を残す。
              setInspection((current) =>
                current.status === 'ready' ? current : { status: 'error' },
              );
            }
            throw error;
          }
        },
        now: () => performance.now(),
      }),
    [],
  );
  const [, setVersion] = useState(0);
  useEffect(() => {
    const unsubscribe = controller.subscribe(() =>
      setVersion((version) => version + 1),
    );
    void controller.init();
    return () => {
      unsubscribe();
      void controller.dispose();
    };
  }, [controller]);

  const [deletion, setDeletion] = useState<DeletionState>('idle');
  const phase = controller.getState().phase;
  // 準備の完了でモデルが保存されるため、保存済みかの表示を最新にする。
  useEffect(() => {
    if (phase === 'ready') {
      void controller.init();
    }
  }, [phase, controller]);

  const editor = useDraftEditor(samples);
  const device = useMemo(detectDevice, []);
  const [mobileAcknowledged, setMobileAcknowledged] = useState(false);
  const [lastRequest, setLastRequest] = useState<JudgeRequest | undefined>();

  const state = controller.getState();
  const startable = state.phase === 'idle' || state.phase === 'failed';
  const canPrepare =
    startable &&
    deletion !== 'deleting' &&
    inspection.status === 'ready' &&
    (device.kind === 'desktop' || mobileAcknowledged);

  return {
    controller: state,
    inspection,
    device,
    mobileAcknowledged,
    canPrepare,
    lastRequest,
    editor,
    setMobileAcknowledged,
    deletion,
    deleteSavedModel: () => {
      if (
        deletion === 'deleting' ||
        controller.getState().phase === 'preparing'
      ) {
        return;
      }
      setDeletion('deleting');
      deleteSavedWasmModel().then(
        () => {
          setDeletion('idle');
          // 再確認の結果が返るまでの間も、削除の結果を表示に反映する (取得量は、全ファイル分に戻る)。
          setInspection((current) =>
            current.status === 'ready'
              ? {
                  status: 'ready',
                  value: {
                    ...current.value,
                    downloadBytes: current.value.totalBytes,
                    modelCached: false,
                  },
                }
              : current,
          );
          void controller.init();
        },
        () => setDeletion('failed'),
      );
    },
    retryInspection: () => {
      setInspection({ status: 'loading' });
      void controller.init();
    },
    prepare: () => {
      if (canPrepare) {
        void controller.prepare();
      }
    },
    cancel: () => controller.cancel(),
    judge: () => {
      // コントローラーが受け付けない状態では、入力の検査も、結果の欄の要求の差し替えも行わない。
      if (state.phase !== 'ready' || state.busy !== 'none') {
        return;
      }
      // WASM モードは Tier 1 だけで、ゲーティングの上書きを受け付けない。
      const request = editor.createRequest('tier1', 'default');
      if (request === undefined) {
        return;
      }
      setLastRequest(request);
      void controller.judge(request);
    },
  };
}
