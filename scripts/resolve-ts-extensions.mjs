/**
 * `node --test` で `.ts` と `.tsx` のソースを読み込むための、モジュールの解決と読み込みのフック。
 *
 * - 解決: 本体の `.ts` / `.tsx` は、Vite の解決に合わせて、相対 import の拡張子を省いている (`from './vaultLayout'`)。
 *   Node の ESM の解決は拡張子を補わないため、`.ts` / `.tsx` から拡張子の無い相対パスを読み込んで見つからない場合に限り、
 *   `.ts`、`.tsx` の順に付けて解決し直す。
 * - 読み込み: Node の組み込みの型の除去 (type stripping) は JSX を変換しないため、`.tsx` に限り、
 *   devDependencies の `typescript` の `transpileModule` で ESM の JavaScript に変換する。
 *   JSX の設定は `tsconfig.json` (`jsx: react-jsx`、`jsxImportSource: preact`) に合わせる。型の検査はしない。
 *   `.ts` の型の除去は、これまでどおり Node に任せる。
 *
 * 使い方: `node --import ./scripts/resolve-ts-extensions.mjs --test 'src/**\/*.test.ts'`.
 */
import { createRequire, registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 拡張子を補う対象の、相対パスの指定子。拡張子の付いたものは除く。 */
const EXTENSIONLESS_RELATIVE = /^\.{1,2}\/(?:[^/]+\/)*[^/.]+$/;

/** 拡張子を補う対象の、読み込み元のファイル。 */
const TYPESCRIPT_SOURCE = /\.tsx?$/;

/** 補う拡張子。先に一致したものを使う。 */
const CANDIDATE_EXTENSIONS = ['.ts', '.tsx'];

/** devDependencies の `typescript` を、このファイルの位置から解決する `require`。 */
const require = createRequire(import.meta.url);

/**
 * 読み込み済みの `typescript`。`.tsx` を初めて変換するときに限り、遅延して読み込む。
 * `.tsx` を読まないテストの起動を遅くしないためである。
 *
 * @type {typeof import('typescript') | undefined}
 */
let typescript;

/**
 * `.tsx` のソースを、ESM の JavaScript に変換する。
 *
 * @param {string} source `.tsx` のソース。
 * @param {string} fileName エラーの表示に使うファイルのパス。
 * @returns {string} 変換後の JavaScript。
 * @throws {SyntaxError} 構文の誤りがある場合。位置と内容を列挙する。型の誤りは報告しない。
 */
function transpileTsx(source, fileName) {
  typescript ??= require('typescript');
  const ts = typescript;
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      jsxImportSource: 'preact',
    },
  });
  if (diagnostics.length > 0) {
    const messages = diagnostics.map((diagnostic) => {
      const text = ts.flattenDiagnosticMessageText(
        diagnostic.messageText,
        '\n',
      );
      if (diagnostic.file === undefined || diagnostic.start === undefined) {
        return text;
      }
      const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(
        diagnostic.start,
      );
      return `${fileName}:${line + 1}:${character + 1}: ${text}`;
    });
    throw new SyntaxError(`.tsx の変換に失敗。\n${messages.join('\n')}`);
  }
  return outputText;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const fromTypeScript = TYPESCRIPT_SOURCE.test(context.parentURL ?? '');
      if (
        error?.code !== 'ERR_MODULE_NOT_FOUND' ||
        !fromTypeScript ||
        !EXTENSIONLESS_RELATIVE.test(specifier)
      ) {
        throw error;
      }
      for (const extension of CANDIDATE_EXTENSIONS) {
        try {
          return nextResolve(`${specifier}${extension}`, context);
        } catch (retryError) {
          if (retryError?.code !== 'ERR_MODULE_NOT_FOUND') {
            throw retryError;
          }
        }
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) {
      return nextLoad(url, context);
    }
    const fileName = fileURLToPath(url);
    return {
      format: 'module',
      source: transpileTsx(readFileSync(fileName, 'utf8'), fileName),
      shortCircuit: true,
    };
  },
});
