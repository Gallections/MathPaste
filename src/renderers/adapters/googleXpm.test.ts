import { describe, it, expect, beforeEach } from 'vitest';
import { googleXpmAdapter } from './googleXpm';
import { findRoots, extractHit } from '../resolve';
import { copyWith } from '../../testHelpers/copyHarness';
import fixture from '../__fixtures__/google-xpm.html?raw';

// Captured 2026-12-07 from https://www.google.com/search?q=derive+the+quadratic+formula&udm=50
// (Google AI Mode). Fragment 1: a chunked inline root ("a " + "\hphantom{}\neq 0").
// Fragment 2: a block root with a single chunk and a hidden spoken-text <math>.
const INLINE = 'a \\neq 0'; // the root's own data-xpm-latex (R19); its chunks are "a " + "\\hphantom{}\\neq 0"
const CHUNKED = 'a \\hphantom{}\\neq 0';
const BLOCK = 'x^{2}+\\frac{b}{a}x=-\\frac{c}{a}';

beforeEach(() => {
    document.body.innerHTML = '';
});

function matches(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body).filter(m => m.adapter === googleXpmAdapter);
}

const chunk = (latex: string) => `<div data-xpm-math-type="inline"><img aria-hidden="true" data-xpm-latex="${latex}" src="data:,"></div>`;

describe('googleXpmAdapter metadata', () => {
    it('has the agreed id, priority, selector and duplicate selector', () => {
        expect(googleXpmAdapter.id).toBe('google-xpm');
        expect(googleXpmAdapter.priority).toBe(90);
        expect(googleXpmAdapter.selector).toBe('[data-xpm-copy-root], [data-xpm-math-type]');
        expect(googleXpmAdapter.duplicateSelector).toBe('math');
    });
});

describe('Google AI fixture', () => {
    it('finds exactly one root per equation although chunks also match the selector', () => {
        const ms = matches(fixture);
        expect(ms).toHaveLength(2);
        expect(findRoots(document.body)).toHaveLength(2);
        for (const m of ms) {
            expect(m.root.hasAttribute('data-xpm-copy-root')).toBe(true);
            expect(m.companions).toEqual([]);
        }
        expect(document.querySelectorAll('[data-xpm-math-type]').length).toBeGreaterThan(2);
    });

    it('inline root prefers its own unsplit data-xpm-latex over the chunks', () => {
        const hit = extractHit(matches(fixture)[0])!;
        expect(hit).toMatchObject({ latex: INLINE, isBlock: false, fidelity: 'exact', adapter: 'google-xpm', notes: [] });
    });

    it('block root yields the single chunk and isBlock from the root', () => {
        const hit = extractHit(matches(fixture)[1])!;
        expect(hit).toMatchObject({ latex: BLOCK, isBlock: true, fidelity: 'exact', adapter: 'google-xpm' });
        expect(hit.mathml).toBeUndefined();
    });

    it('without a root attribute, chunks concatenate verbatim (keeping hphantom) and trim', () => {
        const ms = matches(`<span data-xpm-copy-root data-xpm-math-type="inline">${chunk('a ')}<span data-xpm-last-chunk>${chunk('\\hphantom{}\\neq 0')}</span></span>`);
        expect(extractHit(ms[0])).toMatchObject({ latex: CHUNKED, isBlock: false });
    });

    it('a blank root attribute falls back to the chunks', () => {
        const ms = matches(`<span data-xpm-copy-root data-xpm-latex="  " data-xpm-math-type="inline">${chunk('y')}</span>`);
        expect(extractHit(ms[0])!.latex).toBe('y');
    });

    it('several matching chunk divs inside one root still give exactly one root', () => {
        const ms = matches(`<section><span data-xpm-copy-root data-xpm-math-type="inline">${chunk('a')}${chunk('b')}${chunk('c')}</span></section>`);
        expect(document.querySelectorAll('[data-xpm-math-type]').length).toBe(4);
        expect(findRoots(document.body)).toHaveLength(1);
        expect(ms).toHaveLength(1);
        expect(extractHit(ms[0])!.latex).toBe('abc');
    });

    it('isBlock comes from the root even when its chunks say inline', () => {
        const ms = matches(`<div data-xpm-copy-root data-xpm-math-type="block">${chunk('x')}</div>`);
        expect(extractHit(ms[0])).toMatchObject({ latex: 'x', isBlock: true });
    });

    // Live 2026-12-07 (Fourier's-law answer): Google labels short symbols that
    // flow inside a sentence `data-xpm-math-type="block"` too, but lays them
    // out `display: inline-block`; real display equations are `inline-flex`
    // with a horizontal scroller.
    it('a "block" root laid out inline-block inside prose is inline', () => {
        const ms = matches(`<div data-xpm-copy-root data-xpm-math-type="block" style="position: relative; direction: ltr;display: inline-block;">${chunk('q')}</div>`);
        expect(extractHit(ms[0])).toMatchObject({ latex: 'q', isBlock: false });
    });

    it('a "block" root laid out inline-flex (the display scroller) stays block', () => {
        const ms = matches(`<div data-xpm-copy-root data-xpm-math-type="block" style="position: relative; direction: ltr;display: inline-flex; max-width: 100%; overflow-x: auto;">${chunk('q=-k')}</div>`);
        expect(extractHit(ms[0])).toMatchObject({ isBlock: true });
    });

    it("Google's text-mode dot accent becomes \\dot in math, but not inside \\text", () => {
        const ms = matches(`<div data-xpm-copy-root data-xpm-math-type="inline">${chunk('\\.{Q}=\\text{\\.{a}} \\.Q')}</div>`);
        expect(extractHit(ms[0])!.latex).toBe('\\dot{Q}=\\text{\\.{a}} \\dot Q');
    });

    it('dot rewriting leaves other escapes, nested \\text braces and a trailing backslash intact', () => {
        const ms = matches(`<div data-xpm-copy-root data-xpm-math-type="inline">${chunk('\\.{x}\\{\\text{a{b}\\.c} \\. \\')}</div>`);
        expect(extractHit(ms[0])!.latex).toBe('\\dot{x}\\{\\text{a{b}\\.c} \\dot \\');
    });

    it('rootOf maps chunks, images and the root itself to the copy root', () => {
        document.body.innerHTML = fixture;
        const root = document.querySelector('.fixture-inline [data-xpm-copy-root]')!;
        for (const el of [root, ...root.querySelectorAll('[data-xpm-math-type], img')]) {
            expect(googleXpmAdapter.rootOf(el)).toBe(root);
        }
        expect(googleXpmAdapter.rootOf(document.body)).toBeNull();
    });

    it('extract works when handed a chunk or image inside the root', () => {
        document.body.innerHTML = fixture;
        const img = document.querySelector('.fixture-block img[data-xpm-latex]')!;
        expect(googleXpmAdapter.extract(img)).toMatchObject({ latex: BLOCK, isBlock: true });
    });
});

