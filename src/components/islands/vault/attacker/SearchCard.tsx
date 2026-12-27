import type { JSX } from 'preact';
import { AttackCard, Verdict } from '../attackerParts';
import { VAULT_FIELD_PROPS } from '../fieldProps';
import {
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '../panelStyles';
import type { CardProps } from './common';

/** 平文の探索で、一覧に出す一致の上限。 */
const MAX_LISTED_MATCHES = 12;

/** 平文の探索のカード。 */
export function SearchCard({ attacker }: CardProps): JSX.Element {
  const { search } = attacker;

  const handleSubmit = (event: Event): void => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const input = form.elements.namedItem('query');
    if (input instanceof HTMLInputElement && input.value !== '') {
      attacker.searchPlaintext(input.value);
    }
  };

  return (
    <AttackCard
      title="平文の探索"
      ranAttacks={search ? ['search'] : []}
      access="読む"
      description="ファイルのバイト列から、文字列の UTF-8 のバイト列を探します。追加したエントリのタイトルやユーザー名を探してみてください。"
    >
      <form class="flex flex-wrap gap-2" onSubmit={handleSubmit}>
        <input
          {...VAULT_FIELD_PROPS}
          name="query"
          type="text"
          required
          aria-label="探す文字列"
          placeholder="探す文字列"
          class={`${INPUT_CLASS} min-w-0 flex-1`}
        />
        <button type="submit" class={PRIMARY_BUTTON_CLASS}>
          探す
        </button>
        <button
          type="button"
          onClick={() => attacker.searchPlaintext('FVAU')}
          class={SECONDARY_BUTTON_CLASS}
        >
          対照: FVAU
        </button>
      </form>
      <p class="font-sans text-[11px] text-text-muted max-sm:text-xs">
        FVAU はヘッダーの magic
        で、平文で書かれています。探索が働くことの対照に使えます。
      </p>

      {search && (
        <div class="space-y-2">
          <p class="font-mono text-xs break-all text-text-primary">
            「{search.query}」({search.queryLength} バイト) を{' '}
            {search.fileLength} バイトから探索: {search.matches.length} 件
          </p>
          {search.matches.length > 0 && (
            <ul class="max-h-32 space-y-0.5 overflow-auto font-mono text-[11px] text-text-secondary max-sm:text-xs">
              {search.matches.slice(0, MAX_LISTED_MATCHES).map((match) => (
                <li key={match.offset}>
                  オフセット {match.offset} ({match.region})
                </li>
              ))}
              {search.matches.length > MAX_LISTED_MATCHES && (
                <li class="text-text-muted">
                  ほか {search.matches.length - MAX_LISTED_MATCHES} 件
                </li>
              )}
            </ul>
          )}
          {search.matches.length === 0 ? (
            <Verdict
              tone="pending"
              label="見つからない"
              basis="追加したエントリの値を探した場合は、平文がファイルに残っていないことを示します (エントリは Wasm が暗号化して書きます)。ファイルに無い文字列を探しても同じ結果になります。なお、docs/assurance-scope.md の表には、ファイルの機密性という独立した項目はありません。"
            />
          ) : (
            <Verdict
              tone="pending"
              label="一致あり"
              basis="ヘッダー、スロットとレコードの枠、未知のレコードは平文で書かれます。短い文字列は、暗号文との偶然の一致も起きます。一致した区間で確かめてください。"
            />
          )}
        </div>
      )}
    </AttackCard>
  );
}
