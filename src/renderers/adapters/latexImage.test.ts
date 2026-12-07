import { describe, it, expect, beforeEach } from 'vitest';
import { latexImageAdapter } from './latexImage';
import { findRoots, extractHit } from '../resolve';
import { copyWith } from '../../testHelpers/copyHarness';
import fixture from '../__fixtures__/wordpress.html?raw';
import mathworld from '../__fixtures__/mathworld-images.html?raw';

// wordpress.html: captured 2026-12-06 from https://terrytao.wordpress.com/ (first post, Euler equations):
// WordPress.com renders LaTeX as <img class="latex" alt="<LaTeX>" src="https://s0.wp.com/latex.php?latex=...">.
// mathworld-images.html: captured 2026-12-06 from https://mathworld.wolfram.com/FourierSeries.html — the
// images' alt is Wolfram's own non-LaTeX notation and must never be treated as LaTeX.
// The codecogs / quicklatex tests below use SYNTHETIC markup (no live capture), built from those services' documented URL shapes.
const DISPLAY = '\\displaystyle \\mathbb{T}^3:=[-1/2,1/2]^3';
const INLINE = '{u(x,t)}';

beforeEach(() => {
    document.body.innerHTML = '';
});

function matches(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body).filter(m => m.adapter === latexImageAdapter);
}

const wp = (latex: string, alt: string, cls = 'latex') =>
    `<img src="https://s0.wp.com/latex.php?latex=${encodeURIComponent(latex).replace(/%20/g, '+')}&amp;bg=ffffff&amp;fg=000000&amp;s=0" alt="${alt}" class="${cls}">`;

describe('latexImageAdapter metadata', () => {
    it('has the agreed id, priority and selector', () => {
        expect(latexImageAdapter.id).toBe('latex-image');
        expect(latexImageAdapter.priority).toBe(50);
        expect(latexImageAdapter.selector).toBe('img');
    });
});

describe('WordPress fixture (terrytao.wordpress.com)', () => {
    it('finds every img.latex as its own root', () => {
        const ms = matches(fixture);
        expect(ms).toHaveLength(document.querySelectorAll('img.latex').length);
        expect(ms.length).toBeGreaterThanOrEqual(4);
        for (const m of ms) expect(m.root.tagName).toBe('IMG');
    });

    it('display image: exact, block, \\displaystyle kept verbatim', () => {
        const hit = extractHit(matches(fixture)[0])!;
        expect(hit).toMatchObject({ latex: DISPLAY, isBlock: true, fidelity: 'exact', adapter: 'latex-image', notes: [], companions: [] });
        expect(hit.mathml).toBeUndefined();
    });

    it('inline image: exact, not block', () => {
        const hits = matches(fixture).map(extractHit);
        expect(hits[1]).toMatchObject({ latex: INLINE, isBlock: false, fidelity: 'exact' });
    });

    it('numbered display equations keep their text', () => {
        const latex = matches(fixture).map(extractHit).map(h => h!.latex);
        expect(latex).toContain('\\displaystyle \\textrm{div } u=0.\\ \\ \\ \\ \\ (2)');
    });
});

// Final review: hosts are matched on the resolved URL, so protocol-relative
// and relative srcs (as WordPress themes and caches emit) are recognised.
describe('resolved src', () => {
    it('protocol-relative wp.com and codecogs srcs match their hosts', () => {
        const ms = matches(
            '<img src="//s0.wp.com/latex.php?latex=x%5E2&amp;bg=ffffff" alt="">'
            + '<img src="//latex.codecogs.com/png.latex?\\frac{a}{b}" alt="">');
        expect(ms.map(m => extractHit(m)!.latex)).toEqual(['x^2', '\\frac{a}{b}']);
    });

    it('a relative /latex.php src on a wordpress.com page resolves against the page', () => {
        const base = document.createElement('base');
        base.href = 'https://terrytao.wordpress.com/2024/01/post/';
        document.head.appendChild(base);
        try {
            const ms = matches('<img src="/latex.php?latex=y_1&amp;bg=ffffff" alt="">');
            expect(ms.map(m => extractHit(m)!.latex)).toEqual(['y_1']);
        } finally {
            base.remove();
        }
    });

    it('a relative src on any other host still needs the latex class and a TeX alt', () => {
        expect(matches('<img src="/latex.php?latex=y" alt="">')).toHaveLength(0);
        expect(matches('<img class="latex" src="/eq.png" alt="z^2">').map(m => extractHit(m)!.latex)).toEqual(['z^2']);
    });

    it('falls back to the raw attribute on an element with no resolved src (not an HTML img)', () => {
        const img = document.createElementNS('urn:example', 'img');
        img.setAttribute('src', 'https://s0.wp.com/latex.php?latex=w');
        expect((img as unknown as { src?: string }).src).toBeUndefined();
        expect(latexImageAdapter.rootOf(img)).toBe(img);
        expect(latexImageAdapter.extract(img)!.latex).toBe('w');
    });
});

