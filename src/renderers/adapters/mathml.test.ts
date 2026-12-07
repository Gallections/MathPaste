import { describe, it, expect, beforeEach } from 'vitest';
import { mathmlAdapter } from './mathml';
import { findRoots, extractHit } from '../resolve';
import { copyWith } from '../../testHelpers/copyHarness';
import { htmlToElement } from '../../testHelpers/katexFixtures';
import arxiv from '../__fixtures__/arxiv.html?raw';
import nlab from '../__fixtures__/nlab.html?raw';
import github from '../__fixtures__/github.html?raw';

beforeEach(() => {
    document.body.innerHTML = '';
});

function hitsOf(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body).filter(m => m.adapter === mathmlAdapter).map(m => extractHit(m)!);
}

describe('mathmlAdapter metadata', () => {
    it('has the agreed id, priority and selector', () => {
        expect(mathmlAdapter.id).toBe('mathml');
        expect(mathmlAdapter.priority).toBe(10);
        expect(mathmlAdapter.selector).toBe('math');
    });
});

describe('mathmlAdapter.rootOf', () => {
    it.each([
        'katex', 'mjx-container', 'mjx-assistive-mml', 'MathJax', 'MJX_Assistive_MathML',
        'mwe-math-mathml-a11y',
    ])('is not a root inside %s', (name) => {
        const tag = name.includes('-') && name !== 'mwe-math-mathml-a11y' ? name : 'span';
        const wrapper = htmlToElement(`<${tag} class="${tag === 'span' ? name : ''}"><math><mi>x</mi></math></${tag}>`);
        expect(mathmlAdapter.rootOf(wrapper.querySelector('math')!)).toBeNull();
    });

    it('is not a root inside [data-xpm-copy-root]', () => {
        const w = htmlToElement('<span data-xpm-copy-root><math><mi>x</mi></math></span>');
        expect(mathmlAdapter.rootOf(w.querySelector('math')!)).toBeNull();
    });

    it('a <math> inside mjx-assistive-mml yields no root at all', () => {
        document.body.innerHTML = '<mjx-container><mjx-assistive-mml><math><mi>x</mi></math></mjx-assistive-mml></mjx-container>';
        expect(findRoots(document.body).filter(m => m.adapter === mathmlAdapter)).toEqual([]);
    });

    it('a bare math is its own root', () => {
        const el = htmlToElement('<math><mi>x</mi></math>');
        expect(mathmlAdapter.rootOf(el)).toBe(el);
    });
});

describe('arXiv (LaTeXML) fixture', () => {
    it('inline math → exact, not block', () => {
        const hits = hitsOf(arxiv);
        const h = hits.find(x => x.latex === 'h_{t}')!;
        expect(h).toMatchObject({ latex: 'h_{t}', isBlock: false, fidelity: 'exact', adapter: 'mathml', notes: [] });
        expect(h.mathml?.localName).toBe('math');
        expect(h.mathml!.classList.contains('ltx_Math')).toBe(true);
    });

    it('Attention equation table → one block hit without the equation number', () => {
        const h = hitsOf(arxiv).find(x => x.latex.includes('softmax'))!;
        expect(h.latex).toBe('\\mathrm{Attention}(Q,K,V)=\\mathrm{softmax}(\\frac{QK^{T}}{\\sqrt{d_{k}}})V');
        expect(h.isBlock).toBe(true);
        expect(h.fidelity).toBe('exact');
        expect(h.root.localName).toBe('table');
        expect(h.latex).not.toContain('(1)');
        expect(h.mathml).toBeDefined();
    });

    it('multi-row equation group → aligned with rows and cells joined', () => {
        const h = hitsOf(arxiv).find(x => x.latex.startsWith('\\begin{aligned}'))!;
        expect(h.latex.endsWith('\\end{aligned}')).toBe(true);
        expect(h.fidelity).toBe('exact');
        expect(h.isBlock).toBe(true);
        const body = h.latex.slice('\\begin{aligned} '.length, -' \\end{aligned}'.length);
        const rows = body.split(' \\\\ ');
        expect(rows).toHaveLength(2);
        expect(rows[0].split(' & ')).toEqual([
            '\\displaystyle\\mathrm{MultiHead}(Q,K,V)',
            '\\displaystyle=\\mathrm{Concat}(\\mathrm{head_{1}},...,\\mathrm{head_{h}})W^{O}',
        ]);
        expect(rows[1].split(' & ')[0]).toBe('\\displaystyle\\text{where}~\\mathrm{head_{i}}');
        expect(h.mathml).toBeUndefined();
    });

    it('does not report a separate hit for math inside an equation table', () => {
        const matches = findRoots((document.body.innerHTML = arxiv, document.body))
            .filter(m => m.adapter === mathmlAdapter);
        expect(matches.filter(m => m.root.localName === 'math')).toHaveLength(
            (arxiv.match(/<math /g) ?? []).length - (document.body.querySelectorAll('table math').length));
    });

    it('fails (null) when a table cell has two maths — never a guessed merge', () => {
        const t = htmlToElement('<table class="ltx_equation ltx_eqn_table"><tbody><tr><td class="ltx_eqn_cell">'
            + '<math alttext="a^2"></math><math alttext="b^2"></math></td></tr></tbody></table>');
        expect(mathmlAdapter.extract(t)).toBeNull();
    });
});

