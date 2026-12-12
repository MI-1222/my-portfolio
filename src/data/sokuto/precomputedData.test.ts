/**
 * 事前計算の結果の実データ (`precomputed.json`) の検査。
 *
 * 形の検証 (`validatePrecomputed`) は読み込みの時点で通っている。
 * ここでは、今の例文との対応と、ゲーティングの閾値と OOD の判定の整合を確かめる。
 * 例文を直したのに結果を作り直し忘れると、ここで失敗する。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCorrespondence } from '../../lib/sokuto/precomputed';
import {
  availableGatingModes,
  TUNED_ENERGY_THRESHOLD,
} from '../../lib/sokuto/request';
import type {
  GatingMode,
  PrecomputedEntry,
  SokutoAnswer,
  Tier,
} from '../../lib/sokuto/types';
import { precomputed } from './precomputedData';
import { samples } from './samples';

/** 階層と設定の組に一致する結果を、例文の順に返す。 */
function entriesOf(tier: Tier, mode: GatingMode): PrecomputedEntry[] {
  return precomputed.results.filter(
    (entry) => entry.request.tier === tier && entry.gatingMode === mode,
  );
}

/** Tier 1 の既定値の、エネルギーの閾値 (sokuto の `GatingThresholds` の既定値)。 */
const TIER1_DEFAULT_ENERGY_THRESHOLD = -1.0;

/** 配布の Tier 2 の、エネルギーの閾値 (配布物の `calibration.json`)。 */
const TIER2_ENERGY_THRESHOLD = 1.0;

describe('precomputed.json', () => {
  test('例文との対応に、違反が無い。', () => {
    assert.deepEqual(checkCorrespondence(precomputed, samples), []);
  });

  test('結果の数は、例文の数 × 階層ごとの設定の数に等しい。', () => {
    const perSample = (['tier1', 'tier2'] as const).reduce(
      (sum, tier) => sum + availableGatingModes(tier).length,
      0,
    );
    assert.equal(precomputed.results.length, samples.length * perSample);
  });

  test('応答のモデル名が、要求の階層と対応する。', () => {
    for (const entry of precomputed.results) {
      assert.equal(
        entry.response.model,
        `sokuto-${entry.request.tier}-fp32`,
        `${entry.sampleId} / ${entry.request.tier}`,
      );
    }
  });

  test('Tier 1 の既定値と調整後で、Choice の採択と確率とエネルギー、Score と Noul の回答の全体が同じになる。', () => {
    // 調整後は energy_threshold だけを変える。OOD の判定とそれに伴う経路だけが、変わりうる。
    const byDefault = entriesOf('tier1', 'default');
    const tuned = entriesOf('tier1', 'tuned');
    assert.equal(byDefault.length, samples.length);
    assert.equal(tuned.length, samples.length);
    for (const entry of byDefault) {
      const other = tuned.find((item) => item.sampleId === entry.sampleId);
      assert.ok(other, `例文 ${entry.sampleId}`);
      for (const [id, answer] of Object.entries(entry.response.answers)) {
        const counterpart: SokutoAnswer | undefined =
          other.response.answers[id];
        const label = `${entry.sampleId} / ${id}`;
        assert.ok(counterpart, label);
        if (answer.type === 'choice' && counterpart.type === 'choice') {
          assert.equal(answer.choice, counterpart.choice, label);
          assert.deepEqual(
            answer.probabilities,
            counterpart.probabilities,
            label,
          );
          assert.equal(answer.confidence, counterpart.confidence, label);
          assert.equal(
            answer.gating?.energy,
            counterpart.gating?.energy,
            label,
          );
        } else {
          assert.deepEqual(answer, counterpart, label);
        }
      }
    }
  });

  /** 階層、設定、閾値、(Tier 1 のように) 閾値だけで OOD が決まるか。 */
  const thresholdCases = [
    ['tier1', 'default', TIER1_DEFAULT_ENERGY_THRESHOLD],
    ['tier1', 'tuned', TUNED_ENERGY_THRESHOLD],
  ] as const;
  for (const [tier, mode, threshold] of thresholdCases) {
    test(`${tier} の ${mode}: Choice の OOD は、エネルギーが閾値 ${threshold} を超えるときだけ真になる。`, () => {
      let checked = 0;
      for (const entry of entriesOf(tier, mode)) {
        for (const [id, answer] of Object.entries(entry.response.answers)) {
          if (answer.type !== 'choice' || answer.gating?.energy === undefined) {
            continue;
          }
          assert.equal(
            answer.gating.is_ood,
            answer.gating.energy > threshold,
            `${entry.sampleId} / ${id} (エネルギー ${answer.gating.energy})`,
          );
          checked += 1;
        }
      }
      assert.ok(checked > 0, 'エネルギーを持つ Choice が 1 件も無い');
    });
  }

  test('tier2 の既定値: エネルギーが閾値 1.0 を超える Choice は、OOD になる。', () => {
    // 配布の Tier 2 は、エネルギーに加えて確信度と差を使う複合の判定を持つ。閾値の超過は十分条件である。
    let checked = 0;
    for (const entry of entriesOf('tier2', 'default')) {
      for (const [id, answer] of Object.entries(entry.response.answers)) {
        if (answer.type !== 'choice' || answer.gating?.energy === undefined) {
          continue;
        }
        if (answer.gating.energy > TIER2_ENERGY_THRESHOLD) {
          assert.equal(answer.gating.is_ood, true, `${entry.sampleId} / ${id}`);
          checked += 1;
        }
      }
    }
    assert.ok(checked > 0, '閾値を超えた Choice が 1 件も無い');
  });
});
