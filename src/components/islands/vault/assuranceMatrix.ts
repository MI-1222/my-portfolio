/**
 * 保証のマトリクス (性質 × 層) の定義と、実行した攻撃に対応するセルの求め方。
 *
 * 行のうち、`origin` が `scope` のものは、題材の保証の範囲の文書の「性質ごとの対応」の表を、文言を変えずに写したものである。
 * `supplement` のものは、その表に項目が無い性質で、実行する攻撃の受け皿として足した補足の行である。
 * 補足の行のセルは、同じ文書の本文の記述から決めた。本文に確かめる記述が無い性質は、「確かめると書いていない性質は保証しない」という文書の規則により、全層を「なし」にした。
 *
 * 強調するセルは、攻撃が関わる性質と、題材がそれを確かめる層を示す。確かめる層が無い性質は、全層を示す。攻撃を止めた層とは限らない。
 * 止めた層は、各カードの判定のバッジが、実際の結果に合わせて示す。
 */

/** マトリクスの層。 */
export type AssuranceLayer = 'rocq' | 'rust' | 'wasmStatic' | 'memoryScan';

/** 層の表示順と名前。 */
export const ASSURANCE_LAYERS: readonly {
  readonly id: AssuranceLayer;
  readonly label: string;
}[] = [
  { id: 'rocq', label: 'Rocq の定理' },
  { id: 'rust', label: 'Rust のテスト' },
  { id: 'wasmStatic', label: 'Wasm の静的検査' },
  { id: 'memoryScan', label: '線形メモリの走査' },
];

/** 強調の対象になる、実行した攻撃。L4 は実行しないため含めない。 */
export type AttackId =
  | 'search'
  | 'metadata'
  | 'tamper'
  | 'rollback'
  | 'dictionary'
  | 'uniformity'
  | 'handles'
  | 'privileged'
  | 'failureLimit'
  | 'idleLimit'
  | 'memoryScan';

/** 攻撃の表示順 (パネルの並び) と名前。 */
export const ATTACKS: readonly {
  readonly id: AttackId;
  readonly label: string;
}[] = [
  { id: 'search', label: '平文の探索' },
  { id: 'metadata', label: 'メタデータの読み取り' },
  { id: 'tamper', label: '1 バイトの改ざん' },
  { id: 'rollback', label: '巻き戻し' },
  { id: 'dictionary', label: '辞書攻撃' },
  { id: 'uniformity', label: '認証の失敗の一様性と所要時間' },
  { id: 'handles', label: '施錠中と破棄したセッションの呼び出し' },
  { id: 'privileged', label: '再認証の無い特権操作' },
  { id: 'failureLimit', label: '連続失敗の上限' },
  { id: 'idleLimit', label: '無操作の期限' },
  { id: 'memoryScan', label: '線形メモリの走査 (記録の再生)' },
];

/** 行の出どころ。 */
export type RowOrigin = 'scope' | 'supplement';

/** マトリクスの 1 行。 */
export interface AssuranceRow {
  readonly id: string;
  /** 性質の名前。 */
  readonly label: string;
  readonly origin: RowOrigin;
  /** 層ごとのセルの文言。 */
  readonly cells: Readonly<Record<AssuranceLayer, string>>;
  /** 補足の行の注記。題材の表の行には付けない。 */
  readonly note?: string;
}

/** 題材の表に確かめる記述が無い層のセル。題材の表と同じ文言にそろえる。 */
const NONE = 'なし';

