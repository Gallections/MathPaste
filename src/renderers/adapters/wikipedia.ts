import type { MathHit, RendererAdapter } from '../types';
import { mathmlAdapter } from './mathml';

const MATH = 'math[data-mw]';
const A11Y = '.mwe-math-mathml-a11y';

/** The visible MathJax output's hidden-MathML wrapper, when `mjx` directly follows one holding a Wikipedia `<math>`. */
function a11yBefore(mjx: Element): Element | null {
    const prev = mjx.previousElementSibling;
    return prev?.matches(A11Y) && prev.querySelector(MATH) ? prev : null;
}

function rootOf(el: Element): Element | null {
    const math = el.closest(MATH);
    if (math) return math.closest(A11Y) ?? math;
    const mjx = el.closest('mjx-container');
    return mjx ? a11yBefore(mjx) : null;
}

function companionsOf(root: Element): Node[] {
    const next = root.matches(A11Y) ? root.nextElementSibling : null;
    return next?.localName === 'mjx-container' ? [next] : [];
}

/** The page's `<math data-mw>` for a root, the `<math>` itself, or its rendered `mjx-container`. */
function mathOf(el: Element): Element | null {
    if (el.matches(MATH)) return el;
    if (el.localName === 'mjx-container') return a11yBefore(el)?.querySelector(MATH) ?? null;
    return el.querySelector(MATH);
}

function sourceOf(math: Element): string | null {
    try {
        const extsrc = (JSON.parse(math.getAttribute('data-mw') ?? '') as { body?: { extsrc?: unknown } } | null)?.body?.extsrc;
        const src = typeof extsrc === 'string' ? extsrc.trim() : '';
        return src || null;
    } catch {
        return null;
    }
}

function extract(el: Element): MathHit | null {
    const math = mathOf(el);
    if (!math) return null;
    const root = rootOf(math) ?? math;
    const latex = sourceOf(math);
    if (!latex) {
        // Unusable data-mw: whatever the MathML itself says (annotation/data-latex/alttext,
        // else its approx MathML → LaTeX conversion), on our root.
        const fallback = mathmlAdapter.extract(math);
        return fallback ? { ...fallback, root, companions: [] } : null;
    }
    const isBlock = math.getAttribute('display') === 'block' || math.classList.contains('mwe-math-element-block');
    return { root, companions: [], latex, isBlock, fidelity: 'exact', adapter: 'wikipedia', mathml: math, notes: [] };
}

export const wikipediaAdapter: RendererAdapter = {
    id: 'wikipedia',
    priority: 100,
    selector: `${MATH}, mjx-container`,
    rootOf,
    companionsOf,
    extract,
};
