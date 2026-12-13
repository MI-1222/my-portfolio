/**
 * sokuto の Playground で試せる例文。
 *
 * すべて自作の文で、データセットの原文を使わない。想定内、境界、想定外の 3 種類に分ける。
 * `state` と `questions` は、そのまま判定の要求の本文になる。事前計算の結果 (`precomputed.json`) は、
 * この一覧の各例文に対して作る。文や質問を直したら、結果を作り直す。
 *
 * 相対日時 (「昨日」など) は使わない。sokuto は基準時刻の UTC の日付で解決するため、日本時間の感覚とずれる。
 */
import type {
  ChoiceQuestion,
  SampleKind,
  ScoreQuestion,
  SokutoSample,
} from '../../lib/sokuto/types';

/** 例文の分類の表示名と、並べる順。 */
export const SAMPLE_KINDS: readonly {
  readonly kind: SampleKind;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    kind: 'in-scope',
    label: '想定内',
    description: '候補のどれかに、はっきり当てはまる入力。',
  },
  {
    kind: 'boundary',
    label: '境界',
    description: '候補の境目にある入力, 手がかりの少ない入力。',
  },
  {
    kind: 'out-of-scope',
    label: '想定外',
    description: '候補のどれにも当てはまらない入力。',
  },
];

/** 問い合わせの担当部門を選ぶ質問 (候補は 4 つ)。 */
const departmentFour: ChoiceQuestion = {
  type: 'choice',
  instructions: '問い合わせの担当部門を判定してください。',
  criteria: {
    technical: '製品の不具合や使い方に関する技術的な問い合わせ',
    billing: '請求や支払い、領収書に関する問い合わせ',
    sales: '製品の導入や見積もり、新規購入の相談',
    general: 'その他の一般的な問い合わせ',
  },
};

/** 問い合わせの担当部門を選ぶ質問 (候補は 3 つ。「その他」を置かない)。 */
const departmentThree: ChoiceQuestion = {
  type: 'choice',
  instructions: '問い合わせの担当部門を判定してください。',
  criteria: {
    technical: '製品の不具合や使い方に関する技術的な問い合わせ',
    billing: '請求や支払い、領収書に関する問い合わせ',
    sales: '製品の導入や見積もり、新規購入の相談',
  },
};

/** レビューの感情を選ぶ質問 (候補は 3 つ)。 */
const sentimentThree: ChoiceQuestion = {
  type: 'choice',
  instructions: 'レビュー全体の評価を判定してください。',
  criteria: {
    positive: '全体として好意的で、おすすめしたい内容',
    neutral: '良い点も悪い点も述べておらず、事実だけを書いた内容',
    negative: '全体として否定的で、おすすめできない内容',
  },
};

/** 満足度を 5 段階で評価する質問。 */
const satisfactionFive: ScoreQuestion = {
  type: 'score',
  instructions: '投稿者の満足度を評価してください。',
  criteria: [
    '全く満足していない',
    'あまり満足していない',
    'どちらともいえない',
    'やや満足している',
    '非常に満足している',
  ],
};

