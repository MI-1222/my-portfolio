/**
 * 大文字と小文字を区別する文字列 (識別子、URL、パスワードなど) の入力欄に付ける、共通の属性。
 *
 * スマートフォンの既定の動作 (文頭の自動の大文字化、自動修正、スペルチェック、入力履歴の補完) は、入力した文字列を書き換えるため、無効にする。
 *
 * 小文字の `autocorrect` と書いてはならない。Chromium では boolean のプロパティとして設定され、文字列の 'off' が真と解釈されて、属性が 'on' になる。
 * `autoCorrect` はプロパティに無い名前のため、属性として設定される。
 */
export const LITERAL_FIELD_PROPS = {
  autocomplete: 'off',
  autoCorrect: 'off',
  autocapitalize: 'off',
  spellcheck: false,
} as const;
