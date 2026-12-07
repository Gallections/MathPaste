import type { MathHit, RendererAdapter } from '../types';
import { katexHtmlToLatex } from '../../katexHtmlToLatex';

// Deliberately still includes `mjx-container` (MathJax 3 with assistive
// MathML) until the dedicated MathJax adapter takes it over.
const SELECTOR = '.katex-display, .katex, mjx-container';
const TEX_ANNOTATION = 'annotation[encoding="application/x-tex"]';
const RECONSTRUCTED_NOTE = 'reconstructed from rendered layout';

/** Outermost ancestor-or-self of `el` matching the KaTeX selector. */
function rootOf(el: Element): Element | null {
    let root = el.closest(SELECTOR);
    if (!root) return null;
    for (let up = root.parentElement?.closest(SELECTOR); up; up = up.parentElement?.closest(SELECTOR)) {
        root = up;
    }
    return root;
}

/**
 * Whether a container renders as block/display math. `.katex-display` and a
 * `display`-attributed `mjx-container` are the standard signals; some
 * renderers (e.g. ChatGPT) skip the `.katex-display` wrapper and put
 * `<math display="block">` directly inside `.katex` instead.
 */
function computeIsBlock(container: Element): boolean {
    const tag = container.tagName.toLowerCase();
    return container.classList.contains('katex-display')
        || (tag === 'mjx-container' && container.hasAttribute('display'))
        || container.querySelector('math[display="block"]') !== null;
}

/**
 * Nearest `<math>` ancestor of a TeX annotation: the renderer's own semantic
 * MathML tree, reused as-is by the Word pipeline.
 */
function mathAncestor(start: Element): Element | undefined {
    for (let el = start.parentElement; el; el = el.parentElement) {
        if (el.tagName.toLowerCase() === 'math') return el;
    }
    return undefined;
}

function hit(root: Element, latex: string, exact: boolean, mathml?: Element): MathHit {
    return {
        root,
        companions: [],
        latex,
        isBlock: computeIsBlock(root),
        fidelity: exact ? 'exact' : 'approx',
        adapter: 'katex',
        ...(mathml ? { mathml } : {}),
        notes: exact ? [] : [RECONSTRUCTED_NOTE],
    };
}

/**
 * Annotation TeX if present and non-empty, else an approx reconstruction from
 * the visual HTML.
 *
 * The reconstruction exists because some renderers (e.g. ChatGPT, in some
 * configurations) emit KaTeX with `output: 'html'`: no TeX source anywhere in
 * the DOM. Separately, a browser's clipboard serialization of a selection
 * often drops the annotation's content (it is visually hidden,
 * screen-reader-only) while the surrounding container survives — which is
 * why the pipelines pair cloned roots with live-page hits (pairClonedRoots).
 */
function extract(root: Element): MathHit | null {
    const annotation = root.querySelector(TEX_ANNOTATION);
    const tex = annotation?.textContent?.trim();
    if (tex) return hit(root, tex, true, mathAncestor(annotation));

    const reconstructed = katexHtmlToLatex(root).trim();
    return reconstructed ? hit(root, reconstructed, false) : null;
}

export const katexAdapter: RendererAdapter = {
    id: 'katex',
    priority: 70,
    selector: SELECTOR,
    duplicateSelector: '.katex-mathml',
    rootOf,
    extract,
};
