/**
 * 経歴の描画の補助 (`historyHelper.ts`) のテスト。
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDiagramTitle,
  getLineDrawRange,
  formatTimelineSummary,
  getIdenticonColors,
  getIdenticonData,
  IDENTICON_GRID_SIZE,
  IDENTICON_HUES,
  IDENTICON_PADDING,
  listLegendBranches,
  resolveCommentAuthor,
  tokenizeInline,
} from './historyHelper';

/** テスト用のサイトの持ち主のハンドル名。 */
const OWNER = 'MI-1222';

describe('resolveCommentAuthor', () => {
  const cases: {
    name: string;
    comment: { author?: string; badge?: string };
    author: string;
    badge: string | undefined;
  }[] = [
    {
      name: '書き手を省略すると、持ち主として Author を付ける',
      comment: {},
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '書き手が空の文字列なら、持ち主として Author を付ける',
      comment: { author: '' },
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '書き手が持ち主のハンドル名なら、Author を付ける',
      comment: { author: OWNER },
      author: OWNER,
      badge: 'Author',
    },
    {
      name: '持ち主以外の書き手には、バッジを付けない',
      comment: { author: '先代部長' },
      author: '先代部長',
      badge: undefined,
    },
    {
      name: '大文字と小文字が違う名前は、持ち主とみなさない',
      comment: { author: 'mi-1222' },
      author: 'mi-1222',
      badge: undefined,
    },
    {
      name: '持ち主以外でも、書かれたバッジは使う',
      comment: { author: '先代部長', badge: 'Collaborator' },
      author: '先代部長',
      badge: 'Collaborator',
    },
    {
      name: '持ち主でも、書かれたバッジを優先する',
      comment: { badge: 'Owner' },
      author: OWNER,
      badge: 'Owner',
    },
    {
      name: 'バッジが空の文字列なら、書かれていないものとして扱う',
      comment: { author: '先代部長', badge: '' },
      author: '先代部長',
      badge: undefined,
    },
  ];

  for (const { name, comment, author, badge } of cases) {
    it(`${name}。`, () => {
      assert.deepEqual(resolveCommentAuthor(comment, OWNER), { author, badge });
    });
  }

  it('持ち主の判定は、引数のハンドル名に従う。', () => {
    assert.deepEqual(resolveCommentAuthor({ author: 'other' }, 'other'), {
      author: 'other',
      badge: 'Author',
    });
    assert.deepEqual(resolveCommentAuthor({ author: OWNER }, 'other'), {
      author: OWNER,
      badge: undefined,
    });
  });
});

/** `hsl(H, S%, L%)` の文字列を、色相・彩度・明度 (0〜1) に分ける。形式が違えば失敗する。 */
function parseHsl(color: string): {
  hue: number;
  saturation: number;
  lightness: number;
} {
  const match = /^hsl\((\d+), (\d+)%, (\d+)%\)$/.exec(color);
  assert.ok(match, `hsl() の形式ではない: ${color}`);
  return {
    hue: Number(match[1]),
    saturation: Number(match[2]) / 100,
    lightness: Number(match[3]) / 100,
  };
}

