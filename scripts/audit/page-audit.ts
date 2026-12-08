// In-page structural audit of the renderer pipeline, bundled to an IIFE and
// injected into live pages by live-audit.mjs. For every equation root the
// real pipeline finds, it checks the extraction against independent evidence:
//   - display/inline: does the rendered math share its line with any text or
//     other math? (layout oracle, independent of the markup labels adapters read)
//   - extraction succeeded, no duplicate claims, no junk in "exact" LaTeX
//   - math-looking elements no root claimed at all
import '../../src/mathjaxBridge';
import { findRoots, extractHit, createHitFinalizer, DEFINITION_ONLY } from '../../src/renderers/resolve';
import type { MathHit } from '../../src/renderers/types';

const MATHLIKE = [
    'math', '.katex', 'mjx-container', '.MathJax', '.MathJax_Display', '.MathJax_SVG', '.MathJax_CHTML',
    'script[type^="math/tex"]', '[data-xpm-copy-root]', 'img.tex', 'img.latex', 'img[src*="latex"]',
    'img[src*="codecogs"]', 'img.mwe-math-fallback-image-inline', 'img.mwe-math-fallback-image-display',
].join(', ');

const isVisible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
};

/** A screen-reader-only box (1px clip): present for selection, invisible on screen. */
const isSrOnly = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width <= 1 && r.height <= 1;
};

function visibleOf(hit: MathHit): Element | null {
    const candidates = [hit.root, ...hit.companions].filter((n): n is Element => n instanceof Element);
    const shown = candidates.find(el => isVisible(el) && !isSrOnly(el));
    if (shown) return shown;
    // Wikipedia: the MathML sits in a clipped a11y span; the visible render is the next sibling image.
    for (let sib = hit.root.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (sib.matches('img, mjx-container, .mwe-math-fallback-image-inline, .mwe-math-fallback-image-display') && isVisible(sib)) return sib;
        break;
    }
    return null;
}

function blockContainer(el: Element): Element {
    let cur = el.parentElement;
    while (cur && /^inline/.test(getComputedStyle(cur).display)) cur = cur.parentElement;
    return cur ?? document.body;
}

const overlaps = (a: DOMRect, b: DOMRect) => {
    const top = Math.max(a.top, b.top);
    const bottom = Math.min(a.bottom, b.bottom);
    return bottom - top > 0.4 * Math.min(a.height, b.height) && a.width > 0 && b.width > 0;
};

/** Layout oracle: true when nothing else (text or math) shares the math's line. */
function aloneOnLine(vis: Element, allMath: Element[]): { alone: boolean; container: string } {
    const box = vis.getBoundingClientRect();
    const container = blockContainer(vis);
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const parent = n.parentElement!;
        if (vis.contains(parent) || allMath.some(m => m.contains(parent)) || parent.closest('script, style, annotation, .katex-mathml, mjx-assistive-mml, .MJX_Assistive_MathML')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        if (Array.from(range.getClientRects()).some(r => overlaps(r, box))) return { alone: false, container: container.localName };
    }
    for (const m of allMath) {
        if (m === vis || m.contains(vis) || vis.contains(m)) continue;
        if (Array.from(m.getClientRects()).some(r => overlaps(r, box))) return { alone: false, container: container.localName };
    }
    return { alone: true, container: container.localName };
}

