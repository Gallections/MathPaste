import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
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
// Converted (approx) from the assistive MathML of the two no-TeX fixtures.
const JB_INLINE = 'this_{is}^{inline}';
const JB_DISPLAY = '\\int_{0}^{\\infty}\\frac{x^{3}}{e^{x}-1}\\,dx=\\frac{\\pi^{4}}{15}';
const OPENSTAX = ['f(x)=x^{2}', 'f(x)=\\sqrt{x},', '\\mathbb{R},', '\\{x|x\\:\\text{has some property}\\}.'];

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

describe('MathJax without TeX source → approx from the assistive MathML (Task 13)', () => {
    it('Jupyter Book (MathJax 3.2.2, no data-latex) → approx for every container', () => {
        const ms = matches(jupyterbook);
        expect(ms).toHaveLength(2);
        expect(ms.every(m => m.adapter === mathjaxAdapter)).toBe(true);
        const hits = ms.map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual([JB_INLINE, JB_DISPLAY]);
        expect(hits.map(h => h.isBlock)).toEqual([false, true]);
        expect(hits.every(h => h.fidelity === 'approx' && h.adapter === 'mathjax')).toBe(true);
        expect(hits.every(h => h.notes.join('|') === 'converted from MathML')).toBe(true);
    });

    it('OpenStax (MathJax 4, MathML input) → approx for every container, mathml = MathJax\'s assistive <math>', () => {
        const ms = matches(openstax);
        expect(ms).toHaveLength(4);
        const hits = ms.map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual(OPENSTAX);
        expect(hits.map(h => h.isBlock)).toEqual([false, false, false, true]);
        hits.forEach((h, i) => {
            expect(h).toMatchObject({ fidelity: 'approx', adapter: 'mathjax', notes: ['converted from MathML'] });
            expect(h.mathml).toBe(ms[i].root.querySelector('mjx-assistive-mml > math'));
        });
    });

    it('the converter reads only the semantics tree, never the annotation-xml (OpenStax)', () => {
        const ms = matches(openstax);
        expect(ms[2].root.querySelector('annotation-xml')).not.toBeNull();
        expect(extractHit(ms[2])!.latex).toBe('\\mathbb{R},');
    });

    it('one note per degraded element', () => {
        const el = htmlToElement('<mjx-container><mjx-math>x</mjx-math><mjx-assistive-mml><math>'
            + '<menclose notation="box"><mi>x</mi></menclose><mo>+</mo><merror><mi>y</mi></merror><menclose><mi>z</mi></menclose>'
            + '</math></mjx-assistive-mml></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toMatchObject({
            latex: 'x+yz',
            fidelity: 'approx',
            notes: ['converted from MathML', 'uses unsupported MathML `menclose`', 'uses unsupported MathML `merror`'],
        });
    });

    it('exact steps still win over the converter', () => {
        const el = htmlToElement('<mjx-container><mjx-math data-latex="x^2">x</mjx-math>'
            + '<mjx-assistive-mml><math><msup><mi>x</mi><mn>2</mn></msup></math></mjx-assistive-mml></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toMatchObject({ latex: 'x^2', fidelity: 'exact', notes: [] });
    });

    it('an assistive <math> that converts to nothing → null', () => {
        const el = htmlToElement('<mjx-container><mjx-math></mjx-math><mjx-assistive-mml><math><mo>⁡</mo></math></mjx-assistive-mml></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toBeNull();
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
        const blank = htmlToElement('<mjx-container><svg><g data-mml-node="math" data-latex="   "><g data-mml-node="math" data-latex="y"></g></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(blank)).toBeNull();
    });

    it('a blank top-level in one <svg> does not hide a non-empty one in the next', () => {
        const el = htmlToElement('<mjx-container><svg><g data-mml-node="math" data-latex=""></g></svg><svg><g data-mml-node="math" data-latex="z"></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(el)!.latex).toBe('z');
    });

    it('SVG: only a g[data-mml-node="math"] is a top level — an inner node\'s sub-expression never is (Task 11 review)', () => {
        // A sub-expression <g> with no math-node ancestor (e.g. the math node lacks data-latex).
        const el = htmlToElement('<mjx-container><svg><g data-mml-node="math"><g data-mml-node="mi" data-latex="a">'
            + '</g></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(el)).toBeNull();
        const ok = htmlToElement('<mjx-container><svg><g data-mml-node="math" data-latex="a+b"><g data-mml-node="mi" data-latex="a"></g></g></svg></mjx-container>');
        expect(mathjaxAdapter.extract(ok)!.latex).toBe('a+b');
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

    /** Copies `html` in `format`, returning the clipboard output and the one copy report. */
    async function copyWithReport(format: string, html: string) {
        const reports: CopyReport[] = [];
        const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);
        window.addEventListener('mathpaste:copy-report', onReport);
        try {
            const out = await copyWith(format, html);
            expect(reports).toHaveLength(1);
            return { out, report: reports[0] };
        } finally {
            window.removeEventListener('mathpaste:copy-report', onReport);
        }
    }

    it('Jupyter Book LaTeX copy: both equations converted, counted approx with the converter note', async () => {
        const { out, report } = await copyWithReport('math_paste_LaTex', jupyterbook);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain(JB_INLINE);
        expect(out.plain.split(JB_DISPLAY).length - 1).toBe(1);
        expect(out.plain).not.toContain('mjx-');
        expect(report).toMatchObject({ total: 2, exact: 0, approx: 2, unconverted: 0, notes: ['converted from MathML'] });
    });

    it('Jupyter Book Markdown copy (Task 11 review): the display equation is no longer dropped', async () => {
        const { out, report } = await copyWithReport('math_paste_Markdown', jupyterbook);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain(`$${JB_INLINE}$`);
        expect(out.plain).toContain(`$$${JB_DISPLAY}$$`);
        expect(out.plain).not.toContain('MJX-');
        expect(out.plain).not.toContain('mjx-');
        expect(report).toMatchObject({ total: 2, approx: 2, unconverted: 0 });
    });

    it('OpenStax LaTeX copy: every equation converted, approx', async () => {
        const { out, report } = await copyWithReport('math_paste_LaTex', openstax);
        expect(out.prevented).toBe(true);
        for (const s of OPENSTAX) expect(out.plain).toContain(s);
        expect(report).toMatchObject({ total: 4, exact: 0, approx: 4, unconverted: 0, notes: ['converted from MathML'] });
    });

    it('OpenStax Word copy uses the assistive <math> and the Word report counts it exact (R4)', async () => {
        const { out, report } = await copyWithReport('math_paste_Word', openstax);
        expect(out.prevented).toBe(true);
        expect(out.html.split('<math').length - 1).toBe(4);
        expect(out.html).toContain('has some property');
        expect(out.html).not.toContain('mjx-container');
        expect(out.html).not.toContain('mjx-c');
        expect(report).toMatchObject({ formatId: 'math_paste_Word', total: 4, exact: 4, approx: 0, unconverted: 0, notes: [] });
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

describe('MathJax 3 bridge → exact TeX (Task 14)', () => {
    // The page's TeX for the two Jupyter Book equations (MathJax 3.2.2 keeps it
    // only on its MathItems, read through the MAIN-world bridge).
    const JB_TEX = ['this_{is}^{inline}', '\\int_0^\\infty \\frac{x^3}{e^x-1}\\,dx = \\frac{\\pi^4}{15}'];
    type FakeItem = { typesetRoot: Element; math: string; display: boolean; inputJax: { name: string } };
    type MathJaxWindow = { MathJax?: unknown };
    let items: () => FakeItem[] = () => [];

    beforeAll(async () => {
        await import('../../mathjaxBridge');
    });

    beforeEach(() => {
        // A getter, so the items always point at the containers currently in the DOM.
        (window as unknown as MathJaxWindow).MathJax = {
            startup: { document: { get math() { return items(); } } },
            config: {},
        };
    });

    afterEach(() => {
        Reflect.deleteProperty(window, 'MathJax');
        items = () => [];
    });

    /** TeX items for every mjx-container in the document, sources padded with whitespace. */
    function texItems(sources: string[], inputJax = 'TeX'): () => FakeItem[] {
        return () => Array.from(document.querySelectorAll('mjx-container')).map((typesetRoot, i) => ({
            typesetRoot,
            math: ` ${sources[i]}\n`,
            display: typesetRoot.getAttribute('display') === 'true',
            inputJax: { name: inputJax },
        }));
    }

    it('Jupyter Book: exact TeX (trimmed) from the bridge, assistive <math> kept as mathml', () => {
        items = texItems(JB_TEX);
        const ms = matches(jupyterbook);
        const hits = ms.map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual(JB_TEX);
        expect(hits.map(h => h.isBlock)).toEqual([false, true]);
        hits.forEach((h, i) => {
            expect(h).toMatchObject({ fidelity: 'exact', adapter: 'mathjax', notes: [] });
            expect(h.mathml).toBe(ms[i].root.querySelector('mjx-assistive-mml math'));
        });
        expect(document.querySelector('[data-mathpaste-tex]')).toBeNull();
    });

    it('isBlock comes from the MathItem\'s display flag', () => {
        const el = htmlToElement('<mjx-container><mjx-math>x</mjx-math></mjx-container>');
        document.body.appendChild(el);
        items = () => [{ typesetRoot: el, math: 'x', display: true, inputJax: { name: 'TeX' } }];
        expect(mathjaxAdapter.extract(el)).toMatchObject({ latex: 'x', isBlock: true, fidelity: 'exact' });
        expect(el.hasAttribute('data-mathpaste-tex')).toBe(false);
    });

    it('no assistive MathML → no mathml on the bridge hit', () => {
        const el = htmlToElement('<mjx-container><mjx-math>x</mjx-math></mjx-container>');
        document.body.appendChild(el);
        items = () => [{ typesetRoot: el, math: 'x', display: false, inputJax: { name: 'TeX' } }];
        expect(mathjaxAdapter.extract(el)!.mathml).toBeUndefined();
    });

    it('MathML input (OpenStax) → the bridge declines, approx from the converter', () => {
        items = texItems(['a', 'b', 'c', 'd'], 'MathML');
        const hits = matches(openstax).map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual(OPENSTAX);
        expect(hits.every(h => h.fidelity === 'approx')).toBe(true);
    });

    it('whitespace-only TeX → falls through to the converter', () => {
        items = texItems(['  ', ' ']);
        const hits = matches(jupyterbook).map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual([JB_INLINE, JB_DISPLAY]);
        expect(hits.every(h => h.fidelity === 'approx')).toBe(true);
    });

    it('a TeX annotation and data-latex still win over the bridge', () => {
        const ann = htmlToElement('<mjx-container><mjx-assistive-mml><math><semantics><mi>x</mi>'
            + '<annotation encoding="application/x-tex">ann</annotation></semantics></math></mjx-assistive-mml></mjx-container>');
        const dl = htmlToElement('<mjx-container><mjx-math data-latex="dl">x</mjx-math></mjx-container>');
        document.body.append(ann, dl);
        items = () => [ann, dl].map(typesetRoot => ({ typesetRoot, math: 'bridge', display: false, inputJax: { name: 'TeX' } }));
        expect(mathjaxAdapter.extract(ann)!.latex).toBe('ann');
        expect(mathjaxAdapter.extract(dl)!.latex).toBe('dl');
    });

    describe('copy pipeline', () => {
        afterEach(() => {
            resetMathpasteGlobals();
        });

        it('Jupyter Book LaTeX copy: both equations exact, nothing approximated', async () => {
            items = texItems(JB_TEX);
            const reports: CopyReport[] = [];
            const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);
            window.addEventListener('mathpaste:copy-report', onReport);
            try {
                const out = await copyWith('math_paste_LaTex', jupyterbook);
                expect(out.prevented).toBe(true);
                expect(out.plain).toContain(`$${JB_TEX[0]}$`);
                expect(out.plain.split(JB_TEX[1]).length - 1).toBe(1);
                expect(out.plain).not.toContain(JB_DISPLAY);
                expect(reports).toHaveLength(1);
                expect(reports[0]).toMatchObject({ total: 2, exact: 2, approx: 0, unconverted: 0 });
                expect(document.querySelector('[data-mathpaste-tex]')).toBeNull();
            } finally {
                window.removeEventListener('mathpaste:copy-report', onReport);
            }
        });

        it('a copy over N MathJax containers walks the math list once', async () => {
            const N = 30;
            const html = Array.from({ length: N }, (_, i) =>
                `<p>t${i} <mjx-container><mjx-math>x${i}</mjx-math></mjx-container></p>`).join('');
            const list = {
                walks: 0,
                *[Symbol.iterator]() {
                    list.walks++;
                    yield* Array.from(document.querySelectorAll('mjx-container')).map((typesetRoot, i) => (
                        { typesetRoot, math: `y_{${i}}`, display: false, inputJax: { name: 'TeX' } }));
                },
            };
            (window as unknown as MathJaxWindow).MathJax = { startup: { document: { math: list } }, config: {} };
            const out = await copyWith('math_paste_LaTex', html);
            expect(out.prevented).toBe(true);
            for (let i = 0; i < N; i++) expect(out.plain).toContain(`t${i} y_{${i}}`);
            expect(list.walks).toBe(1);
        });

        it("Jupyter Book Word copy: MathJax's assistive <math>, both equations exact", async () => {
            items = texItems(JB_TEX);
            const reports: CopyReport[] = [];
            const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);
            window.addEventListener('mathpaste:copy-report', onReport);
            try {
                const out = await copyWith('math_paste_Word', jupyterbook);
                expect(out.prevented).toBe(true);
                expect(out.html).toContain('<math');
                expect(out.html).not.toContain('mjx-container');
                expect(reports[0]).toMatchObject({ total: 2, exact: 2, approx: 0, unconverted: 0 });
            } finally {
                window.removeEventListener('mathpaste:copy-report', onReport);
            }
        });
    });
});