describe('nLab fixture', () => {
    it('inline → annotation TeX; display div → block', () => {
        const hits = hitsOf(nlab);
        expect(hits.length).toBeGreaterThan(3);
        expect(hits.every(h => h.fidelity === 'exact')).toBe(true);
        expect(hits.find(h => h.latex === 'f')!.isBlock).toBe(false);
        const block = hits.find(h => h.latex === 'f : x \\to y')!;
        expect(block.isBlock).toBe(true);
    });
});

describe('GitHub fixture', () => {
    it('uses data-latex; display marked by math-renderer.js-display-math', () => {
        document.body.innerHTML = github;
        const matches = findRoots(document.body).filter(m => m.adapter === mathmlAdapter);
        expect(matches.every(m => m.root.localName === 'math-renderer')).toBe(true);
        const hits = matches.map(m => extractHit(m)!);
        const inline = hits.find(h => !h.isBlock)!;
        expect(inline.latex).toBe(inline.root.querySelector('math')!.getAttribute('data-latex'));
        const display = hits.find(h => h.isBlock)!;
        expect(display.root.classList.contains('js-display-math')).toBe(true);
        expect(display.latex).toBe('\\hat{y} = w_1  x_1 + \\cdots + w_d  x_d + b.');
        expect(display.fidelity).toBe('exact');
    });
});

describe('ladder', () => {
    it('Google-style math with only text/plain annotation → null', () => {
        const m = htmlToElement('<math><semantics><mi>x</mi><annotation encoding="text/plain">x</annotation></semantics></math>');
        expect(mathmlAdapter.extract(m)).toBeNull();
    });

    it('alttext only counts when TeX-looking', () => {
        expect(mathmlAdapter.extract(htmlToElement('<math alttext="x^2"><mi>x</mi></math>'))!.latex).toBe('x^2');
        expect(mathmlAdapter.extract(htmlToElement('<math alttext="x squared"><mi>x</mi></math>'))).toBeNull();
    });

    it('extract works on a raw <math> without rootOf and sets mathml', () => {
        const m = htmlToElement('<math display="block" data-latex="a+b"><mi>a</mi><mo>+</mo><mi>b</mi></math>');
        const h = mathmlAdapter.extract(m)!;
        expect(h).toMatchObject({ root: m, latex: 'a+b', isBlock: true });
        expect(h.mathml).toBe(m);
    });

    it('annotation shell without a presentation tree does not claim mathml', () => {
        const m = htmlToElement('<math><semantics><annotation encoding="application/x-tex">q</annotation></semantics></math>');
        expect(mathmlAdapter.extract(m)!.mathml).toBeUndefined();
    });
});

describe('copy pipeline', () => {
    it('LaTeX format on the arXiv paragraph: h_{t} once, no equation number', async () => {
        const para = arxiv.split('\n')[0];
        const out = await copyWith('math_paste_LaTex', para);
        expect(out.prevented).toBe(true);
        expect(out.plain.split('h_{t}').length - 1).toBe(1);
        expect(out.plain).toContain('hidden states h_{t}, as');
    });

    it('LaTeX format on the Attention table: block LaTeX without (1)', async () => {
        const out = await copyWith('math_paste_LaTex', arxiv);
        expect(out.plain).toContain('\\mathrm{softmax}(\\frac{QK^{T}}{\\sqrt{d_{k}}})V');
        expect(out.plain).not.toContain('(1)');
    });

    it('Word format keeps the page\'s own <math>', async () => {
        const out = await copyWith('math_paste_Word', arxiv.split('\n')[0]);
        expect(out.html).toContain('<math');
        expect(out.html).toContain('ltx_Math');
    });
});
