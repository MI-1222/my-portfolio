/** 攻撃者のパネル (ファイルを持ち出した者) のカードが共有する型と定数。 */
import type { ReturnOrigin } from '../panelNavigation';
import type { FileAttacker } from '../useFileAttacker';
import type { VaultPlayground } from '../useVaultPlayground';

/** ファイルを持ち出した者のカードに共通の引数。 */
export interface CardProps {
  readonly playground: VaultPlayground;
  readonly attacker: FileAttacker;
}

/** 書き込みの攻撃のカードの題名。戻るリンクの文言にも使う。 */
export const WRITE_CARD_TITLES = {
  tamper: '1 バイトの改ざん',
  rollback: '巻き戻し',
} as const;

/** 書き込みの攻撃のカードの見出しの `id`。利用者のパネルから戻る先になる。 */
export const WRITE_CARD_HEADING_IDS = {
  tamper: 'attack-tamper-heading',
  rollback: 'attack-rollback-heading',
} as const;

/** 書き込みの攻撃のカードの引数。利用者のパネルへ移るための処理を加える。 */
export interface WriteCardProps extends CardProps {
  /** 利用者のパネルへ移る。移る前の場所を渡して、戻るリンクに使う。 */
  readonly onGoToUserPanel: (origin: ReturnOrigin) => void;
}
