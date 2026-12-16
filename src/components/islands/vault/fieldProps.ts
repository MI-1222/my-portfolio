/**
 * Vault のパネルの入力欄に付ける、共通の属性。
 *
 * タイトル、URL、パスワード、探す文字列などは、自然な文章ではなく、大文字と小文字を区別する文字列である。
 * スマートフォンの既定の動作 (文頭の自動の大文字化、自動修正、スペルチェック) は、入力した文字列を書き換えるため、無効にする。
 * パスワードマネージャへの指定 (`data-*`) は、検証用の仮の値を保存する提案を避けるために付ける。
 */
export const LITERAL_FIELD_PROPS = {
  autocomplete: 'off',
  // 小文字の `autocorrect` は、Chromium では boolean のプロパティとして設定され、文字列の 'off' が真と解釈されて属性が 'on' になる。
  // `autoCorrect` はプロパティに無い名前のため、属性として設定される。
  autoCorrect: 'off',
  autocapitalize: 'off',
  spellcheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
} as const;
