/**
 * サイト全体の配色テーマの読み書きと切り替えをまとめるモジュール。
 *
 * テーマは `<html>` の `data-theme` 属性で表し、`localStorage` に保存する。
 * 既定は dark で、OS の設定 (`prefers-color-scheme`) は参照しない。
 * ヘッダーのボタン、コマンドパレット、ターミナルの `theme` コマンドは、すべてこのモジュールを通して切り替える。
 *
 * 最上位では DOM に触れない。`Layout.astro` と `ThemeToggle.astro` の frontmatter から import するため、ビルド時にも評価される。
 */

/** 受け付けるテーマの一覧。 */
export const THEMES = ['dark', 'light'] as const;

/** 配色テーマ。 */
export type Theme = (typeof THEMES)[number];

/** 保存値が無い、または不正な場合に使うテーマ。 */
export const DEFAULT_THEME: Theme = 'dark';

/**
 * テーマごとの、ブラウザの UI の色 (`theme-color` の meta)。モバイルのアドレスバーなどに使われる。
 * `global.css` の `--color-canvas` と同じ値にする。一致はテストで検査する。
 */
export const THEME_COLORS: Readonly<Record<Theme, string>> = {
  dark: '#0d1117',
  light: '#ffffff',
};

/** テーマを保存する `localStorage` のキー。 */
export const THEME_STORAGE_KEY = 'portfolio-theme';

/** テーマを表す `<html>` の属性名。`global.css` のセレクタと `dark:` のバリアントがこの属性を見る。 */
export const THEME_ATTRIBUTE = 'data-theme';

/** 切り替えの間だけ `<html>` に付け、トランジションを止めるクラス。定義は `global.css` にある。 */
export const TRANSITION_SUPPRESSION_CLASS = 'disable-transitions';

/**
 * テーマを当てた後に `document` へ送るイベントの名前。
 * `detail` は持たない。今のテーマは {@link getCurrentTheme} で読む。
 */
export const THEME_CHANGE_EVENT = 'portfolio:theme-change';

/** テーマの属性とクラスを操作する対象。ブラウザでは `document.documentElement` である。 */
export interface ThemeRoot {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  classList: {
    add(token: string): void;
    remove(token: string): void;
  };
}

/** テーマの保存先。ブラウザでは `localStorage` である。 */
export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** {@link createThemeController} に渡す、ブラウザの機能の差し替え口。テストでは偽物を渡す。 */
export interface ThemeEnvironment {
  /** テーマの属性とクラスを操作する対象。 */
  root: ThemeRoot;
  /**
   * 保存先を返す。
   * ブラウザの設定によっては `localStorage` の参照だけで例外になるため、関数で受け取る。例外はコントローラーが握りつぶす。
   */
  getStorage: () => ThemeStorage;
  /** スタイルの再計算を同期的に行わせる (`offsetHeight` の読み出しなど)。 */
  flushStyles: () => void;
  /** 次のフレームでの実行を予約する (`requestAnimationFrame`)。 */
  requestFrame: (callback: () => void) => number;
  /** 予約を取り消す (`cancelAnimationFrame`)。 */
  cancelFrame: (handle: number) => void;
  /** `theme-color` の meta の色を差し替える。 */
  setThemeColor: (color: string) => void;
  /** テーマを当てた後に呼ぶ。ブラウザでは {@link THEME_CHANGE_EVENT} を送る。 */
  notify: () => void;
}

/** テーマの読み書きと切り替えの操作。 */
export interface ThemeController {
  /** `<html>` の属性から今のテーマを読む。不正な値は既定のテーマとして扱う。 */
  getCurrentTheme(): Theme;
  /** 保存値を読む。保存値が無い、不正、または読めない場合は既定のテーマを返す。 */
  readStoredTheme(): Theme;
  /** トランジションを止めずに属性と `theme-color` だけを当て、変更を通知する。ページの遷移直後の再適用に使う。 */
  applyTheme(theme: Theme): void;
  /**
   * トランジションを止めてテーマを当て、保存する。
   * 抑止のクラスを付ける → 属性を変える → スタイルを確定させる → 2 フレーム後にクラスを外す、の順で行う。
   * `theme-color` の meta の色も差し替える。
   * 2 フレームの間に再び呼ばれた場合は、前の解除の予約を取り消し、最後の呼び出しから 2 フレーム後に外す。
   * 保存に失敗しても、表示の切り替えは行う。
   */
  setTheme(theme: Theme): void;
  /** 今のテーマの反対へ {@link setTheme} で切り替え、切り替えた後のテーマを返す。 */
  toggleTheme(): Theme;
}

/** テーマごとの、切り替えボタンの文言。押したときの動作 (反対のテーマへの切り替え) を表す。 */
const TOGGLE_LABELS: Readonly<Record<Theme, string>> = {
  dark: 'ライトテーマに切り替える',
  light: 'ダークテーマに切り替える',
};

/**
 * 値が受け付けるテーマかを判定する。
 *
 * @param value 判定する値。
 * @returns `'dark'` か `'light'` の場合に true.
 */
export function isTheme(value: unknown): value is Theme {
  return (THEMES as readonly unknown[]).includes(value);
}

/**
 * 保存値や属性値をテーマに直す。受け付けない値は既定のテーマに戻す。
 *
 * @param value 保存値や属性値。`null` や大文字違いも受け付けない値として扱う。
 * @returns 受け付ける値ならその値、それ以外は {@link DEFAULT_THEME}.
 */
