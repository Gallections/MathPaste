import { describe, it, expect, beforeEach } from 'vitest';
import { findRoots, intersectingRoots } from './resolve';
import { katexAdapter } from './adapters/katex';
import { mathmlAdapter } from './adapters/mathml';
import { resetMathpasteGlobals, loadCopyAndWaitForListener, FakeDataTransfer, makeCopyEvent } from '../testHelpers/copyHarness';

// Performance regression budgets. jsdom is far slower than a browser, so the
// budgets are generous; they exist to catch quadratic behaviour (which blows
// them by an order of magnitude at these sizes), not to benchmark.

/** One MathJax 2 (HTML-CSS output) equation in a paragraph of prose, as MathJax 2 leaves it. */
const mj2 = (i: number) =>
    `<p>Text ${i} <span class="MathJax_Preview" style="color: inherit;"></span>`
    + `<span class="MathJax" id="MathJax-Element-${i}-Frame" tabindex="0"><nobr><span class="math" id="MathJax-Span-${i}">`
    + `<span><span class="mi">x</span></span></span></nobr></span>`
    + `<script type="math/tex" id="MathJax-Element-${i}">x_${i}</script> words words words</p>`;

/** One KaTeX equation in a paragraph of prose. */
const katex = (i: number) =>
    `<p>Text ${i} <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow>`
    + `<annotation encoding="application/x-tex">x_{${i}}</annotation></semantics></math></span>`
    + `<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">x</span></span></span></span> more</p>`;

function page(n: number, eq: (i: number) => string): string {
    return Array.from({ length: n }, (_, i) => eq(i)).join('');
}

function timed<T>(f: () => T): { ms: number; value: T } {
    const start = performance.now();
    const value = f();
    return { ms: performance.now() - start, value };
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('MathJax 2 discovery scales linearly', () => {
    const N = 2000;

    it(`a prose-only copy on a page with ${N} MathJax 2 equations stays under budget`, async () => {
        resetMathpasteGlobals();
        await loadCopyAndWaitForListener('math_paste_LaTex');
        document.body.innerHTML = page(N, mj2);
        // Select only the leading prose of the middle paragraph — no equation.
        const p = document.body.children[N / 2];
        const range = document.createRange();
        range.setStart(p.firstChild!, 0);
        range.setEnd(p.firstChild!, 4);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        const dt = new FakeDataTransfer();
        const event = makeCopyEvent(dt);
        const { ms } = timed(() => document.dispatchEvent(event));
        sel.removeAllRanges();
        expect(event.defaultPrevented).toBe(false); // nothing to convert → native copy
        expect(ms).toBeLessThan(1500);
    }, 60_000);

    // jsdom's own Range.cloneContents and Selection.toString are quadratic on
    // a page this size (a browser's are not), so this times MathPaste's part
    // of a select-all copy directly: Strategy 1 over the cloned selection,
    // and the live-page lookup Strategy 1.5 / pairing would do.
    it(`select-all over ${N} MathJax 2 equations converts every one under budget`, async () => {
        resetMathpasteGlobals();
        const { processHTML } = await loadCopyAndWaitForListener('math_paste_LaTex');
        document.body.innerHTML = page(N, mj2);
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const container = document.createElement('div');
        container.innerHTML = document.body.innerHTML; // what cloneContents yields
        const { ms: cloneMs, value: out } = timed(() =>
            processHTML(container, latex => ({ text: latex, degraded: [] }), [range]));
        expect(out.replaced).toBe(N);
        expect(out.text.match(/x_\d+/g)).toHaveLength(N);
        expect(cloneMs).toBeLessThan(2000);
        const { ms: liveMs, value: live } = timed(() => intersectingRoots([range]));
        expect(live).toHaveLength(N);
        expect(liveMs).toBeLessThan(2000);
    }, 60_000);

    it(`intersectingRoots over one paragraph of ${N} equations stays under budget`, () => {
        document.body.innerHTML = page(N, mj2);
        const range = document.createRange();
        range.selectNodeContents(document.body.children[7]);
        const { ms, value } = timed(() => intersectingRoots([range]));
        expect(value).toHaveLength(1);
        expect(value[0].companions).toHaveLength(2); // script + preview
        expect(ms).toBeLessThan(1000);
    }, 60_000);
});

describe('overlap resolution scales linearly', () => {
    const N = 3000;

    // The registry's KaTeX and MathML adapters only: overlap resolution is
    // what's under test, not jsdom's selector engine (every adapter's
    // selector over a page this size costs jsdom a fixed ~0.5 s).
    it(`findRoots over ${N} KaTeX roots (each with a nested MathML candidate) stays under budget`, () => {
        const adapters = [katexAdapter, mathmlAdapter];
        document.body.innerHTML = page(10, katex);
        findRoots(document, adapters); // warm up the selector engine
        document.body.innerHTML = page(N, katex);
        const { ms, value } = timed(() => findRoots(document, adapters));
        expect(value).toHaveLength(N);
        expect(value.every(m => m.adapter === katexAdapter)).toBe(true);
        expect(ms).toBeLessThan(400);
    }, 60_000);

    it(`findRoots over ${N} KaTeX roots with every registry adapter stays under budget`, () => {
        document.body.innerHTML = page(10, katex);
        findRoots(document); // warm up the selector engine
        document.body.innerHTML = page(N, katex);
        const { ms, value } = timed(() => findRoots(document));
        expect(value).toHaveLength(N);
        expect(ms).toBeLessThan(1300);
    }, 60_000);
});
