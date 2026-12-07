import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { katexAdapter } from './katex';
import { findRoots, extractHit } from '../resolve';
import { katexHtmlToLatex } from '../../katexHtmlToLatex';
import {
    makeKatexDisplay, makeKatexInline, makeChatGptStyleBlock, makeMjxDisplay,
    KATEX_HTML_ONLY_FRAC, htmlToElement,
} from '../../testHelpers/katexFixtures';

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('katexAdapter metadata', () => {
    it('has the agreed id, priority and selector', () => {
        expect(katexAdapter.id).toBe('katex');
        expect(katexAdapter.priority).toBe(70);
        expect(katexAdapter.selector).toBe('.katex-display, .katex, mjx-container');
    });
});

describe('katexAdapter.rootOf', () => {
    it('returns the outermost matching ancestor-or-self', () => {
        const el = makeKatexDisplay('x');
        const inner = el.querySelector('.katex')!;
        expect(katexAdapter.rootOf(inner)).toBe(el);
        expect(katexAdapter.rootOf(el)).toBe(el);
        expect(katexAdapter.rootOf(el.querySelector('annotation')!)).toBe(el);
    });

    it('returns the element itself for a bare .katex / mjx-container', () => {
        const k = makeKatexInline('x');
        const m = makeMjxDisplay('x');
        expect(katexAdapter.rootOf(k)).toBe(k);
        expect(katexAdapter.rootOf(m)).toBe(m);
    });

    it('returns null for an element outside any KaTeX container', () => {
        const p = document.createElement('p');
        expect(katexAdapter.rootOf(p)).toBeNull();
    });

    it('walks past non-matching wrappers to the outermost container', () => {
        const outer = htmlToElement('<span class="katex-display"><span class="wrap"><span class="katex"></span></span></span>');
        expect(katexAdapter.rootOf(outer.querySelector('.katex')!)).toBe(outer);
    });
});

describe('katexAdapter.extract', () => {
    it('annotation present → exact hit with the annotation\'s <math> as mathml', () => {
        const el = makeKatexDisplay('  \\frac{a}{b}  ');
        const hit = katexAdapter.extract(el)!;
        expect(hit).toMatchObject({
            root: el, companions: [], latex: '\\frac{a}{b}', isBlock: true,
            fidelity: 'exact', adapter: 'katex', notes: [],
        });
        expect(hit.mathml).toBe(el.querySelector('math'));
    });

    it('works on a non-root element (does not rely on rootOf)', () => {
        const el = makeKatexDisplay('x');
        const inner = el.querySelector('.katex')!;
        const hit = katexAdapter.extract(inner)!;
        expect(hit.root).toBe(inner);
        expect(hit.latex).toBe('x');
    });

    it('exact hit without a <math> ancestor has no mathml', () => {
        const el = htmlToElement('<span class="katex"><annotation encoding="application/x-tex">y</annotation></span>');
        const hit = katexAdapter.extract(el)!;
        expect(hit.fidelity).toBe('exact');
        expect(hit.mathml).toBeUndefined();
    });

    it('HTML-only → approx reconstruction with the agreed note', () => {
        const el = htmlToElement(`<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`);
        const hit = katexAdapter.extract(el)!;
        expect(hit).toMatchObject({
            root: el, companions: [], fidelity: 'approx', adapter: 'katex', isBlock: true,
            notes: ['reconstructed from rendered layout'],
        });
        expect(hit.latex).toBe(katexHtmlToLatex(el).trim());
        expect(hit.latex).toContain('\\frac');
        expect(hit.mathml).toBeUndefined();
    });

    it('empty annotation → falls back to reconstruction', () => {
        const el = htmlToElement(
            `<span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">  </annotation></math></span>` +
            KATEX_HTML_ONLY_FRAC.replace('<span class="katex">', ''),
        );
        const hit = katexAdapter.extract(el)!;
        expect(hit.fidelity).toBe('approx');
        expect(hit.latex).toContain('\\frac');
    });

    it('nothing usable → null', () => {
        const el = document.createElement('span');
        el.className = 'katex-display';
        expect(katexAdapter.extract(el)).toBeNull();
        expect(katexAdapter.extract(makeKatexDisplay(''))).toBeNull();
    });

    it('uses the first TeX annotation, ignoring other encodings', () => {
        const el = htmlToElement(
            '<span class="katex"><math><semantics><mi>x</mi>' +
            '<annotation encoding="text/plain">plain</annotation>' +
            '<annotation encoding="application/x-tex">tex</annotation></semantics></math></span>',
        );
        expect(katexAdapter.extract(el)!.latex).toBe('tex');
    });

    // Block-detection rules (formerly domUtils.computeIsBlock, now internal to the adapter).
    describe('isBlock for every block signal', () => {
        const cases: [string, () => HTMLElement, boolean][] = [
            ['.katex-display', () => makeKatexDisplay('x'), true],
            ['mjx-container[display]', () => makeMjxDisplay('x'), true],
            ['.katex > math[display="block"]', () => makeChatGptStyleBlock('x'), true],
            ['inline .katex', () => makeKatexInline('x'), false],
            ['mjx-container without display', () => htmlToElement(
                '<mjx-container><math><annotation encoding="application/x-tex">x</annotation></math></mjx-container>'), false],
            ['mjx-container without display but math[display="block"]', () => htmlToElement(
                '<mjx-container><math display="block"><annotation encoding="application/x-tex">x</annotation></math></mjx-container>'), true],
        ];
        for (const [name, make, expected] of cases) {
            it(name, () => {
                expect(katexAdapter.extract(make())!.isBlock).toBe(expected);
            });
        }
    });
});

