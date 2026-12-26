/**
 * テーマの色のトークン (`global.css`) の WCAG 2 のコントラスト比のテスト。
 *
 * 両テーマのブロック (`:root, [data-theme='dark']` と `[data-theme='light']`) から
 * `--color-*` の宣言値を読み、使い方の約束ごとの組み合わせが基準に届くかを検査する。
 * 基準は、文字が 4.5:1、UI 部品 (入力欄の枠、フォーカスの表示) が 3:1 である。
 *
 * 宣言値どうしの比だけを扱う。半透明の背景の重なり、`opacity`、`backdrop-filter` を通した
 * 実際の描画の比は検査しない。それらはブラウザで測る。
 * 各テストは基準に届かない組をすべて集めて一覧で比較し、失敗時にどの組が崩れたかを示す。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

/** 0〜1 の sRGB の色。 */
interface Rgb {
  red: number;
  green: number;
  blue: number;
}

/** 1 つのテーマの色のトークンの宣言値。`--color-` を除いた名前から値への対応。 */
type ThemeTokens = Map<string, string>;

/** テーマのブロックの開始のセレクタ。`global.css` の書き方に合わせる。 */
const THEME_SELECTORS = {
  dark: ":root,\n[data-theme='dark'] {",
  light: "[data-theme='light'] {",
} as const;

type ThemeName = keyof typeof THEME_SELECTORS;

const THEMES: readonly ThemeName[] = ['dark', 'light'];

/** 文字の基準 (WCAG 1.4.3 の AA)。 */
const TEXT_MINIMUM = 4.5;

/** UI 部品の基準 (WCAG 1.4.11)。 */
const NON_TEXT_MINIMUM = 3;

/**
 * アクセントの文字の、surface-subtle の上での目標の比。
 * 半透明の背景に重ねても 4.5:1 を割らないよう、基準より余裕を持たせている。
 */
const ACCENT_TARGET_ON_SUBTLE = 5;

/** 文字色に使うアクセントと状態の色。 */
const ACCENT_TOKENS = [
  'accent-cyan',
  'accent-green',
  'accent-coral',
  'accent-purple',
  'accent-amber',
  'accent-blue',
  'error',
] as const;

/** 不透明の背景のトークン。 */
const OPAQUE_BACKGROUNDS = ['canvas', 'surface', 'surface-subtle'] as const;

/**
 * `global.css` から、指定のセレクタで始まるブロックの `--color-*` の宣言を読み出す。
 *
 * ブロックは、セレクタの直後から最初の `}` までとみなす (テーマのブロックは入れ子を持たない)。
 */
function readThemeTokens(css: string, selector: string): ThemeTokens {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `ブロック ${selector} が見つからない。`);
  const end = css.indexOf('}', start);
  const body = css.slice(start + selector.length, end);
  const tokens: ThemeTokens = new Map();
  for (const match of body.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

/** `#rrggbb` を sRGB の色に変える。 */
function parseHex(value: string): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  assert.ok(match, `6 桁の HEX ではない: ${value}`);
  const channel = (offset: number): number =>
    parseInt(match[1].slice(offset, offset + 2), 16) / 255;
  return { red: channel(0), green: channel(2), blue: channel(4) };
}

/** 線形の sRGB の値を、ガンマ補正した sRGB の値に戻す。 */
function encodeSrgb(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/**
 * `oklch(L% C H)` を sRGB の色に変える。
 *
 * 変換は CSS Color 4 の OKLab の行列による。色域の外の成分は 0〜1 に切り詰める。
 */
function parseOklch(value: string): Rgb {
  const match = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  assert.ok(match, `oklch() の形ではない: ${value}`);
  const lightness = Number(match[1]) / 100;
  const chroma = Number(match[2]);
  const hue = (Number(match[3]) * Math.PI) / 180;
  const labA = chroma * Math.cos(hue);
  const labB = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * labA + 0.2158037573 * labB) ** 3;
  const m = (lightness - 0.1055613458 * labA - 0.0638541728 * labB) ** 3;
  const s = (lightness - 0.0894841775 * labA - 1.291485548 * labB) ** 3;
  return {
    red: encodeSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    green: encodeSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    blue: encodeSrgb(-0.0041960863 * l - 0.5115096523 * m + 1.5157140795 * s),
  };
}