describe('source selection', () => {
    it('decodes + as space and %-escapes from the wp.com latex= param', () => {
        const ms = matches(wp('\\displaystyle a+b = c%d', 'x'));
        expect(extractHit(ms[0])!.latex).toBe('\\displaystyle a+b = c%d');
    });

    it('prefers the src param over a disagreeing alt (the server rendered the src)', () => {
        const ms = matches(wp('\\frac{a}{b}', '\\frac{x}{y}'));
        expect(extractHit(ms[0])!.latex).toBe('\\frac{a}{b}');
    });

    it('an alt that only differs in whitespace gives the same result', () => {
        const ms = matches(wp('a + b', 'a  +  b'));
        expect(extractHit(ms[0])!.latex).toBe('a + b');
    });

    it('wp.com image with empty alt still works from the src param', () => {
        const ms = matches(wp('x^2', ''));
        expect(extractHit(ms[0])).toMatchObject({ latex: 'x^2', isBlock: false });
    });

    it('wp.com image with no latex= param falls back to alt, or no root without one', () => {
        expect(extractHit(matches('<img src="https://s0.wp.com/latex.php?bg=fff" alt="y_1" class="latex">')[0])!.latex).toBe('y_1');
        expect(matches('<img src="https://s0.wp.com/latex.php?bg=fff">')).toHaveLength(0);
    });

    it('a class containing latex with a non-empty alt matches on any host', () => {
        const ms = matches('<img src="https://example.org/a.png" class="wp-latex tex" alt="\\alpha+\\beta">');
        expect(extractHit(ms[0])).toMatchObject({ latex: '\\alpha+\\beta', isBlock: false });
    });

    it('logo/icon images with latex-ish classes and plain-word alts never match', () => {
        for (const cls of ['latex-logo', 'wp-latex-logo', 'latex-icon', 'no-latex', 'xlatex']) {
            expect(matches(`<img src="https://example.org/a.png" class="${cls}" alt="LaTeX">`)).toHaveLength(0);
        }
        // Even a whole latex token needs a TeX-looking alt.
        expect(matches('<img src="https://example.org/a.png" class="latex" alt="LaTeX logo">')).toHaveLength(0);
        expect(matches('<img src="https://example.org/a.png" class="site-logo latex" alt="x^2">')).toHaveLength(1);
        expect(matches('<img src="https://example.org/a.png" class="wp-latex" alt="{u(x,t)}">')).toHaveLength(1);
    });

    it('accepts s.wordpress.com and *.wp.com latex.php, rejects lookalike hosts and paths', () => {
        const u = (host: string, path = '/latex.php') => `<img src="https://${host}${path}?latex=x%5E2" alt="">`;
        expect(matches(u('s.wordpress.com'))).toHaveLength(1);
        expect(matches(u('s1.wp.com'))).toHaveLength(1);
        expect(matches(u('evil-wp.com'))).toHaveLength(0);
        expect(matches(u('wp.com.evil.org'))).toHaveLength(0);
        expect(matches(u('s0.wp.com', '/other.php'))).toHaveLength(0);
    });

    it('leading whitespace before \displaystyle still makes a block', () => {
        expect(extractHit(matches(wp('  \\displaystyle x', ''))[0])).toMatchObject({ latex: '\\displaystyle x',isBlock: true });
    });

    it('class latex with empty or blank alt has no root', () => {
        expect(matches('<img src="https://example.org/a.png" class="latex" alt="">')).toHaveLength(0);
        expect(matches('<img src="https://example.org/a.png" class="latex" alt="  ">')).toHaveLength(0);
        expect(matches('<img src="https://example.org/a.png" class="latex">')).toHaveLength(0);
    });

    it('an ordinary image never matches', () => {
        expect(matches('<img src="cat.png" alt="a cat"><img src="x.png" class="photo" alt="\\frac{a}{b}">')).toHaveLength(0);
    });

    it('extract works on any element, returning null for non-images', () => {
        document.body.innerHTML = '<span class="latex">x</span>';
        expect(latexImageAdapter.extract(document.querySelector('span')!)).toBeNull();
        expect(latexImageAdapter.rootOf(document.querySelector('span')!)).toBeNull();
    });
});

