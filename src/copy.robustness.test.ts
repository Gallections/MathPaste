import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as harness from './testHelpers/copyHarness';
import type { CopyReport, MathHit } from './renderers/types';

// Final review: one equation's conversion failing (a converter overflowing
// the stack on pathological nesting, a throwing finalizer) must cost only
// that equation — counted unconverted and reported — never the whole copy.
// And a cloned MathJax 2 script on its own is converted and reported
// consistently in every format.

/** 5,000 nested groups: latexToTypst and latexToMathML overflow the stack on it. */
const DEEP = '{'.repeat(5000) + 'x' + '}'.repeat(5000);

const katexInline = (tex: string, visible = 'v') =>
    '<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>HIDDEN</mi></mrow>'
    + `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>`
    + `<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord">${visible}</span></span></span></span>`;

/** A MathJax 2 equation: no page MathML tree, so Word synthesizes one from the source. */
const mj2 = (id: number, tex: string, visible = 'v') =>
    `<span class="MathJax_Preview"></span><span class="MathJax" id="MathJax-Element-${id}-Frame"><span class="mi">${visible}</span></span>`
    + `<script type="math/tex" id="MathJax-Element-${id}">${tex}</script>`;

let reports: CopyReport[] = [];
const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);

beforeEach(() => {
    reports = [];
    window.addEventListener('mathpaste:copy-report', onReport);
});
afterEach(() => {
    window.removeEventListener('mathpaste:copy-report', onReport);
    vi.restoreAllMocks();
    harness.resetMathpasteGlobals();
});

/** Copies the whole body after loading copy.ts with `formatId`. */
async function copyAll(formatId: string, html: string) {
    const out = await harness.copyWith(formatId, html);
    return out;
}

/** A clone-and-select copy of only part of the body (`node`'s contents). */
async function copyNode(formatId: string, html: string, pick: () => Node) {
    harness.resetMathpasteGlobals();
    await harness.loadCopyAndWaitForListener(formatId);
    document.body.innerHTML = html;
    const range = document.createRange();
    range.selectNodeContents(pick());
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    const dt = new harness.FakeDataTransfer();
    const event = harness.makeCopyEvent(dt);
    document.dispatchEvent(event);
    sel.removeAllRanges();
    return { plain: dt.getData('text/plain'), html: dt.getData('text/html'), prevented: event.defaultPrevented };
}

describe('per-equation exception isolation', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it('Typst (Strategy 1): a stack-overflowing equation is unconverted and reported; the rest converts', async () => {
        const out = await copyAll('math_paste_Typst', `<p>${katexInline(DEEP, 'DEEPVIS')} and ${katexInline('y')}</p>`);
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('DEEPVIS and $y$');
        expect(out.plain).not.toContain('HIDDEN');
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatchObject({ formatId: 'math_paste_Typst', total: 2, exact: 1, unconverted: 1 });
    });

    it('Typst: when the only equation fails, the native copy stands and the failure is reported', async () => {
        const out = await copyAll('math_paste_Typst', `<p>${katexInline(DEEP)}</p>`);
        expect(out.prevented).toBe(false);
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatchObject({ total: 1, unconverted: 1 });
    });

    it('Typst (Strategy 1.5, live DOM): a failing equation is reported, the rest converts', async () => {
        // Selecting inside the visual layer clones no root: the live-DOM path runs.
        const out = await copyNode('math_paste_Typst',
            `<div id="w">${katexInline(DEEP)}${katexInline('y')}</div>`,
            () => document.getElementById('w')!.querySelectorAll('.katex-html')[0]);
        // Only the first (failing) equation intersects; nothing converts → fail open.
        expect(out.prevented).toBe(false);
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatchObject({ total: 1, unconverted: 1 });
    });

    it('Word (Strategy 1): a MathML build that overflows is unconverted and reported; the rest converts', async () => {
        const out = await copyAll('math_paste_Word', `<p>${mj2(1, DEEP, 'DEEPVIS')} and ${mj2(2, 'y')}</p>`);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('DEEPVIS');
        expect(out.html.match(/<math/g)).toHaveLength(1);
        expect(reports[0]).toMatchObject({ formatId: 'math_paste_Word', total: 2, exact: 1, unconverted: 1 });
    });

    it('Word (live DOM): a failing build is reported; nothing converted → native copy stands', async () => {
        const out = await copyNode('math_paste_Word', `<div id="w">${mj2(1, DEEP)}</div>`,
            () => document.querySelector('.mi')!);
        expect(out.prevented).toBe(false);
        expect(reports[0]).toMatchObject({ total: 1, unconverted: 1 });
    });

    it('a throwing finalizer fails only its equation (processHTML, processHTMLForWord, Markdown)', async () => {
        const mod = await harness.loadCopyAndWaitForListener('math_paste_LaTex');
        const finalize = (hit: MathHit | null) => {
            if (hit?.latex === 'boom') throw new Error('finalizer exploded');
            return hit;
        };
        const body = () => {
            const div = document.createElement('div');
            div.innerHTML = `${katexInline('boom', 'BOOMVIS')} ${katexInline('ok')}`;
            return div;
        };
        const fmt = (latex: string) => ({ text: `<${latex}>`, degraded: [] });

        const text = mod.processHTML(body(), fmt, [], finalize);
        expect(text.text).toBe('BOOMVIS <ok>');
        expect(text.results.map(r => r.hit === null)).toEqual([true, false]);

        const word = mod.processHTMLForWord(body(), [], finalize);
        expect(word.replaced).toBe(1);
        expect(word.results.map(r => r.hit === null)).toEqual([true, false]);

        const md = mod.markdownFromCloneWithReport(body(), [], finalize);
        expect(md.text).toBe('BOOMVIS $ok$');
        expect(md.results.map(r => r.hit === null)).toEqual([true, false]);
    });

    it('plain-text Word conversion keeps a failing equation as typed and reports it', async () => {
        const { processPlainTextForWord } = await harness.loadCopyAndWaitForListener('math_paste_Word');
        const out = processPlainTextForWord(`a $${DEEP}$ b $y$`);
        expect(out.text).toContain(`$${DEEP}$`);
        expect(out.html.match(/<math/g)).toHaveLength(1);
        expect(out.results.map(r => r.hit === null)).toEqual([true, false]);
    });
});

describe('a cloned MathJax 2 script on its own', () => {
    const SCRIPT_ONLY = '<script type="math/tex" id="MathJax-Element-1">x^2</script>';

    it('Markdown renders the hit it reports as exact', async () => {
        const out = await copyAll('math_paste_Markdown', SCRIPT_ONLY);
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('$x^2$');
        expect(reports[0]).toMatchObject({ total: 1, exact: 1, unconverted: 0 });
    });

    it('LaTeX writes the source and reports it exact', async () => {
        const out = await copyAll('math_paste_LaTex', SCRIPT_ONLY);
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('x^2');
        expect(reports[0]).toMatchObject({ total: 1, exact: 1 });
    });

    it('Word writes MathML and reports it exact', async () => {
        const out = await copyAll('math_paste_Word', SCRIPT_ONLY);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).not.toContain('math/tex');
        expect(reports[0]).toMatchObject({ total: 1, exact: 1 });
    });
});
