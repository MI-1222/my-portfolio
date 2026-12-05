/**
 * 保証のマトリクス (`assuranceMatrix.ts`) のテスト。
 *
 * 題材の表の期待値は、題材の保証の範囲の文書の「性質ごとの対応」の表から、手で書き写した。
 * 実装の定数を参照せず、独立に持つ。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSURANCE_LAYERS,
  ASSURANCE_ROWS,
  ATTACKS,
  ATTACK_TARGETS,
  attacksForRow,
  cellKey,
  highlightedCells,
  parseCellMark,
  type AttackId,
} from './assuranceMatrix';

/** 題材の表の 9 行。性質、Rocq の定理、Rust のテスト、Wasm の静的検査、線形メモリの走査の順。 */
const SCOPE_TABLE: readonly (readonly [
  string,
  string,
  string,
  string,
  string,
])[] = [
  ['TLV の解析 (全域性、往復変換)', 'あり (条件付き)', 'あり', 'なし', 'なし'],
  ['DEK の状態遷移', 'あり (手書きのモデル)', 'あり', 'なし', 'なし'],
  ['エラーの一様性', 'あり (手書きのモデル)', 'あり', 'なし', 'なし'],
  [
    '正準化 (PRECIS)',
    'あり (手書きのモデル、範囲は限定)',
    'あり',
    'なし',
    'なし',
  ],
  ['改ざんと版の検知', 'なし', 'あり', 'なし', 'なし'],
  ['ハンドルの再利用の防止', 'あり (手書きのモデル)', 'あり', 'なし', 'なし'],
  ['ゼロ消去', 'なし', 'あり', '一部の経路', '決めた操作の列'],
  ['定数時間の照合', 'なし', '比較の結果だけ', '一部の経路', 'なし'],
  ['ダミースロット演算の維持', 'なし', 'あり', '一部の経路', 'なし'],
];

/** 実行していない攻撃。 */
const NONE_EXECUTED: readonly AttackId[] = [];

/** 全ての攻撃の識別子。 */
const ALL_ATTACK_IDS = ATTACKS.map((attack) => attack.id);

/** 層の識別子。 */
const LAYER_IDS = ASSURANCE_LAYERS.map((layer) => layer.id);

describe('ASSURANCE_LAYERS', () => {
  test('層は 4 つで、題材の表の列の順に並ぶ。', () => {
    assert.deepEqual(LAYER_IDS, ['rocq', 'rust', 'wasmStatic', 'memoryScan']);
  });
});

describe('ASSURANCE_ROWS', () => {
  test('題材の表の 9 行が、題材の順序と文言のまま先頭に並ぶ。', () => {
    const scopeRows = ASSURANCE_ROWS.filter((row) => row.origin === 'scope');
    assert.equal(scopeRows.length, SCOPE_TABLE.length);
    assert.deepEqual(
      ASSURANCE_ROWS.slice(0, SCOPE_TABLE.length),
      scopeRows,
      '題材の表の行が、補足の行より前に並んでいない。',
    );
    SCOPE_TABLE.forEach(
      ([label, rocq, rust, wasmStatic, memoryScan], index) => {
        const row = scopeRows[index];
        assert.equal(row?.label, label, `${index + 1} 行目の性質`);
        assert.deepEqual(
          row?.cells,
          { rocq, rust, wasmStatic, memoryScan },
          `${label} のセル`,
        );
      },
    );
  });

  test('題材の表の行には、注記が無い。', () => {
    for (const row of ASSURANCE_ROWS.filter((r) => r.origin === 'scope')) {
      assert.equal(row.note, undefined, row.label);
    }
  });

  test('補足の行は 5 行で、全て注記を持つ。', () => {
    const supplements = ASSURANCE_ROWS.filter(
      (row) => row.origin === 'supplement',
    );
    assert.equal(supplements.length, 5);
    for (const row of supplements) {
      assert.ok(row.note && row.note.length > 0, `${row.label} の注記`);
    }
  });

  test('行の識別子は重複せず、全ての行が 4 層のセルを持つ。', () => {
    const ids = ASSURANCE_ROWS.map((row) => row.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const row of ASSURANCE_ROWS) {
      assert.deepEqual(
        Object.keys(row.cells).sort(),
        [...LAYER_IDS].sort(),
        row.label,
      );
      for (const layer of LAYER_IDS) {
        assert.ok(row.cells[layer].length > 0, `${row.label} の ${layer}`);
      }
    }
  });

  test('補足の行のうち、確かめる層が 1 つも無い行は、全ての層が「なし」である。', () => {
    for (const id of [
      'unlockTiming',
      'rollbackDetection',
      'fileConfidentiality',
      'bruteForce',
    ]) {
      const row = ASSURANCE_ROWS.find((candidate) => candidate.id === id);
      assert.ok(row, `行 ${id} が無い。`);
      for (const layer of LAYER_IDS) {
        assert.equal(row.cells[layer], 'なし', `${id} の ${layer}`);
      }
    }
  });

  test('期限と再認証の行は、Rocq の定理と Rust のテストがあり、Wasm の静的検査と走査は「なし」である。', () => {
    const row = ASSURANCE_ROWS.find((r) => r.id === 'timedHandles');
    assert.ok(row);
    assert.ok(row.cells.rocq.startsWith('あり'));
    assert.ok(row.cells.rust.startsWith('あり'));
    assert.equal(row.cells.wasmStatic, 'なし');
    assert.equal(row.cells.memoryScan, 'なし');
  });
});

