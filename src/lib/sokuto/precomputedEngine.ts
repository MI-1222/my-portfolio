/**
 * 事前計算の結果を引くエンジン。推論はせず、要求に一致する結果を返す。
 */
import { NotPrecomputedError, type SokutoEngine } from './engine';
import { findEntry } from './precomputed';
import type { PrecomputedData } from './types';

/**
 * 事前計算のエンジンを作る。
 *
 * @param data 検証済みの事前計算の結果。
 * @returns `judge` が、要求に一致する結果を返すエンジン。一致が無ければ {@link NotPrecomputedError} で拒否する。
 */
export function createPrecomputedEngine(data: PrecomputedData): SokutoEngine {
  return {
    id: 'precomputed',
    judge: (request) => {
      const entry = findEntry(data, request);
      if (entry === undefined) {
        return Promise.reject(new NotPrecomputedError());
      }
      return Promise.resolve({
        response: entry.response,
        timing: entry.timing,
      });
    },
  };
}
