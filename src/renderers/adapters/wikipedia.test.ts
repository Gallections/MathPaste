import { describe, it, expect, beforeEach } from 'vitest';
import { wikipediaAdapter } from './wikipedia';
import { findRoots, extractHit } from '../resolve';
import { copyWith } from '../../testHelpers/copyHarness';
import fixture from '../__fixtures__/wikipedia.html?raw';
import noJsFixture from '../__fixtures__/wikipedia-nojs.html?raw';

// Captured 2026-12-06 from https://en.wikipedia.org/wiki/Quadratic_formula
// (MathJax 4 SVG output). `wikipedia-nojs.html` was captured from the same
// page with JavaScript disabled (no MathJax, `<math data-mw>` shown as served).
const INLINE = '\\textstyle ax^2 + bx + c = 0';
const DISPLAY = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a},';
const FORMULAS = 8; // 7 inline + 1 display in the captured paragraphs

beforeEach(() => {
    document.body.innerHTML = '';
});

function matches(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body).filter(m => m.adapter === wikipediaAdapter);
}

describe('wikipediaAdapter metadata', () => {
    it('has the agreed id, priority and selector', () => {
        expect(wikipediaAdapter.id).toBe('wikipedia');
        expect(wikipediaAdapter.priority).toBe(100);
        expect(wikipediaAdapter.selector).toBe('math[data-mw], mjx-container');
    });
});

describe('Wikipedia fixture (MathJax rendered)', () => {
    it('inline and display extract the exact data-mw source', () => {
        const hits = matches(fixture).map(m => extractHit(m)!);
        expect(hits).toHaveLength(FORMULAS);
        expect(hits[0]).toMatchObject({ latex: INLINE, isBlock: false, fidelity: 'exact', adapter: 'wikipedia', notes: [] });
        expect(hits[FORMULAS - 1]).toMatchObject({ latex: DISPLAY, isBlock: true, fidelity: 'exact', adapter: 'wikipedia' });
        expect(hits.slice(1, -1).every(h => !h.isBlock)).toBe(true);
    });

    it('root is the hidden a11y wrapper; the visible mjx-container is its companion; mathml is the page <math>', () => {
        const ms = matches(fixture);
        for (const m of ms) {
            expect(m.root.classList.contains('mwe-math-mathml-a11y')).toBe(true);
            expect(m.companions).toHaveLength(1);
            expect((m.companions[0] as Element).localName).toBe('mjx-container');
            expect(extractHit(m)!.mathml).toBe(m.root.querySelector('math'));
        }
    });

    it('one root per formula although <math> and mjx-container both match (Review Focus 2)', () => {
        document.body.innerHTML = fixture;
        expect(document.querySelectorAll('math[data-mw]').length).toBe(FORMULAS);
        expect(document.querySelectorAll('mjx-container').length).toBe(FORMULAS);
        const all = findRoots(document.body);
        expect(all).toHaveLength(FORMULAS);
        expect(all.every(m => m.adapter === wikipediaAdapter)).toBe(true);
        expect(new Set(all.map(m => m.root)).size).toBe(FORMULAS);
    });

    it('selecting only the visible mjx-container resolves to the Wikipedia hit', () => {
        document.body.innerHTML = fixture;
        const visible = document.querySelectorAll('mjx-container')[FORMULAS - 1];
        const frag = document.createDocumentFragment();
        frag.append(visible.cloneNode(true));
        const live = findRoots(visible.parentElement!).filter(m => m.companions.includes(visible) || m.root === visible);
        expect(live).toHaveLength(1);
        expect(live[0].adapter).toBe(wikipediaAdapter);
        expect(extractHit(live[0])!.latex).toBe(DISPLAY);
        // rootOf maps the visible node to the same root as the hidden math
        expect(wikipediaAdapter.rootOf(visible)).toBe(live[0].root);
        expect(wikipediaAdapter.rootOf(visible.querySelector('svg')!)).toBe(live[0].root);
    });

    it('extract works on the root, the <math> or the mjx-container alone', () => {
        document.body.innerHTML = fixture;
        const math = document.querySelector('math.mwe-math-element-block')!;
        const root = math.closest('.mwe-math-mathml-a11y')!;
        for (const el of [root, math, root.nextElementSibling!]) {
            expect(wikipediaAdapter.extract(el)).toMatchObject({ latex: DISPLAY, isBlock: true, root });
        }
    });

    it('a mjx-container without a Wikipedia sibling is left to other adapters', () => {
        document.body.innerHTML = '<p><mjx-container class="MathJax"><svg></svg></mjx-container></p>';
        expect(wikipediaAdapter.rootOf(document.querySelector('mjx-container')!)).toBeNull();
        expect(findRoots(document.body).filter(m => m.adapter === wikipediaAdapter)).toEqual([]);
    });
});