describe('empty or odd chunk values never throw (Review Focus 4)', () => {
    it.each([
        ['empty value', `<div data-xpm-copy-root data-xpm-math-type="inline">${chunk('')}</div>`],
        ['whitespace only', `<div data-xpm-copy-root data-xpm-math-type="inline">${chunk('  ')}${chunk(' \t ')}</div>`],
        ['no images', `<div data-xpm-copy-root data-xpm-math-type="block"><math><mi>x</mi></math></div>`],
        ['bare root', `<span data-xpm-copy-root></span>`],
        ['valueless attribute', `<div data-xpm-copy-root><img data-xpm-latex></div>`],
    ])('%s → null, no throw', (_n, html) => {
        const ms = matches(html);
        expect(ms).toHaveLength(1);
        expect(() => extractHit(ms[0])).not.toThrow();
        expect(googleXpmAdapter.extract(ms[0].root)).toBeNull();
    });

    it('a stray chunk outside any copy root has no root and no hit', () => {
        document.body.innerHTML = chunk('x');
        const el = document.querySelector('[data-xpm-math-type]')!;
        expect(googleXpmAdapter.rootOf(el)).toBeNull();
        expect(googleXpmAdapter.extract(el)).toBeNull();
    });

    it('empty chunks are skipped, the rest concatenate and trim', () => {
        const ms = matches(`<span data-xpm-copy-root data-xpm-math-type="inline">${chunk('')}${chunk(' y^2 ')}${chunk('')}</span>`);
        expect(extractHit(ms[0])!.latex).toBe('y^2');
    });
});

describe('copy pipeline', () => {
    it('LaTeX copy has the sources and none of the spoken text', async () => {
        const out = await copyWith('math_paste_LaTex', fixture);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain(INLINE);
        expect(out.plain).toContain(BLOCK);
        expect(out.plain).not.toContain('squared');
        expect(out.plain).not.toContain('end-fraction');
    });

    it('plain text keeps list items on separate lines (live, 2026-12-07)', async () => {
        const root = (tex: string) => `<span><span><div data-xpm-copy-root data-xpm-math-type="block" style="position: relative; direction: ltr;display: inline-block;">${chunk(tex)}</div>⁠</span></span>`;
        const out = await copyWith('math_paste_Obsidian',
            `<ul><li><span><strong>Differential form:</strong> ${root('q')} is flux (W/m²), k is conductivity (K/m).</span></li>`
            + `<li><span>1D rate: ${root('\\dot{Q}')}, where A is area (m²).</span></li></ul>`);
        expect(out.plain).toBe('Differential form: $q$⁠ is flux (W/m²), k is conductivity (K/m).\n1D rate: $\\dot{Q}$⁠, where A is area (m²).');
    });

    it('drops what Google marks data-ignore-copy (a duplicate citation chip, live 2026-12-08)', async () => {
        const html = `<p>across the wall.<span><span data-ignore-copy="true">⁠</span>`
            + `<span data-ignore-copy="true"><span>YouTube</span><span>·</span><span>Chem</span></span>`
            + `<span><a href="https://example.com">YouTube·Chem</a></span></span> and <span data-xpm-copy-root data-xpm-math-type="inline" data-xpm-latex="x"></span></p>`;
        for (const format of ['math_paste_Obsidian', 'math_paste_Word']) {
            const out = await copyWith(format, html);
            expect(out.html).not.toContain('data-ignore-copy');
            expect(out.html.split('YouTube').length - 1).toBe(1);
        }
    });

    it('Word copy converts via LaTeX, without the spoken-text <math> leaking', async () => {
        const out = await copyWith('math_paste_Word', fixture);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).toContain('frac');
        // The fixture's HTML comments (Google's own serialized copy) pass through untouched; check the markup only.
        const markup = out.html.replace(/<!--[\s\S]*?-->/g, '');
        expect(markup).not.toContain('squared');
        expect(markup).not.toContain('data-xpm');
    });
});
