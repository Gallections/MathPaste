import type { MathHit, RendererAdapter } from '../types';

const ROOT = '[data-xpm-copy-root]';
const CHUNK_IMG = 'img[data-xpm-latex]';

function rootOf(el: Element): Element | null {
    return el.closest(ROOT);
}

/**
 * Google AI Mode / Overviews: the equation root carries `data-xpm-math-type`,
 * and each chunk's source sits on a transparent overlay `<img data-xpm-latex>`.
 * Prefers the root's own `data-xpm-latex`; else chunks concatenate in document order; empty/whitespace-only results → null.
 */
function extract(el: Element): MathHit | null {
    const root = rootOf(el);
    if (!root) return null;
    // The root's own attribute (inline roots) is the unsplit source; chunks carry line-wrap artifacts like `\hphantom{}`.
    const latex = root.getAttribute('data-xpm-latex')?.trim()
        || Array.from(root.querySelectorAll(CHUNK_IMG))
            .map(img => img.getAttribute('data-xpm-latex') ?? '')
            .join('')
            .trim();
    if (!latex) return null;
    return {
        root,
        companions: [],
        latex,
        isBlock: root.getAttribute('data-xpm-math-type') === 'block',
        fidelity: 'exact',
        adapter: 'google-xpm',
        notes: [],
    };
}

export const googleXpmAdapter: RendererAdapter = {
    id: 'google-xpm',
    priority: 90,
    selector: `${ROOT}, [data-xpm-math-type]`,
    rootOf,
    // The hidden spoken-text MathML ("x squared plus ...") must never be copied.
    duplicateSelector: 'math',
    extract,
};
