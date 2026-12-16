import { LITERAL_FIELD_PROPS } from '../literalFieldProps';

/**
 * Vault のパネルの入力欄に付ける、共通の属性。
 *
 * タイトル、URL、パスワード、探す文字列などは、自然な文章ではなく、大文字と小文字を区別する文字列である。
 * 文字列を書き換えない属性 (`LITERAL_FIELD_PROPS`) に、パスワードマネージャへの指定 (`data-*`) を足す。
 * 指定は、検証用の仮の値を保存する提案を避けるために付ける。
 */
export const VAULT_FIELD_PROPS = {
  ...LITERAL_FIELD_PROPS,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
} as const;
