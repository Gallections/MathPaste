import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mathjaxAdapter } from './mathjax';
import { katexAdapter } from './katex';
import { wikipediaAdapter } from './wikipedia';
import { findRoots, extractHit } from '../resolve';
import {
    copyWith, resetMathpasteGlobals, loadCopyAndWaitForListener, FakeDataTransfer, makeCopyEvent,
} from '../../testHelpers/copyHarness';
import { htmlToElement, makeMjxDisplay } from '../../testHelpers/katexFixtures';
import type { CopyReport } from '../types';
import proofwiki from '../__fixtures__/proofwiki-mj4-chtml.html?raw';
import demoSvg from '../__fixtures__/mathjax-demo-mj4-svg.html?raw';
import jupyterbook from '../__fixtures__/jupyterbook-mj3.html?raw';
import openstax from '../__fixtures__/openstax-mj4-mml.html?raw';
import wikipedia from '../__fixtures__/wikipedia.html?raw';

// Fixtures, captured 2026-12-06 with headless Chromium (~9 s wait for MathJax):
// - proofwiki-mj4-chtml: https://proofwiki.org/wiki/Quadratic_Formula
//   (MathJax 4.1.3, TeX input, CHTML output; top-level mjx-math[data-latex]).
//   ProofWiki sets every formula inline (no `display` attribute), even the
//   indented <dd> one.
// - mathjax-demo-mj4-svg: https://mathjax.github.io/MathJax-demos-web/page/tex-svg.html
//   (MathJax 4.1.3, TeX input, SVG output; top-level svg g[data-latex]).
//   Stand-in for the LibreTexts page from the spec survey, which answered the
//   headless browser with a CloudFront 403. Speech enrichment is on, so there
//   is no mjx-assistive-mml; inline line-breaking splits one formula into
//   several <svg>s, each with a top g[data-latex] holding the full source.
// - jupyterbook-mj3: https://jupyterbook.org/en/stable/content/math.html
//   (MathJax 3.2.2, no data-latex).
// - openstax-mj4-mml: https://openstax.org/books/calculus-volume-1/pages/1-1-review-of-functions
//   (MathJax 4.1.0, MathML input — no TeX anywhere).
const PW_INLINE = 'a x^2 + b x + c = 0';
const PW_FORMULA = 'x = \\dfrac {-b \\pm \\sqrt {b^2 - 4 a c} } {2 a}';
const SVG_SOURCES = ['a \\ne 0', 'ax^2 + bx + c = 0', 'x = {-b \\pm \\sqrt{b^2-4ac} \\over 2a}.'];

beforeEach(() => {
    document.body.innerHTML = '';
});

function matches(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body);
}

describe('mathjaxAdapter metadata', () => {
    it('has the agreed id, priority, selector and duplicate selector', () => {
        expect(mathjaxAdapter.id).toBe('mathjax');
        expect(mathjaxAdapter.priority).toBe(60);
        expect(mathjaxAdapter.selector).toBe('mjx-container');
        expect(mathjaxAdapter.duplicateSelector).toBe('mjx-assistive-mml');
    });

    it('KaTeX no longer claims mjx-container', () => {
        expect(katexAdapter.selector).toBe('.katex-display, .katex');
        expect(katexAdapter.rootOf(makeMjxDisplay('x'))).toBeNull();
    });
});

describe('mathjaxAdapter.rootOf', () => {
    it('is the mjx-container itself', () => {
        const el = htmlToElement('<mjx-container><mjx-math><mjx-mi></mjx-mi></mjx-math></mjx-container>');
        expect(mathjaxAdapter.rootOf(el)).toBe(el);
    });
});

describe('ProofWiki (MathJax 4, CHTML)', () => {
    it('extracts the top-level mjx-math[data-latex] exactly, never a sub-expression', () => {
        const ms = matches(proofwiki);
        expect(ms).toHaveLength(2);
        expect(ms.every(m => m.adapter === mathjaxAdapter)).toBe(true);
        const hits = ms.map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual([PW_INLINE, PW_FORMULA]);
        expect(hits.every(h => h.fidelity === 'exact' && h.adapter === 'mathjax' && h.notes.length === 0)).toBe(true);
        // no `display` attribute anywhere on this page
        expect(hits.map(h => h.isBlock)).toEqual([false, false]);
    });

    it('mathml is the assistive <math> (MathJax\'s own tree), not a clone', () => {
        const ms = matches(proofwiki);
        for (const m of ms) {
            expect(extractHit(m)!.mathml).toBe(m.root.querySelector('mjx-assistive-mml > math'));
        }
    });

    it('the assistive <math> never makes a second root', () => {
        const ms = matches(proofwiki);
        expect(document.querySelectorAll('mjx-assistive-mml math').length).toBe(2);
        expect(ms).toHaveLength(document.querySelectorAll('mjx-container').length);
    });
});