describe('codecogs and quicklatex (synthetic markup)', () => {
    it('codecogs with alt → alt', () => {
        const ms = matches('<img src="https://latex.codecogs.com/png.latex?%5Cdpi%7B150%7D%20x%5E2" alt="x^2">');
        expect(extractHit(ms[0])).toMatchObject({ latex: 'x^2', isBlock: false, fidelity: 'exact' });
    });

    it('codecogs prefers the URL query over a disagreeing alt; non-TeX alt alone gives no root', () => {
        expect(extractHit(matches('<img src="https://latex.codecogs.com/png.latex?x%5E2" alt="y^3">')[0])!.latex).toBe('x^2');
        expect(matches('<img src="https://latex.codecogs.com/png.latex" alt="Equation">')).toHaveLength(0);
        expect(extractHit(matches('<img src="https://latex.codecogs.com/png.latex" alt="a_1">')[0])!.latex).toBe('a_1');
    });

    it('codecogs without alt → decoded query, options stripped', () => {
        const ms = matches('<img src="https://latex.codecogs.com/gif.latex?\\dpi{120}\\bg_white%20\\frac{a}{b}%20+%20c">');
        expect(extractHit(ms[0])!.latex).toBe('\\frac{a}{b} + c');
    });

    it('codecogs \\displaystyle in the query is kept and makes a block', () => {
        const ms = matches('<img src="https://latex.codecogs.com/svg.latex?%5Cdisplaystyle%20%5Csum_i%20x_i">');
        expect(extractHit(ms[0])).toMatchObject({ latex: '\\displaystyle \\sum_i x_i', isBlock: true });
    });

    it('codecogs with neither alt nor query → no root; undecodable query → no root', () => {
        expect(matches('<img src="https://latex.codecogs.com/png.latex">')).toHaveLength(0);
        expect(matches('<img src="https://latex.codecogs.com/png.latex?%E0%A4%A">')).toHaveLength(0);
        expect(matches('<img src="https://latex.codecogs.com/png.latex?%5Cdpi%7B100%7D">')).toHaveLength(0);
    });

    it('quicklatex with alt → alt; without alt → no root (URL is an opaque hash)', () => {
        const ok = matches('<img src="https://quicklatex.com/cache3/ab/ql_0123456789abcdef_l3.png" alt="\\int_0^1 x\\,dx" class="ql-img-inline-formula quicklatex-auto-format">');
        expect(extractHit(ok[0])!.latex).toBe('\\int_0^1 x\\,dx');
        expect(matches('<img src="https://quicklatex.com/cache3/ab/ql_0123456789abcdef_l3.png">')).toHaveLength(0);
        expect(matches('<img src="https://quicklatex.com/cache3/ab/ql_0123456789abcdef_l3.png" alt="">')).toHaveLength(0);
        expect(matches('<img src="https://quicklatex.com/cache3/ab/ql_0123456789abcdef_l3.png" alt="formula">')).toHaveLength(0);
    });
});

describe('non-LaTeX images (Wolfram MathWorld) never match', () => {
    it('fixture images produce no roots', () => {
        document.body.innerHTML = mathworld;
        expect(document.querySelectorAll('img.inlineformula, img.displayformula')).toHaveLength(2);
        expect(findRoots(document.body).filter(m => m.adapter === latexImageAdapter)).toHaveLength(0);
        expect(findRoots(document.body)).toHaveLength(0);
    });

    it('img.inlineformula alt="f(x)" has no root', () => {
        const ms = matches('<img class="inlineformula" src="/images/equations/x/Inline1.svg" alt="f(x)">');
        expect(ms).toHaveLength(0);
    });
});

describe('copy pipeline', () => {
    it('LaTeX copy emits the image sources', async () => {
        const out = await copyWith('math_paste_LaTex', fixture);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain('\\mathbb{T}^3:=[-1/2,1/2]^3');
        expect(out.plain).toContain('u(x,t)');
        expect(out.plain).toContain('\\textrm{div } u=0.');
        expect(out.plain).not.toContain('latex.php');
    });

    it('Word copy inserts MathML in place of the images', async () => {
        const out = await copyWith('math_paste_Word', fixture);
        expect(out.prevented).toBe(true);
        expect(out.html).toContain('<math');
        expect(out.html).not.toContain('latex.php');
        expect(out.html).not.toContain('<img');
    });

    it('an image wrapped in a link still converts', async () => {
        const out = await copyWith('math_paste_LaTex', '<p>see <a href="/x"><img src="https://s0.wp.com/latex.php?latex=%7Bu%7D" alt="{u}" class="latex"></a> here</p>');
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain('u');
        expect(out.plain).not.toContain('latex.php');
    });

    it('MathWorld images are not converted: no math, native copy stands', async () => {
        const out = await copyWith('math_paste_LaTex', mathworld);
        expect(out.prevented).toBe(false);
    });
});
