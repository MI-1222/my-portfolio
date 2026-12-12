/**
 * 事前計算の結果 (`precomputed.json`) を読み込み、検証して公開する。
 *
 * JSON は `pnpm run generate:sokuto` が作る。読み込みの時点で検証するため、
 * 形が壊れた JSON は、ビルドかテストの段階で例外になる。
 */
import { validatePrecomputed } from '../../lib/sokuto/precomputed';
import type { PrecomputedData } from '../../lib/sokuto/types';
import rawPrecomputed from './precomputed.json' with { type: 'json' };

/** 検証済みの、事前計算の結果。 */
export const precomputed: PrecomputedData = validatePrecomputed(rawPrecomputed);
