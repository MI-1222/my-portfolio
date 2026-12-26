/**
 * 経歴 (`/history`) の Mermaid の図の描画と、拡大、行の開閉への追従を行うスクリプト。
 *
 * 読み込むと、開いている行の図を描き、`document` にリスナーを登録する。
 * 行の高さが変わるたびに、`window` に `layout-change` を発行する。
 */
import { openMermaidModal, renderMermaidToSvg } from '../lib/mermaid';
import { attachScrollFade } from './scrollFade';

/**
 * 図を原寸から縮める下限の比率。
 *
 * 幅の狭い画面では、図はこの比率の幅より小さくならず、枠の中で横にスクロールする。
 * `pele` の 14px の文字は 10.5px より小さくならない。
 */
const MIN_DIAGRAM_SCALE = 0.75;

/**
 * 描画した SVG に、原寸の幅から求めた最小幅を付ける。
 *
 * `pele` の SVG は `max-width: 100%` で枠の幅まで縮むため、下限を付けて文字が読めなくなるのを防ぐ。
 * 原寸に比率を掛けるため、原寸の小さい図を引き伸ばすことはない。
 *
 * @param svg 描画した SVG 要素。
 */
const applyMinimumWidth = (svg: SVGSVGElement) => {
  const naturalWidth = svg.viewBox.baseVal?.width ?? 0;
  if (naturalWidth <= 0) return;
  svg.style.minWidth = `${Math.round(naturalWidth * MIN_DIAGRAM_SCALE)}px`;
};

/**
 * 図の枠のツールバーを表示し、拡大ボタンで拡大モーダルを開くようにする。
 *
 * ツールバーは描画に成功したときだけ表示する。
 *
 * @param target 描画した `.mermaid-container` 要素。
 * @param svgMarkup 拡大モーダルに渡す SVG のマークアップ。
 */
const enableZoom = (target: HTMLElement, svgMarkup: string) => {
  const frame = target.closest('[data-mermaid-frame]');
  const toolbar = frame?.querySelector<HTMLElement>('[data-mermaid-toolbar]');
  const zoomButton = frame?.querySelector<HTMLButtonElement>(
    '[data-mermaid-zoom]',
  );
  if (!toolbar || !zoomButton) return;
  // 図の外に出した題を、モーダルの見出しにする。題が無い図は、既定の見出しになる。
  const title = frame
    ?.querySelector('[data-mermaid-title]')
    ?.textContent?.trim();
  zoomButton.addEventListener('click', () =>
    openMermaidModal(svgMarkup, title || undefined),
  );
  toolbar.hidden = false;
};

/**
 * 行の高さが変わったことを、`window` の `layout-change` で演出のモジュールに伝える。
 *
 * 受け取った側は `ScrollTrigger.refresh()` で、下の行の演出の開始位置を計算し直す。
 */
const notifyLayoutChange = () => {
  window.dispatchEvent(new CustomEvent('layout-change'));
};

/**
 * 指定コンテナ内の未描画Mermaid要素を描画する。
 *
 * @param container 親要素。
 */
const renderMermaidInContainer = async (container: Element) => {
  const targets = container.querySelectorAll<HTMLElement>(
    '.mermaid-container:not([data-rendered])',
  );
  if (targets.length === 0) return;

  for (const target of targets) {
    // 一覧を取った後の await の間に、別の呼び出しが描き始めた要素を飛ばす。
    if (target.hasAttribute('data-rendered')) continue;

    const code = target.dataset.mermaid;
    if (!code) continue;

    target.setAttribute('data-rendered', 'true');

    const { svg, error } = await renderMermaidToSvg(code);
    if (svg) {
      target.innerHTML = svg;
      const svgElement = target.querySelector<SVGSVGElement>(':scope > svg');
      if (svgElement) applyMinimumWidth(svgElement);
      enableZoom(target, svg);
      const scrollArea = target.closest<HTMLElement>('[data-mermaid-scroll]');
      if (scrollArea) {
        attachScrollFade(scrollArea, 'Mermaid の図', { keepRegion: true });
      }
      target.classList.remove('opacity-0');
      const placeholder = target.nextElementSibling;
      if (
        placeholder &&
        placeholder.classList.contains('mermaid-placeholder')
      ) {
        placeholder.remove();
      }
    } else {
      console.error('Mermaid render error:', error);
      // 図のコードの `<` や `&` がマークアップにならないよう、文字として入れる。
      const fallback = document.createElement('pre');
      fallback.className =
        'font-mono text-xs text-accent-coral whitespace-pre-wrap';
      fallback.textContent = code;
      target.replaceChildren(fallback);
      target.classList.remove('opacity-0');
      const placeholder = target.nextElementSibling;
      if (
        placeholder &&
        placeholder.classList.contains('mermaid-placeholder')
      ) {
        placeholder.remove();
      }
    }
    // 図か構文エラーの表示に置き換わり、行の高さが変わったことを伝える。
    notifyLayoutChange();
  }
};

/**
 * 開いている details 内の未描画の Mermaid を描画する。
 *
 * モジュールのスクリプトは 1 回しか実行されないため、ClientRouter で
 * 戻ったときにも描画するよう `astro:page-load` からも呼ぶ。
 * 多重描画は `renderMermaidInContainer` の `data-rendered` で防ぐ。
 */
const renderOpenDetails = () => {
  document.querySelectorAll('details[open]').forEach((details) => {
    renderMermaidInContainer(details);
  });
};

renderOpenDetails();
document.addEventListener('astro:page-load', renderOpenDetails);

// details の開閉のイベントリスナーを設定。開閉で行の高さが変わったことを伝え、開いたときは図を描く。
// document に付くため遷移後も残り、モジュールの実行と同じく 1 回だけ登録する。
document.addEventListener(
  'toggle',
  (event) => {
    const target = event.target as HTMLDetailsElement;
    if (!target || target.tagName !== 'DETAILS') return;
    notifyLayoutChange();
    if (target.open) {
      renderMermaidInContainer(target);
    }
  },
  true,
);
