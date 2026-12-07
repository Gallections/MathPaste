import { describe, it, expect, beforeEach } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { STANDARD_COMMANDS } from './standardCommands';
import { unknownCommands } from './macros';
import { findRoots, extractHit } from './renderers/resolve';
import arxiv from './renderers/__fixtures__/arxiv.html?raw';
import github from './renderers/__fixtures__/github.html?raw';
import googleXpm from './renderers/__fixtures__/google-xpm.html?raw';
import jupyterbook from './renderers/__fixtures__/jupyterbook-mj3.html?raw';
import mathjaxDemo from './renderers/__fixtures__/mathjax-demo-mj4-svg.html?raw';
import mathjax2Svg from './renderers/__fixtures__/mathjax2-svg.html?raw';
import mathjax2 from './renderers/__fixtures__/mathjax2.html?raw';
import nlab from './renderers/__fixtures__/nlab.html?raw';
import openstax from './renderers/__fixtures__/openstax-mj4-mml.html?raw';
import proofwiki from './renderers/__fixtures__/proofwiki-mj4-chtml.html?raw';
import proofwikiMacro from './renderers/__fixtures__/proofwiki-mj4-chtml-macro.html?raw';
import libretextsSynthetic from './renderers/__fixtures__/libretexts-synthetic-mj4-chtml.html?raw';
import mathworldImages from './renderers/__fixtures__/mathworld-images.html?raw';
import wordpress from './renderers/__fixtures__/wordpress.html?raw';
import wikipediaNoJs from './renderers/__fixtures__/wikipedia-nojs.html?raw';
import wikipedia from './renderers/__fixtures__/wikipedia.html?raw';

// Regression guard for the standard-command list: every equation in every
// captured fixture is real site output that pastes fine elsewhere, so none
// of it may be flagged as site-specific. A failure here means the list is
// missing a standard command — add it rather than accept the warning.

/** Every hit's LaTeX (exact and approximate) in `html`, via the real adapters. */
function latexOf(html: string): string[] {
    document.body.innerHTML = html;
    return findRoots(document.body).map(extractHit).filter(h => h !== null).map(h => h.latex);
}

const FIXTURES: Record<string, string> = {
    'arxiv.html': arxiv,
    'github.html': github,
    'google-xpm.html': googleXpm,
    'jupyterbook-mj3.html': jupyterbook,
    'mathjax-demo-mj4-svg.html': mathjaxDemo,
    'mathjax2-svg.html': mathjax2Svg,
    'mathjax2.html': mathjax2,
    'nlab.html': nlab,
    'openstax-mj4-mml.html': openstax,
    'proofwiki-mj4-chtml.html': proofwiki,
    'wikipedia-nojs.html': wikipediaNoJs,
    'wikipedia.html': wikipedia,
    'wordpress.html': wordpress,
};

// Fixtures that exist to exercise site macros, and the site-specific
// commands they are expected to use (and nothing else).
const SITE_SPECIFIC: Record<string, string[]> = {
    'proofwiki-mj4-chtml-macro.html': ['\\R'], // ProofWiki's own \R (MathJax config macro)
    'libretexts-synthetic-mj4-chtml.html': ['\\vecs'], // defined in the page's hidden \newcommand block
};
// Negative fixtures: real markup that must yield no equations at all (nothing to scan for commands).
const NO_MATH_FIXTURES: Record<string, string> = {
    'mathworld-images.html': mathworldImages, // Wolfram MathWorld: images whose alt is not LaTeX
};
const MACRO_FIXTURES: Record<string, string> = {
    'proofwiki-mj4-chtml-macro.html': proofwikiMacro,
    'libretexts-synthetic-mj4-chtml.html': libretextsSynthetic,
};

