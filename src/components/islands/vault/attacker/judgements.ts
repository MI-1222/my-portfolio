/**
 * ファイルを持ち出した者の攻撃の、結果から「防げた / 防げない」の判定を決める純粋な関数群。
 * 判定の文言は、題材の保証の範囲に合わせる。
 */
import type { VerdictTone } from '../attackerParts';
import type { DictionaryRun } from '../useFileAttacker';
import type { UnlockOutcome } from '../sessionUnlock';

/** 判定のバッジに出す内容。 */
export interface Judgement {
  readonly tone: VerdictTone;
  /** 判定の名前。 */
  readonly label: string;
  /** 止めた層。止めていない場合は省く。 */
  readonly layer?: string;
  /** 判定の根拠。 */
  readonly basis: string;
}

/** 改ざんの後の解錠の失敗の識別子ごとの説明。仕様と、Playground での観測に基づく。 */
const TAMPER_FAILURE_NOTES: Readonly<Record<string, string>> = {
  executionFailed:
    '秘密を使う前の、形式の検査で拒否されました。形式の誤りは、仕様上、認証の失敗と区別して伝えてよい情報です。',
  unsupportedVersion:
    '秘密を使う前の、版の検査で拒否されました。版の非対応は、仕様上、認証の失敗と区別して伝えてよい情報です。',
  authenticationFailed:
    '解錠の中の認証で拒否されました。誤った秘密と同じ失敗で、原因は区別できません。正しい秘密で解錠した場合に限り、改ざんを検知した結果と言えます。',
};

/**
 * 平文の探索の判定。一致の有無だけでは、平文が漏れたかは決まらないため、どちらも保留にする。
 *
 * @param matchCount 一致した件数。
 * @returns 判定。
 */
export function judgeSearch(matchCount: number): Judgement {
  return matchCount === 0
    ? {
        tone: 'pending',
        label: '見つからない',
        basis:
          '追加したエントリの値を探した場合は、平文がファイルに残っていないことを示します (エントリは Wasm が暗号化して書きます)。ファイルに無い文字列を探しても同じ結果になります。なお、docs/assurance-scope.md の表には、ファイルの機密性という独立した項目はありません。',
      }
    : {
        tone: 'pending',
        label: '一致あり',
        basis:
          'ヘッダー、スロットとレコードの枠、未知のレコードは平文で書かれます。短い文字列は、暗号文との偶然の一致も起きます。一致した区間で確かめてください。',
      };
}

/**
 * 1 バイトの改ざんの後の、利用者の解錠の結果の判定。
 * 解錠できれば検知されていない。改ざんの検知と言える失敗の識別子だけを、拒否とする。
 *
 * @param outcome 改ざんの後の解錠の結果。
 * @returns 判定。
 */
export function judgeTamper(outcome: UnlockOutcome): Judgement {
  if (outcome.succeeded) {
    return {
      tone: 'notBlocked',
      label: '検知されず',
      basis: '改ざんしたファイルを解錠できました。',
    };
  }
  if (Object.hasOwn(TAMPER_FAILURE_NOTES, outcome.code)) {
    return {
      tone: 'blocked',
      label: `拒否 (${outcome.code})`,
      layer: 'Wasm',
      basis: `Rust のテスト (Rocq の定理なし)。${TAMPER_FAILURE_NOTES[outcome.code]}`,
    };
  }
  return {
    tone: 'pending',
    label: `判定できない (${outcome.code})`,
    basis:
      '改ざんの検知とは別の失敗です。元に戻してから、解錠し直してください。',
  };
}

/**
 * 巻き戻しの後の、利用者の解錠の結果の判定。ファイルだけでは巻き戻しを検知できない。
 *
 * @param outcome 巻き戻しの後の解錠の結果。
 * @returns 判定。
 */
export function judgeRollback(outcome: UnlockOutcome): Judgement {
  return outcome.succeeded
    ? {
        tone: 'notBlocked',
        label: '検知されず',
        basis:
          '保証なし。読み込みより前の巻き戻しは、ファイルだけでは検知できません (v1 の保証の外)。最後に見た世代をアプリが覚えて、小さい世代を拒否すれば防げますが、SDK は行いません。',
      }
    : {
        tone: 'pending',
        label: `解錠に失敗 (${outcome.code})`,
        basis:
          '巻き戻したファイルを開けませんでした。パスワードを確かめて、解錠し直してください。',
      };
}

/**
 * 終わった辞書攻撃の判定。候補を試し終える前に攻撃が失敗し、解錠もできていない場合は保留にする。
 * それ以外は、解錠の成否によらず防げない攻撃である。
 *
 * @param run 終わった辞書攻撃の経過と結果。
 * @returns 判定。
 */
export function judgeDictionary(
  run: Pick<DictionaryRun, 'attempts' | 'entryCount' | 'failure' | 'cancelled'>,
): Judgement {
  const hit = run.attempts.find((attempt) => attempt.succeeded);
  if (!hit && run.failure) {
    return {
      tone: 'pending',
      label: '判定できない (攻撃を続けられなかった)',
      basis:
        '候補を試し終える前に、SDK が失敗を返しました。保管先のファイルが壊れている場合は、元に戻してから試してください。',
    };
  }
  let label = '防げない (今回の候補では解錠できなかった)';
  if (hit) {
    label = `防げない (「${hit.candidate}」で解錠。エントリ ${run.entryCount ?? '?'} 件を読める)`;
  } else if (run.cancelled) {
    label = '防げない (中止までの候補では解錠できなかった)';
  }
  return {
    tone: 'notBlocked',
    label,
    basis:
      '保証なし。Argon2id は 1 回ごとの計算を重くするだけで、候補に入る弱いパスワードは見つかります。',
  };
}
