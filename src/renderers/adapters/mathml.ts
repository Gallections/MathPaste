import type { Fidelity, MathHit, RendererAdapter } from '../types';
import { conversionNotes, mathmlToLatex } from '../../mathmlToLatex';

const TEX_ANNOTATION = 'annotation[encoding="application/x-tex"]';

/** Math owned by another adapter (their hidden/duplicate MathML must never become a root here). */
const OWNED_ELSEWHERE = [
    '.katex', 'mjx-container', 'mjx-assistive-mml', '.MathJax', '.MJX_Assistive_MathML',
    '.mwe-math-mathml-a11y', '[data-xpm-copy-root]',
].join(', ');

/** LaTeXML equation tables: `ltx_equation` (one row) and `ltx_equationgroup`/`ltx_eqngroup` (many). */
const EQUATION_TABLE = 'table.ltx_eqn_table, table.ltx_equation, table.ltx_equationgroup, table.ltx_eqngroup';
const MATH_RENDERER = 'math-renderer';

const NON_CONTENT = new Set(['semantics', 'annotation', 'annotation-xml']);

function isMath(el: Element): boolean {
    return el.localName === 'math';
}

/** Outermost ancestor-or-self of `el` matching `selector`. */
function outermost(el: Element, selector: string): Element | null {
    let root = el.closest(selector);
    if (!root) return null;
    for (let up = root.parentElement?.closest(selector); up; up = up.parentElement?.closest(selector)) {
        root = up;
    }
    return root;
}

function rootOf(el: Element): Element | null {
    if (el.closest(OWNED_ELSEWHERE)) return null;
    return outermost(el, EQUATION_TABLE) ?? el.closest(MATH_RENDERER) ?? el;
}

/** TeX source of one `<math>`: annotation → `data-latex` → TeX-looking `alttext` → null. */
function mathLatex(math: Element): string | null {
    const annotation = math.querySelector(TEX_ANNOTATION)?.textContent?.trim();
    if (annotation) return annotation;
    const dataLatex = math.getAttribute('data-latex')?.trim();
    if (dataLatex) return dataLatex;
    const alttext = math.getAttribute('alttext')?.trim();
    if (alttext && /[\\^_]/.test(alttext)) return alttext;
    return null;
}

/** True when the `<math>` carries a real presentation tree, not just an annotation shell. */
function hasMathTree(math: Element): boolean {
    return Array.from(math.querySelectorAll('*')).some(e => !NON_CONTENT.has(e.localName) && !e.closest('annotation, annotation-xml'));
}

interface Source {
    latex: string;
    fidelity: Fidelity;
    notes: string[];
}

/**
 * LaTeX for one `<math>`: its exact TeX source, else (only for a real
 * presentation tree, never an annotation shell) the approximate MathML → LaTeX
 * conversion; null when neither yields anything.
 */
function mathSource(math: Element): Source | null {
    const exact = mathLatex(math);
    if (exact) return { latex: exact, fidelity: 'exact', notes: [] };
    if (!hasMathTree(math)) return null;
    const { latex, degraded } = mathmlToLatex(math);
    return latex ? { latex, fidelity: 'approx', notes: conversionNotes(degraded) } : null;
}

function makeHit(root: Element, src: Source, isBlock: boolean, math?: Element): MathHit {
    return {
        root,
        companions: [],
        latex: src.latex,
        isBlock,
        fidelity: src.fidelity,
        adapter: 'mathml',
        ...(math && hasMathTree(math) ? { mathml: math } : {}),
        notes: src.notes,
    };
}

/**
 * Rows of a LaTeXML equation table as arrays of cell sources, or null when any
 * math in it cannot be paired to a cell with exactly one source
 * (equation-number cells are skipped).
 */
function tableRows(table: Element): { rows: Source[][]; maths: Element[] } | null {
    const rows: Source[][] = [];
    const maths: Element[] = [];
    for (const tr of Array.from(table.querySelectorAll('tr'))) {
        const cells: Source[] = [];
        for (const td of Array.from(tr.children)) {
            if (td.localName !== 'td' || td.classList.contains('ltx_eqn_eqno')) continue;
            const inCell = Array.from(td.querySelectorAll('math'));
            if (inCell.length === 0) continue;
            if (inCell.length > 1) return null;
            const src = mathSource(inCell[0]);
            if (!src) return null;
            cells.push(src);
            maths.push(inCell[0]);
        }
        if (cells.length) rows.push(cells);
    }
    const expected = Array.from(table.querySelectorAll('math'))
        .filter(m => !m.closest('.ltx_eqn_eqno')).length;
    if (rows.length === 0 || maths.length !== expected) return null;
    return { rows, maths };
}

function extractTable(table: Element): MathHit | null {
    const parsed = tableRows(table);
    if (!parsed) return null;
    const { rows, maths } = parsed;
    const cells = rows.flat();
    const single = rows.length === 1 && rows[0].length === 1;
    const latex = single
        ? cells[0].latex
        : `\\begin{aligned} ${rows.map(r => r.map(c => c.latex).join(' & ')).join(' \\\\ ')} \\end{aligned}`;
    const src: Source = {
        latex,
        fidelity: cells.some(c => c.fidelity === 'approx') ? 'approx' : 'exact',
        notes: Array.from(new Set(cells.flatMap(c => c.notes))),
    };
    return makeHit(table, src, true, maths.length === 1 ? maths[0] : undefined);
}

function extract(root: Element): MathHit | null {
    if (root.matches(EQUATION_TABLE)) return extractTable(root);
    const math = isMath(root) ? root : root.querySelector('math');
    if (!math) return null;
    const src = mathSource(math);
    if (!src) return null;
    const isBlock = math.getAttribute('display') === 'block'
        || root.matches('math-renderer.js-display-math')
        || math.closest('math-renderer.js-display-math') !== null;
    return makeHit(root, src, isBlock, math);
}

export const mathmlAdapter: RendererAdapter = {
    id: 'mathml',
    priority: 10,
    selector: 'math',
    rootOf,
    extract,
};