/**
 * トークンの値を sRGB の色に解決する。
 *
 * `var(--color-*)` は同じテーマのトークンをたどる。HEX と `oklch()` 以外の書き方は失敗にする。
 */
function resolveColor(tokens: ThemeTokens, name: string, depth = 0): Rgb {
  const value = tokens.get(name);
  assert.ok(value, `トークン --color-${name} が無い。`);
  assert.ok(depth < 8, `--color-${name} の参照が循環している。`);
  const reference = /^var\(--color-([a-z-]+)\)$/.exec(value);
  if (reference) {
    return resolveColor(tokens, reference[1], depth + 1);
  }
  return value.startsWith('oklch(') ? parseOklch(value) : parseHex(value);
}

/** 前景を不透明度 `alpha` で背景に重ねた色を返す。 */
function blend(foreground: Rgb, background: Rgb, alpha: number): Rgb {
  const mix = (front: number, back: number): number =>
    front * alpha + back * (1 - alpha);
  return {
    red: mix(foreground.red, background.red),
    green: mix(foreground.green, background.green),
    blue: mix(foreground.blue, background.blue),
  };
}

/** WCAG 2 の相対輝度。 */
function relativeLuminance(color: Rgb): number {
  const linear = (channel: number): number =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return (
    0.2126 * linear(color.red) +
    0.7152 * linear(color.green) +
    0.0722 * linear(color.blue)
  );
}

/** WCAG 2 のコントラスト比。 */
function contrastRatio(first: Rgb, second: Rgb): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** 検査する 1 組。`tint` があれば、その色を不透明度付きで `background` に重ねた色を背景にする。 */
interface ContrastPair {
  foreground: string;
  background: string;
  minimum: number;
  /** 背景に重ねる色 (トークンの名前) と不透明度。`bg-accent-cyan/10` なら `{ token: 'accent-cyan', alpha: 0.1 }`。 */
  tint?: { token: string; alpha: number };
}

/** 基準に届かない組を、`テーマ: 前景 / 背景 = 比` の形で集める。 */
function collectFailures(
  pairs: readonly ContrastPair[],
  themes: Record<ThemeName, ThemeTokens>,
): string[] {
  const failures: string[] = [];
  for (const theme of THEMES) {
    const tokens = themes[theme];
    for (const pair of pairs) {
      const base = resolveColor(tokens, pair.background);
      const background = pair.tint
        ? blend(resolveColor(tokens, pair.tint.token), base, pair.tint.alpha)
        : base;
      const ratio = contrastRatio(
        resolveColor(tokens, pair.foreground),
        background,
      );
      if (ratio < pair.minimum) {
        const tint = pair.tint
          ? ` + ${pair.tint.token}/${pair.tint.alpha * 100}`
          : '';
        failures.push(
          `${theme}: ${pair.foreground} / ${pair.background}${tint} = ${ratio.toFixed(2)} (< ${pair.minimum})`,
        );
      }
    }
  }
  return failures;
}

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');
const themes: Record<ThemeName, ThemeTokens> = {
  dark: readThemeTokens(css, THEME_SELECTORS.dark),
  light: readThemeTokens(css, THEME_SELECTORS.light),
};

describe('コントラスト比の計算', () => {
  test('黒と白の比は 21 である。', () => {
    const ratio = contrastRatio(parseHex('#000000'), parseHex('#ffffff'));
    assert.ok(Math.abs(ratio - 21) < 1e-9);
  });

  test('#767676 と白の比は 4.5 をわずかに上回り、#777777 は下回る。', () => {
    const white = parseHex('#ffffff');
    assert.ok(contrastRatio(parseHex('#767676'), white) >= 4.5);
    assert.ok(contrastRatio(parseHex('#777777'), white) < 4.5);
  });

  test('oklch() の白と黒を sRGB に変換できる。', () => {
    assert.deepEqual(
      Object.values(parseOklch('oklch(100% 0 0)')).map((channel) =>
        Math.round(channel * 255),
      ),
      [255, 255, 255],
    );
    assert.deepEqual(
      Object.values(parseOklch('oklch(0% 0 0)')).map((channel) =>
        Math.round(channel * 255),
      ),
      [0, 0, 0],
    );
  });
});