export function parseTheme(value: unknown): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}

/**
 * 反対のテーマを返す。
 *
 * @param theme 元のテーマ。
 * @returns dark なら light、light なら dark.
 */
export function getOppositeTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark';
}

/**
 * 切り替えボタンの `aria-label` と `title` に使う文言を返す。
 * ボタンが押されたときの動作 (反対のテーマへの切り替え) を表す。
 *
 * @param currentTheme 今のテーマ。
 * @returns 例: dark のとき「ライトテーマに切り替える」.
 */
export function getThemeToggleLabel(currentTheme: Theme): string {
  return TOGGLE_LABELS[currentTheme];
}

/**
 * ターミナルの `theme` コマンドの引数のような指定から、切り替え先のテーマを決める。
 * 大文字と小文字は区別しない。
 *
 * @param request `dark`・`light` はそのテーマ、`toggle`・未指定・空文字列は反対のテーマを表す。
 * @param currentTheme 今のテーマ。
 * @returns 切り替え先のテーマ。受け付けない指定では null.
 */
export function resolveThemeRequest(
  request: string | undefined,
  currentTheme: Theme,
): Theme | null {
  const normalized = request?.toLowerCase();
  if (isTheme(normalized)) {
    return normalized;
  }
  if (!normalized || normalized === 'toggle') {
    return getOppositeTheme(currentTheme);
  }
  return null;
}

/**
 * 与えた環境の上で動くテーマの操作を作る。
 *
 * @param environment ブラウザの機能の差し替え口。
 * @returns テーマの読み書きと切り替えの操作。
 */
export function createThemeController(
  environment: ThemeEnvironment,
): ThemeController {
  const { root } = environment;
  /** 抑止のクラスを外す予約。2 フレームの間、外側と内側の予約を順に保持する。 */
  let pendingFrame: number | null = null;

  function getCurrentTheme(): Theme {
    return parseTheme(root.getAttribute(THEME_ATTRIBUTE));
  }

  function readStoredTheme(): Theme {
    try {
      return parseTheme(environment.getStorage().getItem(THEME_STORAGE_KEY));
    } catch {
      return DEFAULT_THEME;
    }
  }

  function applyTheme(theme: Theme): void {
    root.setAttribute(THEME_ATTRIBUTE, theme);
    environment.setThemeColor(THEME_COLORS[theme]);
    environment.notify();
  }

  /** 2 フレーム後に抑止のクラスを外す。前の予約があれば取り消す。 */
  function scheduleSuppressionRelease(): void {
    if (pendingFrame !== null) {
      environment.cancelFrame(pendingFrame);
    }
    pendingFrame = environment.requestFrame(() => {
      pendingFrame = environment.requestFrame(() => {
        pendingFrame = null;
        root.classList.remove(TRANSITION_SUPPRESSION_CLASS);
      });
    });
  }

  function setTheme(theme: Theme): void {
    root.classList.add(TRANSITION_SUPPRESSION_CLASS);
    root.setAttribute(THEME_ATTRIBUTE, theme);
    // 抑止が効いている間に新しい色を確定させ、外した後にトランジションが走らないようにする。
    environment.flushStyles();
    scheduleSuppressionRelease();

    try {
      environment.getStorage().setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // 保存できない環境 (プライベートモード、容量超過など) でも、表示の切り替えは保つ。
    }
    environment.setThemeColor(THEME_COLORS[theme]);
    environment.notify();
  }

  function toggleTheme(): Theme {
    const nextTheme = getOppositeTheme(getCurrentTheme());
    setTheme(nextTheme);
    return nextTheme;
  }

  return {
    getCurrentTheme,
    readStoredTheme,
    applyTheme,
    setTheme,
    toggleTheme,
  };
}

/** ブラウザの `document` と `window` を使う環境を作る。 */
function createBrowserEnvironment(): ThemeEnvironment {
  const root = document.documentElement;
  return {
    root,
    getStorage: () => window.localStorage,
    flushStyles: () => {
      void root.offsetHeight;
    },
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
    setThemeColor: (color) => {
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', color);
    },
    notify: () => {
      document.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    },
  };
}

/** ブラウザで共有する操作。最初の利用時に作る (ビルド時の評価で DOM に触れないため)。 */
let browserController: ThemeController | null = null;

/** ブラウザで共有する操作を返す。 */
function getBrowserController(): ThemeController {
  browserController ??= createThemeController(createBrowserEnvironment());
  return browserController;
}

/** ブラウザの `<html>` から今のテーマを読む。詳細は {@link ThemeController.getCurrentTheme}. */
export function getCurrentTheme(): Theme {
  return getBrowserController().getCurrentTheme();
}

/** ブラウザの `localStorage` から保存値を読む。詳細は {@link ThemeController.readStoredTheme}. */
export function readStoredTheme(): Theme {
  return getBrowserController().readStoredTheme();
}

/** トランジションを止めずに属性と `theme-color` を当てる。詳細は {@link ThemeController.applyTheme}. */
export function applyTheme(theme: Theme): void {
  getBrowserController().applyTheme(theme);
}

/** トランジションを止めて切り替え、保存する。詳細は {@link ThemeController.setTheme}. */
export function setTheme(theme: Theme): void {
  getBrowserController().setTheme(theme);
}

/** 反対のテーマへ切り替える。詳細は {@link ThemeController.toggleTheme}. */
export function toggleTheme(): Theme {
  return getBrowserController().toggleTheme();
}