describe('Wikipedia fixture without MathJax (JavaScript disabled)', () => {
    it('yields exactly one exact root per formula: the bare <math>', () => {
        const ms = matches(noJsFixture);
        expect(ms).toHaveLength(FORMULAS);
        expect(findRoots(document.body)).toHaveLength(FORMULAS);
        for (const m of ms) {
            expect(m.root.localName).toBe('math');
            expect(m.companions).toEqual([]);
        }
        const hits = ms.map(m => extractHit(m)!);
        expect(hits[0]).toMatchObject({ latex: INLINE, isBlock: false, fidelity: 'exact' });
        expect(hits[FORMULAS - 1]).toMatchObject({ latex: DISPLAY, isBlock: true });
        expect(hits[0].mathml).toBe(ms[0].root);
    });

    it('a fallback <img> next to the math (synthetic) does not add a root', () => {
        // Synthetic: this capture had no mwe-math-fallback-image-* element.
        const html = '<span><math class="mwe-math-element mwe-math-element-inline" data-mw=\'{"name":"math","attrs":{},"body":{"extsrc":"x^2"}}\'><mi>x</mi></math>'
            + '<img class="mwe-math-fallback-image-inline" alt="x^2" src="data:,"></span>';
        const ms = matches(html);
        expect(ms).toHaveLength(1);
        expect(extractHit(ms[0])!.latex).toBe('x^2');
    });
});

describe('bad data-mw never throws (Review Focus 4)', () => {
    const wrap = (attr: string, inner = '<mi>x</mi>') =>
        `<span class="mwe-math-mathml-a11y"><math class="mwe-math-element-inline" ${attr}>${inner}</math></span><mjx-container><svg></svg></mjx-container>`;

    it.each([
        ['invalid JSON', `data-mw="{not json"`],
        ['JSON null', `data-mw="null"`],
        ['no body', `data-mw='{"name":"math"}'`],
        ['missing extsrc', `data-mw='{"body":{}}'`],
        ['non-string extsrc', `data-mw='{"body":{"extsrc":5}}'`],
        ['blank extsrc', `data-mw='{"body":{"extsrc":"  \\n "}}'`],
        ['empty attribute', `data-mw=""`],
    ])('%s → no throw; a MathML tree without TeX converts approx (Task 13)', (_n, attr) => {
        const ms = matches(wrap(attr));
        expect(ms).toHaveLength(1);
        expect(() => extractHit(ms[0])).not.toThrow();
        const hit = wikipediaAdapter.extract(ms[0].root)!;
        expect(hit).toMatchObject({ latex: 'x', root: ms[0].root, companions: [], fidelity: 'approx', notes: ['converted from MathML'] });
        expect(hit.mathml).toBe(ms[0].root.querySelector('math'));
    });

    it('bad data-mw and an empty <math> → null', () => {
        const ms = matches(wrap('data-mw="{not json"', ''));
        expect(wikipediaAdapter.extract(ms[0].root)).toBeNull();
    });

    it('the real fixture with every data-mw broken → approx from its MathML', () => {
        document.body.innerHTML = fixture;
        for (const m of Array.from(document.querySelectorAll('math[data-mw]'))) m.setAttribute('data-mw', '{broken');
        const hits = findRoots(document.body).map(m => extractHit(m)!);
        expect(hits).toHaveLength(FORMULAS);
        expect(hits.every(h => h.fidelity === 'approx' && h.notes[0] === 'converted from MathML')).toBe(true);
        expect(hits.map(h => h.latex)).toContain('x=\\frac{-b\\pm\\sqrt{b^{2}-4ac}}{2a},');
    });

    it('falls back to the MathML adapter (annotation) and keeps our root', () => {
        const ms = matches(wrap('data-mw="{not json"', '<semantics><mi>x</mi><annotation encoding="application/x-tex">y^2</annotation></semantics>'));
        const hit = wikipediaAdapter.extract(ms[0].root)!;
        expect(hit).toMatchObject({ latex: 'y^2', root: ms[0].root, fidelity: 'exact' });
        expect(hit.mathml).toBe(ms[0].root.querySelector('math'));
    });
});

describe('copy pipeline', () => {
    it('LaTeX copy contains every exact source once and no SVG/MathML leak', async () => {
        const out = await copyWith('math_paste_LaTex', fixture);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain('\\frac{-b');
        expect(out.plain).toContain(INLINE);
        expect(out.plain.split(DISPLAY).length - 1).toBe(1);
        expect(out.plain).not.toContain('MJX-');
        expect(out.plain).not.toContain('<math');
    });

    it('LaTeX copy of the no-JS page gives the same sources', async () => {
        const out = await copyWith('math_paste_LaTex', noJsFixture);
        expect(out.plain).toContain(INLINE);
        expect(out.plain).toContain(DISPLAY);
    });

    it('Word copy uses the page <math> (exact), without the SVG', async () => {
        const out = await copyWith('math_paste_Word', fixture);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).toContain('frac');
        expect(out.html).not.toContain('mjx-container');
        expect(out.html).not.toContain('MJX-');
    });
});
