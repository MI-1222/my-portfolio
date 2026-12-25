import eslintPluginAstro from 'eslint-plugin-astro';
import eslintPluginTailwindcss from 'eslint-plugin-tailwindcss';
import tseslint from 'typescript-eslint';

export default [
  {
    // 生成物と、git で追跡しない手元のディレクトリは、ESLint の対象からも明示して除外する。
    ignores: [
      'dist/**',
      '.astro/**',
      '.agent/**',
      '.agents/**',
      '.agent-knowledge/**',
      '.archify/**',
      '.claude/**',
      '.local/**',
      '.wrangler/**',
      'test-results/**',
      'playwright-report/**',
      'public/demos/**',
    ],
  },

  // TypeScriptの推奨ルール。
  ...tseslint.configs.recommended,

  // Astroの推奨ルール。
  ...eslintPluginAstro.configs.recommended,

  // Tailwind CSSの推奨ルール。
  {
    files: ['**/*.{js,mjs,cjs,ts,jsx,tsx,astro}'],
    plugins: {
      tailwindcss: eslintPluginTailwindcss,
    },
    settings: {
      tailwindcss: {
        cssConfigPath: 'src/styles/global.css',
      },
    },
    rules: {
      ...eslintPluginTailwindcss.configs.recommended.rules,
      // クラス名の並び順はPrettierプラグイン(prettier-plugin-tailwindcss)に委ねるため無効化。
      'tailwindcss/classnames-order': 'off',
      // AstroのスコープドCSSクラスとの併用を許容するため無効化。
      'tailwindcss/no-custom-classname': 'off',
    },
  },
  {
    rules: {
      // --- Astro固有の安全・記法ルール ---
      // XSSリスクがある`set:html`の使用を警告。
      'astro/no-set-html-directive': 'warn',
      // `class:list`ディレクティブの使用を推奨。
      'astro/prefer-class-list-directive': 'warn',
      // `style`タグ内で定義した変数の未使用を検知。
      'astro/no-unused-define-vars-in-style': 'warn',

      // --- 一般的な品質ルール ---
      // 厳格な等価演算子 (`===`, `!==`) を強制。
      eqeqeq: ['error', 'always'],
      // 再代入されない変数は`const`を強制。
      'prefer-const': 'error',
      // `var`の使用を禁止。
      'no-var': 'error',
      // 未使用変数の検知はtypescript-eslint版に一本化する。
      // 素のルールは型の中の関数シグネチャの引数名を誤検知するため無効化。
      'no-unused-vars': 'off',
      // 未使用変数をエラー化 (`_`から始まる名前は許可)。
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      // デバッグ用の`console.log`を警告 (warn, error は許可)。
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
];
