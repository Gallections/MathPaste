import type { MathHit, RendererAdapter } from '../types';

const ROOT = '[data-xpm-copy-root]';
const CHUNK_IMG = 'img[data-xpm-latex]';

function rootOf(el: Element): Element | null {
    return el.closest(ROOT);
}

/**
 * Google labels short symbols that flow mid-sentence `data-xpm-math-type="block"`
 * too (seen live 2026-12-07), but lays them out with an inline
 * `display: inline-block` style; a real display equation is the
 * `display: inline-flex` horizontal scroller. The inline style travels with
 * cloned selections, so it is read from the attribute, not computed style.
 */
function isDisplay(root: Element): boolean {
    if (root.getAttribute('data-xpm-math-type') !== 'block') return false;
    const display = /(?:^|;)\s*display\s*:\s*([\w-]+)/i.exec(root.getAttribute('style') ?? '')?.[1]?.toLowerCase();
    return display !== 'inline-block' && display !== 'inline';
}

/**
 * Google's source sometimes writes the text-mode dot accent `\.{Q}`, which
 * is an error in math mode; there it can only mean `\dot{Q}`. Occurrences
 * inside `\text{…}` are valid text mode and left alone.
 */
function mathModeDots(latex: string): string {
    if (!latex.includes('\\.')) return latex;
    let out = '';
    let textDepth = 0; // brace depth inside a \text-like group, 0 = math mode
    for (let i = 0; i < latex.length; i++) {
        const ch = latex[i];
        if (ch === '\\') {
            const name = /^\\([a-zA-Z]+|.)/s.exec(latex.slice(i))?.[1] ?? '';
            if (textDepth === 0 && /^(?:text\w*|mbox|textrm|operatorname)$/.test(name) && latex[i + 1 + name.length] === '{') {
                out += `\\${name}{`;
                i += name.length + 1;
                textDepth = 1;
                continue;
            }
            if (name === '.' && textDepth === 0) {
                out += '\\dot';
                i += 1;
                if (/[a-zA-Z]/.test(latex[i + 1] ?? '')) out += ' ';
                continue;
            }
            out += `\\${name}`;
            i += name.length;
            continue;
        }
        if (textDepth > 0 && ch === '{') textDepth++;
        if (textDepth > 0 && ch === '}') textDepth--;
        out += ch;
    }
    return out;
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
        latex: mathModeDots(latex),
        isBlock: isDisplay(root),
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
