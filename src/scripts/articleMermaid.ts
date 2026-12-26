/**
 * 記事の Mermaid のコードブロックを、Pele が描く図に置き換える。読み込むと、描画と `astro:page-load` への登録を行う。
 */
import { renderMermaidElement } from '../lib/mermaid';

/** 記事内の Mermaid コードブロックを Pele コンポーネントへ置換描画する。 */
async function renderArticleMermaidCharts(): Promise<void> {
  const codeBlocks = document.querySelectorAll<HTMLElement>(
    'article.prose pre[data-language="mermaid"], article.prose pre.mermaid, article.prose pre code.language-mermaid',
  );
  if (codeBlocks.length === 0) {
    return;
  }

  for (const block of Array.from(codeBlocks)) {
    const pre =
      block.tagName.toLowerCase() === 'pre' ? block : block.closest('pre');
    if (!pre || pre.dataset.mermaidRendered === 'true') {
      continue;
    }
    pre.dataset.mermaidRendered = 'true';

    const code = pre.textContent?.trim();
    if (!code) {
      continue;
    }

    /** Pele 描画用のコンテナ要素。 */
    const container = document.createElement('div');
    container.className = 'mermaid-block not-prose';
    container.setAttribute('data-mermaid-code', code);

    pre.parentNode?.replaceChild(container, pre);

    try {
      await renderMermaidElement(container);
    } catch (err) {
      console.warn('Failed to render Mermaid diagram with Pele:', err);
    }
  }
}

// 初回ロードおよび Astro ページ遷移時に描画する。
renderArticleMermaidCharts();
document.addEventListener('astro:page-load', renderArticleMermaidCharts);