describe('MathJax demo (MathJax 4, SVG)', () => {
    it('extracts the top-level svg g[data-latex] exactly, with display="true" as block', () => {
        const hits = matches(demoSvg).map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual(SVG_SOURCES);
        expect(hits.map(h => h.isBlock)).toEqual([false, false, true]);
        expect(hits.every(h => h.fidelity === 'exact' && h.adapter === 'mathjax')).toBe(true);
    });

    it('a line-broken formula (several <svg>s) yields its source once', () => {
        const ms = matches(demoSvg);
        expect(ms[1].root.querySelectorAll('svg').length).toBeGreaterThan(1);
        expect(extractHit(ms[1])!.latex).toBe(SVG_SOURCES[1]);
    });

    it('no assistive MathML (speech enrichment) → no mathml', () => {
        const hits = matches(demoSvg).map(m => extractHit(m)!);
        expect(hits.every(h => h.mathml === undefined)).toBe(true);
    });
});

describe('MathJax without TeX source (until Tasks 13/14)', () => {
    it('Jupyter Book (MathJax 3.2.2, no data-latex) → null for every container', () => {
        const ms = matches(jupyterbook);
        expect(ms).toHaveLength(2);
        expect(ms.every(m => m.adapter === mathjaxAdapter)).toBe(true);
        expect(ms.map(extractHit)).toEqual([null, null]);
    });

    it('OpenStax (MathJax 4, MathML input) → null for every container', () => {
        const ms = matches(openstax);
        expect(ms).toHaveLength(4);
        expect(ms.map(extractHit)).toEqual([null, null, null, null]);
    });

    it('never falls back to a visual rebuild (no katexHtmlToLatex junk)', () => {
        const el = htmlToElement('<mjx-container class="MathJax" display="true"><mjx-math>z</mjx-math></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toBeNull();
    });
});

describe('mathjaxAdapter.extract ladder', () => {
    it('TeX annotation wins, with its <math> as mathml', () => {
        const el = htmlToElement('<mjx-container display="true"><mjx-math data-latex="from-attr">x</mjx-math>'
            + '<mjx-assistive-mml><math><semantics><mi>x</mi><annotation encoding="application/x-tex"> from-ann </annotation></semantics></math></mjx-assistive-mml></mjx-container>');
        const hit = mathjaxAdapter.extract(el)!;
        expect(hit).toMatchObject({ root: el, companions: [], latex: 'from-ann', isBlock: true, fidelity: 'exact', adapter: 'mathjax', notes: [] });
        expect(hit.mathml).toBe(el.querySelector('math'));
    });

    it('data-latex is trimmed', () => {
        const el = htmlToElement('<mjx-container><mjx-math data-latex="  x^2 \n">x</mjx-math></mjx-container>');
        expect(mathjaxAdapter.extract(el)!.latex).toBe('x^2');
    });

    it('data-latex="" is treated as absent (Review Focus 4)', () => {
        const el = htmlToElement('<mjx-container><mjx-math data-latex=""><mjx-mi data-latex="x">x</mjx-mi></mjx-math></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toBeNull();
        const blank = htmlToElement('<mjx-container><svg><g data-latex="   "><g data-latex="y"></g></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(blank)).toBeNull();
    });

    it('a blank top-level in one <svg> does not hide a non-empty one in the next', () => {
        const el = htmlToElement('<mjx-container><svg><g data-latex=""></g></svg><svg><g data-latex="z"></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(el)!.latex).toBe('z');
    });

    it('empty annotation falls through to data-latex', () => {
        const el = htmlToElement('<mjx-container><mjx-math data-latex="q">q</mjx-math>'
            + '<mjx-assistive-mml><math><semantics><mi>q</mi><annotation encoding="application/x-tex"></annotation></semantics></math></mjx-assistive-mml></mjx-container>');
        expect(mathjaxAdapter.extract(el)!.latex).toBe('q');
    });

    it('does not rely on rootOf: works on a detached container', () => {
        const el = htmlToElement('<mjx-container><mjx-math data-latex="k">k</mjx-math></mjx-container>');
        el.remove();
        expect(mathjaxAdapter.extract(el)!.latex).toBe('k');
    });

    describe('isBlock', () => {
        const cases: [string, string, boolean][] = [
            ['display="true"', '<mjx-container display="true">', true],
            ['bare display attribute', '<mjx-container display>', true],
            ['display="false"', '<mjx-container display="false">', false],
            ['no display', '<mjx-container>', false],
        ];
        for (const [name, open, expected] of cases) {
            it(name, () => {
                const el = htmlToElement(`${open}<mjx-math data-latex="x">x</mjx-math></mjx-container>`);
                expect(mathjaxAdapter.extract(el)!.isBlock).toBe(expected);
            });
        }

        it('no display attribute but the TeX <math display="block"> → block', () => {
            const el = htmlToElement('<mjx-container><math display="block"><annotation encoding="application/x-tex">x</annotation></math></mjx-container>');
            expect(mathjaxAdapter.extract(el)!.isBlock).toBe(true);
        });
    });
});

describe('copy pipeline', () => {
    afterEach(() => {
        resetMathpasteGlobals();
    });

    it('ProofWiki LaTeX copy carries the exact sources and no MathJax internals', async () => {
        const out = await copyWith('math_paste_LaTex', proofwiki);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain(PW_INLINE);
        expect(out.plain.split(PW_FORMULA).length - 1).toBe(1);
        expect(out.plain).not.toContain('<math');
        expect(out.plain).not.toContain('mjx-');
    });

    it('ProofWiki Word copy uses MathJax\'s assistive <math> without the CHTML', async () => {
        const out = await copyWith('math_paste_Word', proofwiki);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).not.toContain('mjx-container');
        expect(out.html).not.toContain('mjx-c');
    });

    it('SVG demo LaTeX copy carries every source once', async () => {
        const out = await copyWith('math_paste_LaTex', demoSvg);
        expect(out.prevented).toBe(true);
        for (const s of SVG_SOURCES) expect(out.plain.split(s).length - 1).toBe(1);
    });

    it('SVG demo Word copy has MathML and no SVG', async () => {
        const out = await copyWith('math_paste_Word', demoSvg);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).not.toContain('<svg');
    });

    it('Jupyter Book: nothing converted → native copy stands, all counted unconverted', async () => {
        const reports: CopyReport[] = [];
        const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);
        window.addEventListener('mathpaste:copy-report', onReport);
        try {
            const out = await copyWith('math_paste_LaTex', jupyterbook);
            expect(out.prevented).toBe(false);
            expect(reports).toHaveLength(1);
            expect(reports[0]).toMatchObject({ total: 2, exact: 0, approx: 0, unconverted: 2 });
        } finally {
            window.removeEventListener('mathpaste:copy-report', onReport);
        }
    });

    // Carried from Task 9's review: in the clone, the lone visible
    // mjx-container has no Wikipedia sibling, so the mathjax adapter claims it
    // (and finds no TeX); the live page's Wikipedia hit must still be borrowed.
    for (const format of ['math_paste_LaTex', 'math_paste_Markdown']) {
        it(`Wikipedia: a selection of ONLY the visible mjx-container gives the data-mw source (${format})`, async () => {
            resetMathpasteGlobals();
            await loadCopyAndWaitForListener(format);
            document.body.innerHTML = wikipedia;
            const all = document.querySelectorAll('mjx-container');
            const visible = all[all.length - 1];
            const live = findRoots(document.body).find(m => m.companions.includes(visible))!;
            expect(live.adapter).toBe(wikipediaAdapter);
            const expected = extractHit(live)!.latex;

            const range = document.createRange();
            range.selectNode(visible);
            const sel = window.getSelection()!;
            sel.removeAllRanges();
            sel.addRange(range);
            const dt = new FakeDataTransfer();
            const event = makeCopyEvent(dt);
            document.dispatchEvent(event);
            sel.removeAllRanges();

            expect(event.defaultPrevented).toBe(true);
            expect(dt.getData('text/plain')).toContain(expected);
            expect(dt.getData('text/plain')).not.toContain('MJX-');
        });
    }
});