describe('ATTACKS', () => {
  test('実行する攻撃は 11 種類で、識別子は重複しない。', () => {
    assert.equal(ATTACKS.length, 11);
    assert.equal(new Set(ALL_ATTACK_IDS).size, 11);
  });
});

describe('ATTACK_TARGETS', () => {
  test('全ての攻撃が、1 つ以上の対象を持つ。', () => {
    for (const id of ALL_ATTACK_IDS) {
      assert.ok(ATTACK_TARGETS[id].length > 0, id);
    }
  });

  test('対象の行は存在し、層は空でなく、重複せず、既知の層である。', () => {
    for (const id of ALL_ATTACK_IDS) {
      for (const target of ATTACK_TARGETS[id]) {
        assert.ok(
          ASSURANCE_ROWS.some((row) => row.id === target.rowId),
          `${id} の行 ${target.rowId}`,
        );
        assert.ok(target.layers.length > 0, `${id} の層`);
        assert.equal(new Set(target.layers).size, target.layers.length, id);
        for (const layer of target.layers) {
          assert.ok(LAYER_IDS.includes(layer), `${id} の層 ${layer}`);
        }
      }
    }
  });

  test('確かめる層がある行は、「なし」のセルを強調しない。', () => {
    for (const id of ALL_ATTACK_IDS) {
      for (const target of ATTACK_TARGETS[id]) {
        const row = ASSURANCE_ROWS.find((r) => r.id === target.rowId);
        assert.ok(row);
        const covered = LAYER_IDS.some((layer) => row.cells[layer] !== 'なし');
        if (covered) {
          for (const layer of target.layers) {
            assert.notEqual(
              row.cells[layer],
              'なし',
              `${id} が、${row.label} の ${layer} (なし) を強調している。`,
            );
          }
        }
      }
    }
  });

  test('確かめる層が無い行は、4 層すべてを強調する。', () => {
    for (const id of ALL_ATTACK_IDS) {
      for (const target of ATTACK_TARGETS[id]) {
        const row = ASSURANCE_ROWS.find((r) => r.id === target.rowId);
        assert.ok(row);
        const covered = LAYER_IDS.some((layer) => row.cells[layer] !== 'なし');
        if (!covered) {
          assert.deepEqual(
            [...target.layers].sort(),
            [...LAYER_IDS].sort(),
            `${id} の ${row.label}`,
          );
        }
      }
    }
  });

  test('補足の行は、いずれかの攻撃に対応する (攻撃の受け皿のため)。', () => {
    const targeted = new Set(
      ALL_ATTACK_IDS.flatMap((id) =>
        ATTACK_TARGETS[id].map((target) => target.rowId),
      ),
    );
    for (const row of ASSURANCE_ROWS.filter((r) => r.origin === 'supplement')) {
      assert.ok(targeted.has(row.id), `${row.label} に対応する攻撃が無い。`);
    }
  });
});

