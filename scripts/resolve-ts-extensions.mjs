/**
 * `node --test` で `.ts` のソースを読み込むための、モジュールの解決のフック。
 *
 * 本体の `.ts` は、Vite の解決に合わせて、相対 import の拡張子を省いている (`from './vaultLayout'`)。
 * Node の ESM の解決は拡張子を補わないため、`.ts` から拡張子の無い相対パスを読み込んで見つからない場合に限り、
 * `.ts` を付けて解決し直す。型の除去は Node の組み込みの機能 (type stripping) に任せる。
 *
 * 使い方: `node --import ./scripts/resolve-ts-extensions.mjs --test 'src/**\/*.test.ts'`.
 */
import { registerHooks } from 'node:module';

/** 拡張子を補う対象の、相対パスの指定子。拡張子の付いたものは除く。 */
const EXTENSIONLESS_RELATIVE = /^\.{1,2}\/(?:[^/]+\/)*[^/.]+$/;

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const fromTypeScript = context.parentURL?.endsWith('.ts') ?? false;
      if (
        error?.code === 'ERR_MODULE_NOT_FOUND' &&
        fromTypeScript &&
        EXTENSIONLESS_RELATIVE.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw error;
    }
  },
});
