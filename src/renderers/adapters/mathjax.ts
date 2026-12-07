import type { MathHit, RendererAdapter } from '../types';

const TEX_ANNOTATION = 'annotation[encoding="application/x-tex"]';
// MathJax 4 (TeX input) keeps the original source on the top node of its
// output tree: CHTML's <mjx-math>, or the first <g> inside each SVG. Inner
// nodes carry sub-expressions and are skipped.
const DATA_LATEX = 'mjx-math[data-latex], svg g[data-latex]';

/** The `<math>` holding `start`, stopping at `root`. */
function mathAncestor(start: Element, root: Element): Element | undefined {
    for (let el = start.parentElement; el && el !== root.parentElement; el = el.parentElement) {
        if (el.localName === 'math') return el;
    }
    return undefined;
}

/** Whether `el` has a `[data-latex]` ancestor strictly inside `root` (even an empty one). */
function hasLatexAncestor(el: Element, root: Element): boolean {
    const up = el.parentElement?.closest('[data-latex]');
    return !!up && up !== root && root.contains(up);
}

/** The first non-empty top-level `data-latex` source in `root`, trimmed. */
function topLevelLatex(root: Element): string {
    for (const el of Array.from(root.querySelectorAll(DATA_LATEX))) {
        if (hasLatexAncestor(el, root)) continue;
        const tex = el.getAttribute('data-latex')?.trim();
        if (tex) return tex;
    }
    return '';
}

/** `display` present and not "false" (MathJax 3/4 write `display="true"`); else a block TeX `<math>`. */
function isBlock(root: Element): boolean {
    if (root.hasAttribute('display')) return root.getAttribute('display') !== 'false';
    return root.querySelector('math[display="block"]') !== null;
}

function hit(root: Element, latex: string, mathml: Element | undefined): MathHit {
    return {
        root,
        companions: [],
        latex,
        isBlock: isBlock(root),
        fidelity: 'exact',
        adapter: 'mathjax',
        ...(mathml ? { mathml } : {}),
        notes: [],
    };
}

/**
 * MathJax 3/4 (`mjx-container`): a TeX annotation in the MathML, else the
 * top-level `data-latex` (MathJax 4, TeX input). Anything else yields null —
 * MathJax's rendered layout is never rebuilt into LaTeX.
 */
function extract(root: Element): MathHit | null {
    const assistive = root.querySelector('mjx-assistive-mml math') ?? undefined;
    const annotation = root.querySelector(TEX_ANNOTATION);
    const annotated = annotation?.textContent?.trim();
    if (annotation && annotated) return hit(root, annotated, mathAncestor(annotation, root) ?? assistive);

    const tex = topLevelLatex(root);
    return tex ? hit(root, tex, assistive) : null;
}

export const mathjaxAdapter: RendererAdapter = {
    id: 'mathjax',
    priority: 60,
    selector: 'mjx-container',
    duplicateSelector: 'mjx-assistive-mml',
    rootOf: el => el.closest('mjx-container'),
    extract,
};