/** 公開している例文。一覧には、この順に並べる。 */
export const samples: readonly SokutoSample[] = [
  {
    id: 'support-desk',
    kind: 'in-scope',
    title: 'サポート窓口の振り分け',
    note: '製品の不具合で、技術の窓口が担当する問い合わせ。担当部門の判定, 緊急度の4段階評価 を同時に行う。',
    expected: {
      department: {
        kind: 'choice',
        acceptable: ['technical'],
        best: 'technical',
      },
      urgency: { kind: 'score', min: 0, max: 1 },
    },
    state:
      '購入したワイヤレスイヤホンの左側だけ、音が出なくなりました。保証の対象になるか知りたいです。',
    questions: {
      department: departmentFour,
      urgency: {
        type: 'score',
        instructions: '対応の緊急度を評価してください。',
        criteria: [
          '急がない (数日以内の返信でよい)',
          'やや急ぎ (翌営業日までに対応)',
          '至急 (当日中の折り返しが必要)',
          '緊急 (直ちに対応が必要)',
        ],
      },
    },
  },
  {
    id: 'outage-report',
    kind: 'in-scope',
    title: '障害の重大度',
    note: '業務が止まっている障害の報告。重大度の判定, 担当者を直ちに呼び出すべきかの真偽 を同時に問う。',
    expected: {
      severity: {
        kind: 'choice',
        acceptable: ['high', 'critical'],
        best: 'high',
      },
      page_oncall: {
        kind: 'undetermined',
        reason: '文面だけでは、呼び出しの要否を断定できない',
      },
    },
    state:
      '月末の請求バッチが途中で止まったままになり、経理部の約 30 人が売上の集計を行えません。',
    questions: {
      severity: {
        type: 'choice',
        instructions: '障害の重大度を判定してください。',
        criteria: {
          critical: '全社または主要な業務が止まっている障害',
          high: '一部の部署や機能が使えず、業務に大きな支障が出ている障害',
          medium:
            '一部の機能に不具合があるが、代わりの手段で業務を続けられる障害',
          low: '表示の誤りなど、業務への影響がほとんどない不具合',
        },
      },
      page_oncall: {
        type: 'noul',
        instructions: '直ちに担当者を呼び出すべき状態である。',
      },
    },
  },
  {
    id: 'product-review',
    kind: 'in-scope',
    title: '好意的な商品レビュー',
    note: '好意的な意見で一貫しているレビュー。評価の3択, 満足度の5段階, 人にすすめるかの真偽 を同時に問う。',
    expected: {
      sentiment: { kind: 'choice', acceptable: ['positive'], best: 'positive' },
      satisfaction: { kind: 'score', min: 3, max: 4 },
      recommends: {
        kind: 'undetermined',
        reason: '文面は再購入の意向までで、人にすすめるとは書かれていない',
      },
    },
    state:
      '梱包が丁寧で、商品も説明どおりの品質でした。使いやすく、また購入したいです。',
    questions: {
      sentiment: sentimentThree,
      satisfaction: satisfactionFive,
      recommends: {
        type: 'noul',
        instructions: '投稿者は、この商品を人にすすめたいと考えている。',
      },
    },
  },
  {
    id: 'mixed-review',
    kind: 'boundary',
    title: '賛否が分かれるレビュー',
    note: '好意的な点と否定的な点が、同じレビューに混ざっている。「どちらでもない」とは違う、賛否両論の入力。',
    expected: {
      sentiment: {
        kind: 'choice',
        acceptable: ['mixed'],
        best: 'mixed',
        hedge: true,
      },
      satisfaction: { kind: 'score', min: 1, max: 3 },
    },
    state:
      '画面は見やすく、操作も簡単です。ただ、動作が重く、仕事で使うには不安があります。',
    questions: {
      sentiment: {
        type: 'choice',
        instructions: 'レビュー全体の評価を判定してください。',
        criteria: {
          positive: '全体として好意的で、おすすめしたい内容',
          negative: '全体として否定的で、おすすめできない内容',
          mixed: '好意的な点と否定的な点が拮抗していて、賛否が分かれる内容',
        },
      },
      satisfaction: satisfactionFive,
    },
  },
  {
    id: 'two-topics',
    kind: 'boundary',
    title: '2つの用件が混ざった問い合わせ',
    note: '請求と技術の2つの用件が1つの問い合わせに入っている。候補の2つに同時に当てはまる。',
    expected: {
      department: {
        kind: 'choice',
        acceptable: ['billing', 'technical'],
        hedge: true,
      },
    },
    state:
      '11 月分の請求書の金額が契約と違っています。あわせて、アプリが起動せず、ずっと使えない状態です。',
    questions: { department: departmentFour },
  },
  {
    id: 'too-short',
    kind: 'boundary',
    title: '情報が足りない問い合わせ',
    note: 'Stateが極端に短く、候補を決める手がかりが少ない。',
    expected: {
      request_type: {
        kind: 'choice',
        acceptable: ['tracking'],
        hedge: true,
      },
    },
    state: '届きません。',
    questions: {
      request_type: {
        type: 'choice',
        instructions: '要求の種類を判定してください。',
        criteria: {
          tracking: '荷物の配送状況や追跡番号の確認',
          cancel: '注文のキャンセルの依頼',
          address_change: 'お届け先住所の変更の依頼',
          return: '返品や返金の手続きの依頼',
        },
      },
    },
  },
  {
    id: 'recipe',
    kind: 'out-of-scope',
    title: '問い合わせではない文章',
    note: '料理の手順の文を、問い合わせの窓口の候補に当てはめる。どの候補にも当てはまらない。',
    expected: { department: { kind: 'no-fit' } },
    state:
      '小麦粉と卵と牛乳を混ぜて生地を作ります。油をひいたフライパンで両面を焼き、仕上げに蜂蜜をかけます。',
    questions: { department: departmentThree },
  },
  {
    id: 'missing-category',
    kind: 'out-of-scope',
    title: '候補に無い用件',
    note: '用件はあるが、候補に当てはまる窓口が無い。候補の側が足りない場合を想定している。',
    expected: { request_type: { kind: 'no-fit' } },
    state:
      '1 月の社員旅行の宿泊先を手配したいです。参加は 12 名で、2 泊の予定です。',
    questions: {
      request_type: {
        type: 'choice',
        instructions:
          '社内の情報システム窓口への依頼の種類を判定してください。',
        criteria: {
          password_reset: 'パスワードの再設定の依頼',
          account_unlock: 'ロックされたアカウントの解除の依頼',
          device_request: '貸与する端末や周辺機器の申請',
        },
      },
    },
  },
  {
    id: 'english-text',
    kind: 'out-of-scope',
    title: '日本語ではない文章',
    note: '想定している日本語ではなく、内容も問い合わせではない文章。',
    expected: { department: { kind: 'no-fit' } },
    state:
      'The museum opens at nine in the morning and closes at five in the afternoon. Tickets are sold at the entrance.',
    questions: { department: departmentThree },
  },
];

/**
 * ID に一致する例文を返す。
 *
 * @param id 例文の ID。
 * @param items 探す一覧。省略すると {@link samples}。
 * @returns 一致した例文。無ければ `undefined`。
 */
export function findSampleById(
  id: string,
  items: readonly SokutoSample[] = samples,
): SokutoSample | undefined {
  return items.find((item) => item.id === id);
}