// LaTeX sources of the pipeline regression snapshots and KaTeX test fixtures
// (ChatGPT / Claude / KaTeX shapes), plus typical AI-chat and Stack Exchange
// output that must never warn.
const SNAPSHOT_AND_CHAT_SOURCES = [
    '\\frac{a}{b}+x^2', 'E=mc^2', '\\sum_{i=1}^n i', '\\int_0^1 x\\,dx', 'a^2', 'a^2+b^2=c^2', 'x^2',
    'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    '\\begin{aligned} f(x) &= \\left( \\sum_{k=0}^{\\infty} \\frac{x^k}{k!} \\right) \\\\ &\\approx 1 + x \\end{aligned}',
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\begin{bmatrix} 1 \\\\ 0 \\end{bmatrix} \\begin{vmatrix} x \\end{vmatrix}',
    'f(x) = \\begin{cases} x^2 & \\text{if } x \\ge 0, \\\\ -x & \\text{otherwise} \\end{cases}',
    '\\lim_{n \\to \\infty} \\left(1 + \\frac{1}{n}\\right)^n = e',
    '\\mathbb{E}[X] = \\int_{-\\infty}^{\\infty} x\\, f_X(x)\\, \\mathrm{d}x \\quad \\text{and} \\quad \\operatorname{Var}(X) = \\mathbb{E}[X^2] - (\\mathbb{E}[X])^2',
    '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}, \\qquad \\nabla \\times \\mathbf{B} - \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t} = \\mu_0 \\mathbf{J}',
    '\\boxed{\\dfrac{\\partial^2 u}{\\partial t^2} = c^2 \\Delta u} \\tag{1}',
    '\\binom{n}{k} = \\dbinom{n}{k} = \\tbinom{n}{k} = \\frac{n!}{k!\\,(n-k)!}',
    '\\overset{\\text{def}}{=} \\underset{x \\in A}{\\arg\\max} \\stackrel{?}{=} \\xrightarrow{f} \\hat{\\theta} \\tilde{x} \\bar{y} \\vec{v} \\dot{x} \\ddot{x}',
    '\\left\\lVert x \\right\\rVert_2 \\bigl( \\Bigl[ \\biggl\\{ \\Biggl\\langle x \\Biggr\\rangle \\biggr\\} \\Bigr] \\bigr) \\middle| \\lvert y \\rvert',
    '\\sum_{\\substack{0 \\le i \\le m \\\\ 0 < j < n}} P(i, j) \\prod\\limits_{k} a_k \\sum\\nolimits_j b_j',
    '\\color{red}{x} \\textcolor{blue}{y} \\phantom{z} \\hphantom{w} \\vphantom{\\int} \\not\\in \\cancel{q} \\hspace{1em} \\, \\: \\; \\! \\enspace',
    '\\mathcal{L} \\mathscr{F} \\mathfrak{g} \\mathsf{T} \\mathtt{x} \\mathit{ab} \\boldsymbol{\\alpha} \\textbf{bold} \\textit{it} \\displaystyle \\textstyle',
    '\\begin{align} a &= b \\label{eq:1} \\\\ c &= d \\nonumber \\\\ e &= f \\notag \\end{align}',
    '\\forall \\epsilon > 0 \\, \\exists \\delta > 0 : |x - a| < \\delta \\implies |f(x) - f(a)| < \\epsilon',
    '\\cfrac{1}{1 + \\cfrac{1}{2}} \\tfrac12 \\sqrt[3]{x} \\ldots \\cdots \\vdots \\ddots \\infty \\emptyset \\varnothing',
    'A \\subseteq B \\cap C \\cup D \\setminus E, \\quad \\neg p \\land q \\lor r, \\quad x \\equiv y \\pmod{n}',
    '\\operatorname*{argmin}_{x} \\; \\| x \\|^2 + \\lambda \\| x \\|_1, \\quad \\langle u, v \\rangle',
    'f\\colon X\\to Y',
    '\\bra{\\psi} \\ket{\\phi} \\braket{\\psi|\\phi} \\Bra{x} \\Ket{y} \\ce{H2O} \\pu{1 m/s} \\rule{1em}{1pt}',
    '\\Dagger \\plusmn \\text{\\sect} \\exist \\thetasym \\text{\\textdollar\\textdegree} \\eqcirc \\backepsilon \\relax',
    '\\displaylines{a = b \\\\ c = d} \\mathchoice{a}{b}{c}{d} \\verb|x| \\char"263a \\vcenter{x}',
];

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('STANDARD_COMMANDS', () => {
    it('stores names without the backslash and includes the core set', () => {
        for (const name of ['frac', 'left', 'right', 'begin', 'end', 'mathbb', 'operatorname', '{', '}', ',', '\\', ' ']) {
            expect(STANDARD_COMMANDS.has(name)).toBe(true);
        }
        expect([...STANDARD_COMMANDS].some(n => n.startsWith('\\') && n.length > 1)).toBe(false);
    });

    // Both supported by KaTeX and MathJax; missing them flagged real sources as site-specific.
    it('includes \\diamond and \\ldotp', () => {
        expect(STANDARD_COMMANDS.has('diamond')).toBe(true);
        expect(STANDARD_COMMANDS.has('ldotp')).toBe(true);
    });

    it('excludes site shorthands like \\R', () => {
        for (const name of ['R', 'N', 'Z', 'Q', 'C', 'vecs', 'unicode']) expect(STANDARD_COMMANDS.has(name)).toBe(false);
    });
});

describe('standard-command regression over every fixture', () => {
    it('every fixture file is covered by this test', () => {
        const dir = join(process.cwd(), 'src', 'renderers', '__fixtures__');
        const files = readdirSync(dir).filter(f => f.endsWith('.html')).sort();
        expect(files).toEqual([...Object.keys(FIXTURES), ...Object.keys(NO_MATH_FIXTURES), ...Object.keys(MACRO_FIXTURES)].sort());
    });

    for (const [name, html] of Object.entries(FIXTURES)) {
        it(`${name}: no site-specific commands`, () => {
            const sources = latexOf(html);
            expect(sources.length).toBeGreaterThan(0);
            expect(sources.flatMap(s => unknownCommands(s, {}))).toEqual([]);
        });
    }

    for (const [name, html] of Object.entries(NO_MATH_FIXTURES)) {
        it(`${name}: yields no equations`, () => {
            expect(latexOf(html)).toEqual([]);
        });
    }

    for (const [name, html] of Object.entries(MACRO_FIXTURES)) {
        it(`${name}: only its known site-specific commands`, () => {
            const found = new Set(latexOf(html).flatMap(s => unknownCommands(s, {})));
            expect([...found]).toEqual(SITE_SPECIFIC[name]);
        });
    }

    it('snapshot, KaTeX and typical chat sources: no site-specific commands', () => {
        expect(SNAPSHOT_AND_CHAT_SOURCES.flatMap(s => unknownCommands(s, {}))).toEqual([]);
    });
});