describe('highlightedCells', () => {
  test('攻撃を実行していなければ、強調するセルは無い。', () => {
    assert.equal(highlightedCells(NONE_EXECUTED).size, 0);
  });

  test('1 バイトの改ざんは、改ざんと版の検知の Rust のテストのセルだけを強調する。', () => {
    const cells = highlightedCells(['tamper']);
    assert.deepEqual([...cells.keys()], [cellKey('tamperDetection', 'rust')]);
    assert.deepEqual(cells.get(cellKey('tamperDetection', 'rust')), ['tamper']);
  });

  test('線形メモリの走査の再生は、ゼロ消去の走査のセルだけを強調する。', () => {
    const cells = highlightedCells(['memoryScan']);
    assert.deepEqual([...cells.keys()], [cellKey('zeroize', 'memoryScan')]);
  });

  test('認証の失敗の計測は、エラーの一様性の 2 層と、解錠の所要時間の 4 層を強調する。', () => {
    const keys = [...highlightedCells(['uniformity']).keys()].sort();
    assert.deepEqual(
      keys,
      [
        cellKey('errorUniformity', 'rocq'),
        cellKey('errorUniformity', 'rust'),
        ...LAYER_IDS.map((layer) => cellKey('unlockTiming', layer)),
      ].sort(),
    );
  });

  test('辞書攻撃は、総当たりへの耐性の行の 4 層を強調する。', () => {
    const keys = [...highlightedCells(['dictionary']).keys()].sort();
    assert.deepEqual(
      keys,
      LAYER_IDS.map((layer) => cellKey('bruteForce', layer)).sort(),
    );
  });

  test('実行していない攻撃のセルは強調しない。', () => {
    const cells = highlightedCells(['dictionary']);
    assert.equal(cells.has(cellKey('tamperDetection', 'rust')), false);
    assert.equal(cells.has(cellKey('zeroize', 'memoryScan')), false);
  });

  test('同じセルを指す攻撃は、攻撃の表示順に並び、実行の順や重複に左右されない。', () => {
    const cell = cellKey('timedHandles', 'rocq');
    const expected = ['privileged', 'failureLimit', 'idleLimit'];
    for (const executed of [
      ['idleLimit', 'privileged', 'failureLimit'],
      ['failureLimit', 'idleLimit', 'privileged', 'privileged'],
      ['privileged', 'failureLimit', 'idleLimit'],
    ] as const) {
      assert.deepEqual(highlightedCells(executed).get(cell), expected);
    }
  });

  test('1 つだけ実行すれば、同じセルを指す他の攻撃は一覧に出ない。', () => {
    assert.deepEqual(
      highlightedCells(['failureLimit']).get(cellKey('timedHandles', 'rust')),
      ['failureLimit'],
    );
  });

  test('Set からも求められる。', () => {
    const cells = highlightedCells(new Set<AttackId>(['search', 'metadata']));
    assert.deepEqual(cells.get(cellKey('fileConfidentiality', 'rocq')), [
      'search',
      'metadata',
    ]);
  });

  test('全ての攻撃を実行すると、補足の行の全てのセルと、題材の表の行の一部のセルが強調される。', () => {
    const cells = highlightedCells(ALL_ATTACK_IDS);
    for (const row of ASSURANCE_ROWS.filter((r) => r.origin === 'supplement')) {
      const covered = LAYER_IDS.filter((layer) =>
        cells.has(cellKey(row.id, layer)),
      );
      assert.ok(covered.length > 0, `${row.label} が強調されない。`);
    }
    // 題材の表の 9 行のうち、攻撃が対応しない行は強調しない。
    for (const id of ['tlv', 'precis', 'constantTime', 'dummySlot']) {
      for (const layer of LAYER_IDS) {
        assert.equal(cells.has(cellKey(id, layer)), false, `${id}:${layer}`);
      }
    }
  });
});