describe('テーマのトークンの宣言 (global.css)', () => {
  test('両テーマが同じ色のトークンを定義する。', () => {
    assert.deepEqual(
      [...themes.light.keys()].sort(),
      [...themes.dark.keys()].sort(),
    );
  });

  test('すべての色のトークンを sRGB の色に解決できる。', () => {
    for (const theme of THEMES) {
      for (const name of themes[theme].keys()) {
        resolveColor(themes[theme], name);
      }
    }
  });
});

describe('テーマのトークンのコントラスト比', () => {
  test('主・副の文字、アクセント、エラーは、不透明の背景すべての上で 4.5:1 以上。', () => {
    const pairs = ['text-primary', 'text-secondary', ...ACCENT_TOKENS].flatMap(
      (foreground) =>
        OPAQUE_BACKGROUNDS.map((background) => ({
          foreground,
          background,
          minimum: TEXT_MINIMUM,
        })),
    );
    assert.deepEqual(collectFailures(pairs, themes), []);
  });

  test('text-muted は canvas と surface の上で 4.5:1 以上。', () => {
    const pairs = (['canvas', 'surface'] as const).map((background) => ({
      foreground: 'text-muted',
      background,
      minimum: TEXT_MINIMUM,
    }));
    assert.deepEqual(collectFailures(pairs, themes), []);
  });

  test('text-secondary は、不透明の背景すべての上で text-muted より比が高い。', () => {
    const inverted: string[] = [];
    for (const theme of THEMES) {
      const tokens = themes[theme];
      for (const background of OPAQUE_BACKGROUNDS) {
        const base = resolveColor(tokens, background);
        const secondary = contrastRatio(
          resolveColor(tokens, 'text-secondary'),
          base,
        );
        const muted = contrastRatio(resolveColor(tokens, 'text-muted'), base);
        if (secondary <= muted) {
          inverted.push(
            `${theme}: ${background} (secondary ${secondary.toFixed(2)} <= muted ${muted.toFixed(2)})`,
          );
        }
      }
    }
    assert.deepEqual(inverted, []);
  });

  test('アクセントの文字は、surface-subtle の上で 5.0:1 以上。', () => {
    const pairs = ACCENT_TOKENS.filter((token) =>
      token.startsWith('accent-'),
    ).map((foreground) => ({
      foreground,
      background: 'surface-subtle',
      minimum: ACCENT_TARGET_ON_SUBTLE,
    }));
    assert.deepEqual(collectFailures(pairs, themes), []);
  });

  test('アクセントとエラーの文字は、自身の /10 の背景を canvas と surface に重ねた上で 4.5:1 以上。', () => {
    const pairs = ACCENT_TOKENS.flatMap((foreground) =>
      (['canvas', 'surface'] as const).map((background) => ({
        foreground,
        background,
        minimum: TEXT_MINIMUM,
        tint: { token: foreground, alpha: 0.1 },
      })),
    );
    assert.deepEqual(collectFailures(pairs, themes), []);
  });

  test('選択範囲の文字 (text-primary) は、アクセントの /20 を canvas に重ねた背景の上で 4.5:1 以上。', () => {
    const pairs = (['accent-cyan', 'accent-green'] as const).map((token) => ({
      foreground: 'text-primary',
      background: 'canvas',
      minimum: TEXT_MINIMUM,
      tint: { token, alpha: 0.2 },
    }));
    assert.deepEqual(collectFailures(pairs, themes), []);
  });

  test('入力欄の枠 (border-strong) とフォーカスの表示は、canvas と surface の上で 3:1 以上。', () => {
    const pairs = (['border-strong', 'focus-ring'] as const).flatMap(
      (foreground) =>
        (['canvas', 'surface'] as const).map((background) => ({
          foreground,
          background,
          minimum: NON_TEXT_MINIMUM,
        })),
    );
    assert.deepEqual(collectFailures(pairs, themes), []);
  });
});