// ─── Parity with today's copy.ts pipeline ─────────────────────────────────
// The fixtures below mirror pipeline.regression.test.ts. For each one the
// adapter must yield exactly what copy.ts's processHTML / processHTMLForWord
// produce today, so Task 4 can switch over with zero snapshot changes.

const mathml = (tex: string, shown: string, display?: string) =>
    `<span class="katex-mathml"><math${display ? ` display="${display}"` : ''}><semantics><mrow><mi>${shown}</mi></mrow>` +
    `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>`;

const PARITY_FIXTURES: Record<string, string> = {
    katexDisplay: `<span class="katex-display"><span class="katex">${mathml('\\frac{a}{b}+x^2', 'ab', 'block')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">ab</span></span></span></span></span>`,
    katexInline: `<span class="katex">${mathml('E=mc^2', 'E')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">E</span></span></span></span>`,
    chatgptStyle: '<span class="katex"><math display="block"><semantics><mrow><mi>y</mi></mrow><annotation encoding="application/x-tex">\\sum_{i=1}^n i</annotation></semantics></math></span>',
    katexHtmlOnly: `<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`,
    mathjaxDisplayTex: '<mjx-container class="MathJax" display="true"><mjx-math>x</mjx-math><mjx-assistive-mml><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\int_0^1 x\\,dx</annotation></semantics></math></mjx-assistive-mml></mjx-container>',
    mathjaxNoAnnotation: '<mjx-container class="MathJax" display="true"><mjx-math>z</mjx-math></mjx-container>',
    proseMixed: `<p>Given <span class="katex">${mathml('a^2', 'a')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">a</span></span></span></span> we get:</p>` +
        `<span class="katex-display"><span class="katex">${mathml('a^2+b^2=c^2', 'abc', 'block')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">abc</span></span></span></span></span><p>Done.</p>`,
};

describe('parity with copy.ts', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    async function loadCopy() {
        vi.resetModules();
        vi.stubGlobal('chrome', {
            storage: {
                local: { get: vi.fn(() => Promise.resolve({})), set: vi.fn(() => Promise.resolve()) },
                onChanged: { addListener: vi.fn() },
            },
        });
        return import('../../copy');
    }

    for (const [name, html] of Object.entries(PARITY_FIXTURES)) {
        it(`${name}: latex/isBlock match processHTML`, async () => {
            const { processHTML } = await loadCopy();
            const body = document.createElement('div');
            body.innerHTML = html;
            const sentinel = (latex: string, isBlock: boolean) => `[[${isBlock ? 'B' : 'I'}:${latex}]]`;
            const expected = processHTML(body, sentinel).text.match(/\[\[[BI]:[\s\S]*?\]\]/g) ?? [];
            const actual = findRoots(body)
                .map(extractHit)
                .filter(h => h !== null)
                .map(h => sentinel(h!.latex, h!.isBlock));
            expect(actual).toEqual(expected);
        });

        it(`${name}: mathml tree matches processHTMLForWord's choice`, async () => {
            const { processHTMLForWord } = await loadCopy();
            const body = document.createElement('div');
            body.innerHTML = html;
            const word = document.createElement('div');
            word.innerHTML = processHTMLForWord(body).html;
            const wordMaths = Array.from(word.querySelectorAll('math'));
            const hits = findRoots(body).map(extractHit).filter(h => h !== null);
            expect(hits).toHaveLength(wordMaths.length);
            hits.forEach((hit, i) => {
                if (!hit!.mathml) return; // synthesized by latexToMathML today too
                const clone = hit!.mathml.cloneNode(true) as Element;
                clone.setAttribute('xmlns', 'http://www.w3.org/1998/Math/MathML');
                if (hit!.isBlock) clone.setAttribute('display', 'block');
                expect(wordMaths[i].outerHTML).toBe(clone.outerHTML);
            });
        });
    }
});