/** マトリクスの行。題材の表の 9 行、補足の 5 行の順。 */
export const ASSURANCE_ROWS: readonly AssuranceRow[] = [
  {
    id: 'tlv',
    label: 'TLV の解析 (全域性、往復変換)',
    origin: 'scope',
    cells: {
      rocq: 'あり (条件付き)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'dekStateMachine',
    label: 'DEK の状態遷移',
    origin: 'scope',
    cells: {
      rocq: 'あり (手書きのモデル)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'errorUniformity',
    label: 'エラーの一様性',
    origin: 'scope',
    cells: {
      rocq: 'あり (手書きのモデル)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'precis',
    label: '正準化 (PRECIS)',
    origin: 'scope',
    cells: {
      rocq: 'あり (手書きのモデル、範囲は限定)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'tamperDetection',
    label: '改ざんと版の検知',
    origin: 'scope',
    cells: {
      rocq: NONE,
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'handleReuse',
    label: 'ハンドルの再利用の防止',
    origin: 'scope',
    cells: {
      rocq: 'あり (手書きのモデル)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
  },
  {
    id: 'zeroize',
    label: 'ゼロ消去',
    origin: 'scope',
    cells: {
      rocq: NONE,
      rust: 'あり',
      wasmStatic: '一部の経路',
      memoryScan: '決めた操作の列',
    },
  },
  {
    id: 'constantTime',
    label: '定数時間の照合',
    origin: 'scope',
    cells: {
      rocq: NONE,
      rust: '比較の結果だけ',
      wasmStatic: '一部の経路',
      memoryScan: NONE,
    },
  },
  {
    id: 'dummySlot',
    label: 'ダミースロット演算の維持',
    origin: 'scope',
    cells: {
      rocq: NONE,
      rust: 'あり',
      wasmStatic: '一部の経路',
      memoryScan: NONE,
    },
  },
  {
    id: 'timedHandles',
    label: '期限、再認証の要否、連続失敗での施錠',
    origin: 'supplement',
    cells: {
      rocq: 'あり (手書きのモデル。時計と通知は対象外)',
      rust: 'あり',
      wasmStatic: NONE,
      memoryScan: NONE,
    },
    note: '保証の範囲の文書 (docs/assurance-scope.md) の表には載っていませんが、本文の「時刻つきのハンドル表」の節で扱われています。期限の判定, 再認証の要否の確認, 連続失敗での施錠 はWasmが行います。ただしWasm単体では 実時間, ページの出来事 を観測できないため、経過時間の測定, Wasmへの定期的な通知, ページの出来事を受けた施錠の指示 はSDKのJSが担います (pagehideでは常に施錠し、タブが隠れた場合はlockOnHiddenを指定したときだけ施錠します。このPlaygroundは指定していません)。JSの部分はRocqの証明の対象外で、Node.jsのテストと実ブラウザのテストで確かめています。どちらも時計とページの出来事を模擬したもので、実際のタイマーの抑制やスリープは確かめていません。',
  },
  {
    id: 'unlockTiming',
    label: '解錠の所要時間',
    origin: 'supplement',
    cells: { rocq: NONE, rust: NONE, wasmStatic: NONE, memoryScan: NONE },
    note: '実行時間は CPU やブラウザの JIT、鍵導出の設定に依存するため保証できません (形式が誤った入力は鍵導出前に失敗します)。「定数時間の照合」の行は照合処理のみを対象としています。',
  },
  {
    id: 'rollbackDetection',
    label: '巻き戻しの検知 (読み込みより前)',
    origin: 'supplement',
    cells: { rocq: NONE, rust: NONE, wasmStatic: NONE, memoryScan: NONE },
    note: '古い世代のファイルもそれ自体は正当なデータであり、ファイル単体では見分けられないため v1 の保証の対象外です。アプリ側で最後に見た世代を記憶し、それより小さい世代を拒否する運用が望ましいです (SDK の読み込み処理では確認しません)。',
  },
  {
    id: 'fileConfidentiality',
    label: 'ファイルの機密性',
    origin: 'supplement',
    cells: { rocq: NONE, rust: NONE, wasmStatic: NONE, memoryScan: NONE },
    note: '解錠前に暗号方式や鍵導出の条件を読む必要があるため、ヘッダーや KEK スロットは平文で置かれます (レコード数も暗号化されず、メタデータの隠蔽は保証の対象外です)。エントリの中身を平文で書かない点はファイル形式上の規則であり、この表の 4 層では独立して確かめていません。',
  },
  {
    id: 'bruteForce',
    label: 'パスワードの総当たりへの耐性',
    origin: 'supplement',
    cells: { rocq: NONE, rust: NONE, wasmStatic: NONE, memoryScan: NONE },
    note: 'この行はfidelogic-vaultの文書にある性質ではなく、このサイトの解釈です。保証しないことは、文書の規則 (確かめると書いていない性質は保証しない) に基づきます。ファイルを持ち出されたオフライン攻撃では、試行回数を制限できません。Argon2idで1回の計算を重くしますが、耐性はパスワードの強度に依存します。連続失敗の上限が設けられているのは、解錠中の再認証だけです。',
  },
];

/** 攻撃が関わるセル。 */
export interface AttackTarget {
  readonly rowId: string;
  readonly layers: readonly AssuranceLayer[];
}

/** すべての層。確かめる層が無い行は、全部のセルを対象にして、どの層も覆っていないことを示す。 */
const ALL_LAYERS: readonly AssuranceLayer[] = ASSURANCE_LAYERS.map(
  (layer) => layer.id,
);

/** 攻撃ごとの、関わるセル。 */
export const ATTACK_TARGETS: Readonly<
  Record<AttackId, readonly AttackTarget[]>
> = {
  search: [{ rowId: 'fileConfidentiality', layers: ALL_LAYERS }],
  metadata: [{ rowId: 'fileConfidentiality', layers: ALL_LAYERS }],
  tamper: [{ rowId: 'tamperDetection', layers: ['rust'] }],
  rollback: [{ rowId: 'rollbackDetection', layers: ALL_LAYERS }],
  dictionary: [{ rowId: 'bruteForce', layers: ALL_LAYERS }],
  uniformity: [
    { rowId: 'errorUniformity', layers: ['rocq', 'rust'] },
    { rowId: 'unlockTiming', layers: ALL_LAYERS },
  ],
  handles: [
    { rowId: 'dekStateMachine', layers: ['rocq', 'rust'] },
    { rowId: 'handleReuse', layers: ['rocq', 'rust'] },
  ],
  privileged: [{ rowId: 'timedHandles', layers: ['rocq', 'rust'] }],
  failureLimit: [{ rowId: 'timedHandles', layers: ['rocq', 'rust'] }],
  idleLimit: [{ rowId: 'timedHandles', layers: ['rocq', 'rust'] }],
  memoryScan: [{ rowId: 'zeroize', layers: ['memoryScan'] }],
};

/**
 * セルを指す文字列の鍵を作る。
 *
 * @param rowId 行の `id`。
 * @param layer 層。
 * @returns `highlightedCells` の戻り値の鍵。
 */
export function cellKey(rowId: string, layer: AssuranceLayer): string {
  return `${rowId}:${layer}`;
}

/**
 * 実行した攻撃に対応するセルを求める。
 *
 * @param executed 実行した攻撃。順序と重複は問わない。
 * @returns セルの鍵 (`cellKey`) から、そのセルを指す攻撃の一覧への対応。一覧は `ATTACKS` の順で、重複しない。強調するセルだけを含む。
 */
export function highlightedCells(
  executed: Iterable<AttackId>,
): ReadonlyMap<string, readonly AttackId[]> {
  const executedSet = new Set(executed);
  const cells = new Map<string, AttackId[]>();
  // 攻撃の表示順に走査して、セルごとの一覧が表示順になるようにする。
  for (const attack of ATTACKS) {
    if (!executedSet.has(attack.id)) {
      continue;
    }
    for (const target of ATTACK_TARGETS[attack.id]) {
      for (const layer of target.layers) {
        const key = cellKey(target.rowId, layer);
        const attacks = cells.get(key);
        if (attacks) {
          attacks.push(attack.id);
        } else {
          cells.set(key, [attack.id]);
        }
      }
    }
  }
  return cells;
}

/**
 * 行に関わる、実行した攻撃の一覧を求める。
 *
 * @param executed 実行した攻撃。順序と重複は問わない。
 * @param rowId 行の `id`。
 * @returns その行のセルを指す攻撃。`ATTACKS` の順で、重複しない。
 */
export function attacksForRow(
  executed: Iterable<AttackId>,
  rowId: string,
): readonly AttackId[] {
  const executedSet = new Set(executed);
  return ATTACKS.filter(
    (attack) =>
      executedSet.has(attack.id) &&
      ATTACK_TARGETS[attack.id].some((target) => target.rowId === rowId),
  ).map((attack) => attack.id);
}

/** セルの記号の種類。 */
export type CellMarkKind = 'yes' | 'no' | 'partial';

/** セルの文言から求めた、記号と補足。 */
export interface CellMark {
  readonly kind: CellMarkKind;
  /** 記号に添える補足。無い場合は `undefined`。 */
  readonly detail: string | undefined;
}

/**
 * セルの文言を、記号の種類と補足に分ける。
 *
 * 「あり」は `yes`、「なし」は `no` とする。「あり (条件)」は `yes` で、括弧の中を補足にする。
 * それ以外 (「一部の経路」など、あるともないとも言い切れない文言) は `partial` とし、文言を補足にする。
 *
 * @param text セルの文言。
 * @returns 記号の種類と補足。
 */
export function parseCellMark(text: string): CellMark {
  if (text === 'あり') {
    return { kind: 'yes', detail: undefined };
  }
  if (text === 'なし') {
    return { kind: 'no', detail: undefined };
  }
  const qualified = /^あり \((.+)\)$/.exec(text);
  if (qualified) {
    return { kind: 'yes', detail: qualified[1] };
  }
  return { kind: 'partial', detail: text };
}