/** HSL の色の相対輝度 (WCAG 2.x の定義)。 */
function relativeLuminance(color: string): number {
  const { hue, saturation, lightness } = parseHsl(color);
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12;
    const value =
      lightness - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

describe('getIdenticonData', () => {
  it('模様は、名前のハッシュの下位 15 ビットで決まる。', () => {
    const cases: { name: string; cells: [number, number][] }[] = [
      {
        name: 'MI-1222',
        cells: [
          [0, 1],
          [4, 1],
          [0, 4],
          [4, 4],
          [1, 0],
          [3, 0],
          [1, 2],
          [3, 2],
          [1, 3],
          [3, 3],
          [2, 4],
        ],
      },
      {
        name: '先代部長',
        cells: [
          [0, 1],
          [4, 1],
          [0, 3],
          [4, 3],
          [1, 0],
          [3, 0],
          [1, 1],
          [3, 1],
          [1, 3],
          [3, 3],
          [2, 0],
          [2, 1],
        ],
      },
    ];
    for (const { name, cells } of cases) {
      assert.deepEqual(getIdenticonData(name).cells, cells, name);
    }
  });

  it('前景と背景は、パレットの同じ色相で、決まった彩度と明度を持つ。', () => {
    for (const name of ['MI-1222', '先代部長', '', 'a', 'Contributor-42']) {
      const { fgColor, bgColor } = getIdenticonData(name);
      const foreground = parseHsl(fgColor);
      const background = parseHsl(bgColor);
      assert.ok(IDENTICON_HUES.includes(foreground.hue), `${name}: ${fgColor}`);
      assert.equal(background.hue, foreground.hue, name);
      assert.deepEqual(
        [foreground.saturation, foreground.lightness],
        [0.65, 0.36],
        name,
      );
      assert.deepEqual(
        [background.saturation, background.lightness],
        [0.7, 0.92],
        name,
      );
    }
  });

  it('今のデータの書き手 2 人は、違う色相になる。', () => {
    assert.notEqual(
      getIdenticonData('MI-1222').fgColor,
      getIdenticonData('先代部長').fgColor,
    );
  });

  it('色相の候補は 6 つで、隣り合う色相が 40 度以上離れ、薄い背景で見えにくい黄色 (45〜75 度) を含まない。', () => {
    assert.equal(IDENTICON_HUES.length, 6);
    const sorted = [...IDENTICON_HUES].sort((left, right) => left - right);
    sorted.forEach((hue, index) => {
      assert.ok(hue >= 0 && hue < 360, `${hue}`);
      assert.ok(hue < 45 || hue > 75, `${hue}`);
      const next = sorted[(index + 1) % sorted.length] ?? hue;
      const gap = (next - hue + 360) % 360;
      assert.ok(gap >= 40, `${hue} 度と ${next} 度の差: ${gap}`);
    });
  });

  it('短い名前でも色相が偏らない (英小文字 1 文字の 26 個で、すべての色相が現れる)。', () => {
    const hues = new Set(
      [...'abcdefghijklmnopqrstuvwxyz'].map(
        (letter) => parseHsl(getIdenticonData(letter).fgColor).hue,
      ),
    );
    assert.deepEqual(
      [...hues].sort((left, right) => left - right),
      [...IDENTICON_HUES].sort((left, right) => left - right),
    );
  });

  it('すべての色相で、前景と背景のコントラスト比が 3:1 以上になる。', () => {
    for (const hue of IDENTICON_HUES) {
      const { fgColor, bgColor } = getIdenticonColors(hue);
      const foreground = relativeLuminance(fgColor);
      const background = relativeLuminance(bgColor);
      const ratio = (background + 0.05) / (foreground + 0.05);
      assert.ok(ratio >= 3, `${hue} 度: ${ratio.toFixed(2)}`);
    }
  });

  it('余白を含めた正方形に内接する円の中に、マス目の四隅が 1 以上の余裕を持って収まる。', () => {
    const half = IDENTICON_GRID_SIZE / 2;
    const radius = half + IDENTICON_PADDING;
    const cornerDistance = Math.hypot(half, half);
    assert.ok(
      radius - cornerDistance >= 1,
      `半径 ${radius}、四隅までの距離 ${cornerDistance.toFixed(2)}`,
    );
  });
});

describe('formatTimelineSummary', () => {
  const commit = { isPrMerge: false };
  const prMerge = { isPrMerge: true };
  const cases: {
    name: string;
    commits: { isPrMerge?: boolean }[];
    expected: string;
  }[] = [
    {
      name: 'コミットが無ければ、どちらも 0 件の複数形になる',
      commits: [],
      expected: '0 COMMITS // 0 PRS',
    },
    {
      name: 'PR ではないコミットが 1 件なら、コミットは単数形になる',
      commits: [commit],
      expected: '1 COMMIT // 0 PRS',
    },
    {
      name: 'PR のマージが 1 件だけなら、コミットとして数え、どちらも単数形になる',
      commits: [prMerge],
      expected: '1 COMMIT // 1 PR',
    },
    {
      name: 'isPrMerge を省いたコミットは、PR として数えない',
      commits: [{}, {}],
      expected: '2 COMMITS // 0 PRS',
    },
    {
      name: 'マージを含めた全件をコミットとして数え、isPrMerge が true の件数を PR として数える',
      commits: [commit, prMerge, {}, prMerge, commit],
      expected: '5 COMMITS // 2 PRS',
    },
  ];

  for (const { name, commits, expected } of cases) {
    it(`${name}。`, () => {
      assert.equal(formatTimelineSummary(commits), expected);
    });
  }
});

describe('listLegendBranches', () => {
  it('コミットに現れるブランチを、初出の順に重複なく返す。', () => {
    assert.deepEqual(
      listLegendBranches([
        { branch: 'main', branchAccent: 'green' },
        { branch: 'feat/high-school', branchAccent: 'cyan' },
        { branch: 'feat/high-school', branchAccent: 'cyan' },
        { branch: 'main', branchAccent: 'green' },
        { branch: 'feat/math', branchAccent: 'cyan' },
      ]),
      [
        { name: 'main', accent: 'green' },
        { name: 'feat/high-school', accent: 'cyan' },
        { name: 'feat/math', accent: 'cyan' },
      ],
    );
  });

  it('コミットが無いときは、空の配列を返す。', () => {
    assert.deepEqual(listLegendBranches([]), []);
  });
});

describe('tokenizeInline', () => {
  it('URL とインラインコードを、前後の平文と分けて順に返す。', () => {
    assert.deepEqual(
      tokenizeInline('参考: https://example.com/a と `code` の例。'),
      [
        { type: 'text', content: '参考: ' },
        {
          type: 'link',
          content: 'https://example.com/a',
          href: 'https://example.com/a',
        },
        { type: 'text', content: ' と ' },
        { type: 'code', content: 'code' },
        { type: 'text', content: ' の例。' },
      ],
    );
  });

  it('先頭と末尾のトークンや、隣り合うトークンの間に、空の平文を作らない。', () => {
    assert.deepEqual(tokenizeInline('`a``b`'), [
      { type: 'code', content: 'a' },
      { type: 'code', content: 'b' },
    ]);
  });

  it('URL は、閉じ括弧と空白の手前で終わる。', () => {
    assert.deepEqual(tokenizeInline('(http://example.com )'), [
      { type: 'text', content: '(' },
      {
        type: 'link',
        content: 'http://example.com',
        href: 'http://example.com',
      },
      { type: 'text', content: ' )' },
    ]);
  });

  it('改行は平文に残り、空の文字列は空の配列になる。', () => {
    assert.deepEqual(tokenizeInline('1 行目\n2 行目'), [
      { type: 'text', content: '1 行目\n2 行目' },
    ]);
    assert.deepEqual(tokenizeInline(''), []);
  });
});

describe('図の定義からの題の取り出し', () => {
  it('title の行を取り出し、残りの定義を返す。', () => {
    assert.deepEqual(
      extractDiagramTitle('radar-beta\n  title 得点率（%）\n  max 100'),
      { title: '得点率（%）', source: 'radar-beta\n  max 100' },
    );
  });

  it('題が改行の無い最終行にあっても取り出す。', () => {
    assert.deepEqual(extractDiagramTitle('radar-beta\n  title 得点率'), {
      title: '得点率',
      source: 'radar-beta\n',
    });
  });

  it('title の行が無い定義は、そのまま返す。', () => {
    const source = 'radar-beta\n  axis a["得点の title 一覧"]';
    assert.deepEqual(extractDiagramTitle(source), {
      title: undefined,
      source,
    });
  });

  it('レーダーチャート以外の定義は、title で始まる行も残す。', () => {
    const source = 'flowchart LR\n  title --> B';
    assert.deepEqual(extractDiagramTitle(source), {
      title: undefined,
      source,
    });
  });
});

describe('グラフの線を伸ばすスクロールの範囲', () => {
  /** 画面の高さ 1000 の場合の範囲を返す。 */
  const range = (rowTop: number, maxScroll: number) =>
    getLineDrawRange(rowTop, 1000, maxScroll);

  it('行の上端が画面の 85% に来る位置から、55% に来る位置までで伸ばす。', () => {
    assert.deepEqual(range(2000, 5000), { start: 1150, end: 1450 });
  });

  it('55% まで上がらない行は、ページの下端で伸ばし切る。', () => {
    assert.deepEqual(range(4600, 3900), { start: 3600, end: 3900 });
  });

  it('85% にも届かない行は、下端の手前から伸ばし始める。', () => {
    assert.deepEqual(range(4900, 3900), { start: 3600, end: 3900 });
  });

  it('終了の位置がちょうど先頭になる行も、終了を負の値にする。', () => {
    assert.deepEqual(range(550, 3900), { start: -301, end: -1 });
  });

  it('スクロールできない高さのページでは、先頭より手前で伸ばし切っている。', () => {
    // `ScrollTrigger` は終了の `0` を指定なしとみなすため、負の値にする。
    for (const rowTop of [500, 550, 800]) {
      const { start, end } = range(rowTop, 0);
      assert.ok(start < end, `${rowTop}: ${start} < ${end}`);
      assert.ok(end < 0, `${rowTop}: end: ${end}`);
    }
  });
});