describe('attacksForRow', () => {
  test('行に関わる実行した攻撃を、表示順で返す。', () => {
    assert.deepEqual(
      attacksForRow(
        ['metadata', 'search', 'dictionary'],
        'fileConfidentiality',
      ),
      ['search', 'metadata'],
    );
  });

  test('行に関わる攻撃を実行していなければ、空である。', () => {
    assert.deepEqual(attacksForRow(['dictionary'], 'tamperDetection'), []);
    assert.deepEqual(attacksForRow(NONE_EXECUTED, 'zeroize'), []);
  });

  test('存在しない行には、空を返す。', () => {
    assert.deepEqual(attacksForRow(ALL_ATTACK_IDS, 'noSuchRow'), []);
  });

  test('認証の失敗の計測は、2 つの行に現れる。', () => {
    assert.deepEqual(attacksForRow(['uniformity'], 'errorUniformity'), [
      'uniformity',
    ]);
    assert.deepEqual(attacksForRow(['uniformity'], 'unlockTiming'), [
      'uniformity',
    ]);
  });
});

describe('parseCellMark', () => {
  const cases: readonly (readonly [string, string, string | undefined])[] = [
    ['あり', 'yes', undefined],
    ['なし', 'no', undefined],
    ['あり (条件付き)', 'yes', '条件付き'],
    ['あり (手書きのモデル)', 'yes', '手書きのモデル'],
    ['あり (手書きのモデル、範囲は限定)', 'yes', '手書きのモデル、範囲は限定'],
    [
      'あり (手書きのモデル。時計と通知は対象外)',
      'yes',
      '手書きのモデル。時計と通知は対象外',
    ],
    ['一部の経路', 'partial', '一部の経路'],
    ['比較の結果だけ', 'partial', '比較の結果だけ'],
    ['決めた操作の列', 'partial', '決めた操作の列'],
    ['ありません', 'partial', 'ありません'],
    ['なしではない', 'partial', 'なしではない'],
    ['', 'partial', ''],
  ];
  for (const [text, kind, detail] of cases) {
    test(`「${text}」は ${kind} で、補足は ${detail ?? 'なし'}。`, () => {
      assert.deepEqual(parseCellMark(text), { kind, detail });
    });
  }

  test('全ての行のセルが、yes、no、partial のいずれかに分かれ、「なし」だけが no になる。', () => {
    for (const row of ASSURANCE_ROWS) {
      for (const layer of LAYER_IDS) {
        const text = row.cells[layer];
        assert.equal(
          parseCellMark(text).kind === 'no',
          text === 'なし',
          `${row.label} の ${layer}: ${text}`,
        );
      }
    }
  });
});

describe('攻撃ごとの強調するセル', () => {
  const ALL = ['rocq', 'rust', 'wasmStatic', 'memoryScan'] as const;
  /** 攻撃ごとに、強調するセルの (行, 層) の期待値。題材の文書の記述から、手で決めた。 */
  const expectations: readonly (readonly [
    AttackId,
    readonly (readonly [string, readonly string[]])[],
  ])[] = [
    ['search', [['fileConfidentiality', ALL]]],
    ['metadata', [['fileConfidentiality', ALL]]],
    ['tamper', [['tamperDetection', ['rust']]]],
    ['rollback', [['rollbackDetection', ALL]]],
    ['dictionary', [['bruteForce', ALL]]],
    [
      'uniformity',
      [
        ['errorUniformity', ['rocq', 'rust']],
        ['unlockTiming', ALL],
      ],
    ],
    [
      'handles',
      [
        ['dekStateMachine', ['rocq', 'rust']],
        ['handleReuse', ['rocq', 'rust']],
      ],
    ],
    ['privileged', [['timedHandles', ['rocq', 'rust']]]],
    ['failureLimit', [['timedHandles', ['rocq', 'rust']]]],
    ['idleLimit', [['timedHandles', ['rocq', 'rust']]]],
    ['memoryScan', [['zeroize', ['memoryScan']]]],
  ];

  test('期待値の表が、全ての攻撃を 1 回ずつ含む。', () => {
    assert.deepEqual(
      expectations.map(([id]) => id).sort(),
      [...ALL_ATTACK_IDS].sort(),
    );
  });

  for (const [id, cells] of expectations) {
    test(`${id} を実行すると、期待したセルだけが強調される。`, () => {
      const expected = cells
        .flatMap(([rowId, layers]) =>
          layers.map((layer) => `${rowId}:${layer}`),
        )
        .sort();
      assert.deepEqual([...highlightedCells([id]).keys()].sort(), expected);
    });
  }
});