function junk(latex: string): string | null {
    if (!latex.trim()) return 'empty';
    if (/undefined|\[object|NaN/.test(latex)) return 'literal undefined/object';
    if (/\\hphantom\{\}/.test(latex)) return 'hphantom artifact';
    let depth = 0;
    for (let i = 0; i < latex.length; i++) {
        if (latex[i] === '\\') { i++; continue; }
        if (latex[i] === '{') depth++;
        if (latex[i] === '}' && --depth < 0) return 'unbalanced braces';
    }
    if (depth !== 0) return 'unbalanced braces';
    if (/\\$/.test(latex.replace(/\\\\$/, ''))) return 'trailing backslash';
    return null;
}

function snippet(el: Element): string {
    const c = blockContainer(el);
    return (c.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
}

/** Debug hook: the roots inside the first element matching `selector`, with their extraction. */
(window as unknown as { __mpRoots: (s: string) => unknown }).__mpRoots = (selector: string) => {
    const scope = document.querySelector(selector);
    if (!scope) return 'no match';
    const inside = (m: { root: Element }) => scope.contains(m.root) || m.root.contains(scope);
    return findRoots(document.body).filter(inside).map(m => {
        const hit = extractHit(m);
        return { adapter: m.adapter.id, root: `<${m.root.localName} class="${String(m.root.className).slice(0, 50)}">`, latex: hit?.latex.slice(0, 80) ?? null, isBlock: hit?.isBlock };
    });
};

(window as unknown as { __mpAudit: () => unknown }).__mpAudit = () => {
    const finalize = createHitFinalizer();
    const matches = findRoots(document.body);
    const hits: { hit: MathHit; vis: Element | null }[] = [];
    const nulls: string[] = [];
    for (const m of matches) {
        let hit: MathHit | null = null;
        try {
            const raw = extractHit(m);
            const fin = finalize(raw);
            hit = fin === DEFINITION_ONLY ? null : fin;
            if (fin === DEFINITION_ONLY) continue;
        } catch (e) {
            nulls.push(`THROW ${m.adapter.id}: ${String(e).slice(0, 80)}`);
            continue;
        }
        if (!hit) {
            if (isVisible(m.root) || m.root.querySelector('*')) nulls.push(`${m.adapter.id}: ${m.root.outerHTML.slice(0, 120)}`);
            continue;
        }
        hits.push({ hit, vis: visibleOf(hit) });
    }
    const allVis = hits.map(h => h.vis).filter((v): v is Element => !!v);
    // A root whose element holds other roots or plenty of prose is oversized:
    // copying any of its text would be swallowed as math.
    const oversized = hits.filter(({ vis }) => vis && (
        allVis.some(o => o !== vis && vis.contains(o))
        || (vis.textContent ?? '').length > 4 * Math.max(40, (vis.querySelector('math, .katex-html, mjx-math, svg')?.textContent ?? '').length)
    )).map(({ hit, vis }) => `${hit.adapter} <${vis!.localName} class="${String(vis!.className).slice(0, 40)}"> ${(vis!.textContent ?? '').replace(/\s+/g, ' ').slice(0, 80)}`);
    const claimed = (el: Element) => hits.some(({ hit }) => [hit.root, ...hit.companions].some(n => n instanceof Element && (n.contains(el) || el.contains(n))));
    const unclaimed = Array.from(document.querySelectorAll(MATHLIKE))
        .filter(el => !claimed(el) && !el.closest('.katex-mathml, mjx-assistive-mml, .MJX_Assistive_MathML, [aria-hidden="true"] math'))
        .filter(el => isVisible(el) || el.localName === 'script')
        .map(el => `${el.localName}.${String(el.className).slice(0, 40)}: ${(el.textContent ?? el.getAttribute('alt') ?? '').slice(0, 60)}`);
    const seen = new Map<Element, number>();
    for (const { vis } of hits) if (vis) seen.set(vis, (seen.get(vis) ?? 0) + 1);
    const blockMismatch: unknown[] = [];
    const junkHits: unknown[] = [];
    const byAdapter: Record<string, { n: number; exact: number; block: number }> = {};
    for (const { hit, vis } of hits) {
        const a = (byAdapter[hit.adapter] ??= { n: 0, exact: 0, block: 0 });
        a.n++;
        if (hit.fidelity === 'exact') a.exact++;
        if (hit.isBlock) a.block++;
        const j = junk(hit.latex);
        if (j) junkHits.push({ adapter: hit.adapter, why: j, latex: hit.latex.slice(0, 120) });
        if (!vis) continue;
        const { alone, container } = aloneOnLine(vis, allVis);
        if (alone !== hit.isBlock) {
            blockMismatch.push({ adapter: hit.adapter, isBlock: hit.isBlock, alone, container, latex: hit.latex.slice(0, 70), context: snippet(vis) });
        }
    }
    return {
        roots: matches.length,
        hits: hits.length,
        byAdapter,
        duplicates: [...seen.values()].filter(n => n > 1).length,
        oversizedCount: oversized.length,
        oversized: oversized.slice(0, 6),
        noVisible: hits.filter(h => !h.vis).length,
        nulls: nulls.slice(0, 8),
        nullCount: nulls.length,
        unclaimed: unclaimed.slice(0, 8),
        unclaimedCount: unclaimed.length,
        junk: junkHits.slice(0, 8),
        blockMismatchCount: blockMismatch.length,
        blockMismatch: blockMismatch.slice(0, 12),
    };
};
