import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createHitFinalizer, finalizeHit, pageMacros, DEFINITION_ONLY } from './resolve';
import { copyWith, resetMathpasteGlobals } from '../testHelpers/copyHarness';
import { htmlToElement } from '../testHelpers/katexFixtures';
import type { CopyReport, MathHit } from './types';
import proofwikiMacro from './__fixtures__/proofwiki-mj4-chtml-macro.html?raw';
import libretexts from './__fixtures__/libretexts-synthetic-mj4-chtml.html?raw';
// ProofWiki's full MathJax.config.tex.macros (297 entries), captured live 2026-12-06.
import proofwikiTable from './__fixtures__/proofwiki-macros.json?raw';
import { expandMacros, fromMathJaxConfig, portableMacros, unknownCommands } from '../macros';
import { STANDARD_COMMANDS } from '../standardCommands';

// proofwiki-mj4-chtml-macro: one paragraph of https://proofwiki.org/wiki/Quadratic_Formula,
// captured 2026-12-06 (headless Chromium, MathJax 4.1.3 CHTML). Its source
// `a, b, c \in \R` uses ProofWiki's config macro `\R` (`\mathbb R` live).
// libretexts-synthetic-mj4-chtml: SYNTHETIC (LibreTexts 403s headless
// browsers) — a hidden definition-only equation, then `\vecs{v}`.

// The fixture's provenance comment would otherwise be copied with the paragraph.
const LIBRETEXTS = libretexts.replace(/<!--[\s\S]*?-->/g, '');
const PW_SOURCE = 'a, b, c \\in \\R';
const VECS_EXPANDED = '\\overset { \\scriptstyle \\rightharpoonup} {\\mathbf{v}} ';

function exactHit(latex: string, extra: Partial<MathHit> = {}): MathHit {
    return {
        root: document.createElement('span'), companions: [], latex, isBlock: false,
        fidelity: 'exact', adapter: 'test', notes: [], ...extra,
    };
}

function installMathJaxMacros(macros: Record<string, unknown>) {
    (window as unknown as { MathJax: unknown }).MathJax = { startup: { document: { math: [] } }, config: { tex: { macros } } };
}

/** Counts `macros` bridge queries (each pageMacros() call asks once). */
function countMacroQueries() {
    let n = 0;
    const listener = (e: Event) => { if ((e as CustomEvent).detail === 'macros') n++; };
    document.addEventListener('mathpaste:query', listener, true);
    return { get count() { return n; }, stop: () => document.removeEventListener('mathpaste:query', listener, true) };
}

beforeAll(async () => {
    await import('../mathjaxBridge');
});

beforeEach(() => {
    document.body.innerHTML = '';
});

afterEach(() => {
    delete (window as unknown as { MathJax?: unknown }).MathJax;
});

describe('finalizeHit', () => {
    const R = { R: { body: '\\mathbb{R}', nargs: 0 } };

    it('expanded and fully resolved stays exact', () => {
        const out = finalizeHit(exactHit('x \\in \\R'), R);
        expect(out).toMatchObject({ latex: 'x \\in \\mathbb{R}', fidelity: 'exact', notes: [] });
    });

    it('unknown command → approx, source as-is, note names it', () => {
        const out = finalizeHit(exactHit('x \\in \\R'), {});
        expect(out).toMatchObject({ latex: 'x \\in \\R', fidelity: 'approx', notes: ['uses site-specific `\\R`'] });
    });

    it('one note per unknown command, after existing notes', () => {
        const out = finalizeHit(exactHit('\\foo + \\bar{x} + \\baz + \\foo', { notes: ['n'] }), {});
        expect(out.notes).toEqual(['n', 'uses site-specific `\\foo`', 'uses site-specific `\\baz`']);
        expect(out.fidelity).toBe('approx');
    });

    it('runaway macro → approx with the depth note, and it finishes (Review Focus 5)', () => {
        const out = finalizeHit(exactHit('\\a'), { a: { body: '\\a x', nargs: 0 } });
        expect(out.fidelity).toBe('approx');
        expect(out.notes).toContain('macro expansion depth exceeded');
        expect(out.notes.some(n => n.startsWith('uses site-specific'))).toBe(false);
    });

    it('definitions inside the equation itself are honoured', () => {
        const out = finalizeHit(exactHit('\\newcommand{\\e}{\\varepsilon} \\e > 0'), {});
        expect(out).toMatchObject({ latex: '\\newcommand{\\e}{\\varepsilon} \\varepsilon > 0', fidelity: 'exact' });
    });

    it('approx hits are left alone', () => {
        const hit = exactHit('\\R', { fidelity: 'approx', notes: ['converted from MathML'] });
        expect(finalizeHit(hit, R)).toBe(hit);
    });

    it('keeps root, companions and mathml', () => {
        const mathml = document.createElement('math');
        const hit = exactHit('\\R', { mathml, isBlock: true });
        const out = finalizeHit(hit, R);
        expect(out.root).toBe(hit.root);
        expect(out.mathml).toBe(mathml);
        expect(out.isBlock).toBe(true);
    });
});

describe('pageMacros', () => {
    it('no MathJax, no definitions → empty', () => {
        document.body.innerHTML = '<p>x</p>';
        expect(pageMacros()).toEqual({});
    });

    it('reads MathJax.config.tex.macros through the bridge', () => {
        installMathJaxMacros({ R: '\\mathbb R', paren: ['\\left( #1 \\right)', 1] });
        expect(pageMacros()).toEqual({
            R: { body: '\\mathbb R', nargs: 0 },
            paren: { body: '\\left( #1 \\right)', nargs: 1 },
        });
    });

    it('collects in-page definitions from every source kind; page wins over config', () => {
        installMathJaxMacros({ R: '\\mathbf R', keep: 'k' });
        document.body.innerHTML =
            '<mjx-container><mjx-math data-latex="\\newcommand{\\R}{\\mathbb{R}}"></mjx-math></mjx-container>'
            + '<svg><g data-mml-node="math" data-latex="\\def\\e{\\varepsilon}"></g></svg>'
            + '<script type="math/tex">\\newcommand{\\N}{\\mathbb{N}}</script>'
            + '<script type="math/tex; mode=display">\\renewcommand{\\Z}{\\mathbb{Z}}</script>'
            + '<math><semantics><annotation encoding="application/x-tex">\\newcommand{\\Q}{\\mathbb{Q}}</annotation></semantics></math>'
            + '<mjx-math data-latex="x^2"></mjx-math>';
        expect(pageMacros()).toEqual({
            R: { body: '\\mathbb{R}', nargs: 0 },
            keep: { body: 'k', nargs: 0 },
            e: { body: '\\varepsilon', nargs: 0 },
            N: { body: '\\mathbb{N}', nargs: 0 },
            Z: { body: '\\mathbb{Z}', nargs: 0 },
            Q: { body: '\\mathbb{Q}', nargs: 0 },
        });
    });
});

describe('createHitFinalizer', () => {
    it('drops definition-only equations', () => {
        const finalize = createHitFinalizer(() => ({}));
        expect(finalize(exactHit('\\newcommand{\\vecs}[1]{\\mathbf{#1}}'))).toBe(DEFINITION_ONLY);
    });

    it('passes null, approx and command-free hits through without loading the table', () => {
        const load = vi.fn(() => ({}));
        const finalize = createHitFinalizer(load);
        const plain = exactHit('x^2 + y_1 = 0');
        const approx = exactHit('\\R', { fidelity: 'approx' });
        expect(finalize(null)).toBeNull();
        expect(finalize(plain)).toBe(plain);
        expect(finalize(approx)).toBe(approx);
        expect(load).not.toHaveBeenCalled();
    });

    it('leaves an all-standard hit untouched when nothing shadows its commands', () => {
        const finalize = createHitFinalizer(() => ({ R: { body: '\\mathbb{R}', nargs: 0 } }));
        const std = exactHit('\\frac{a}{b} \\Rightarrow \\mathbb{R}');
        expect(finalize(std)).toBe(std);
    });

    describe('shadowed standard commands, real ProofWiki table (ruling R24)', () => {
        const table = () => fromMathJaxConfig(JSON.parse(proofwikiTable));

        it('the table really shadows \\Sigma non-portably and \\Re portably', () => {
            const t = table();
            expect(t.Sigma.body).toBe('\\unicode{x3a3}');
            expect(t.Re.body).toBe('\\mathfrak {Re}');
        });

        it('\\Sigma stays and \\Re expands, whether or not the hit also uses \\R, in either order', () => {
            for (const order of [['a', 'b'], ['b', 'a']]) {
                const finalize = createHitFinalizer(table);
                const hits: Record<string, MathHit> = {
                    a: exactHit('\\Sigma + \\Re z'),
                    b: exactHit('\\Sigma + \\Re z \\in \\R'),
                };
                const out = Object.fromEntries(order.map(k => [k, finalize(hits[k]) as MathHit]));
                expect(out.a).toMatchObject({ latex: '\\Sigma + \\mathfrak {Re} z', fidelity: 'exact', notes: [] });
                expect(out.b).toMatchObject({ latex: '\\Sigma + \\mathfrak {Re} z \\in \\mathbb R', fidelity: 'exact', notes: [] });
            }
        });

        it('a hit with only \\Sigma is left untouched', () => {
            const hit = exactHit('\\Sigma_{i} x_i');
            expect(createHitFinalizer(table)(hit)).toBe(hit);
        });

        it('every macro left in the table expands to standard commands or is non-standard itself', () => {
            const portable = portableMacros(table());
            for (const name of Object.keys(portable)) {
                if (!STANDARD_COMMANDS.has(name)) continue;
                const { latex, capped } = expandMacros(portable[name].body, portable);
                expect(capped).toBe(false);
                expect(unknownCommands(latex, portable)).toEqual([]);
            }
        });
    });

    it('loads the macro table lazily, at most once', () => {
        const load = vi.fn(() => ({ R: { body: '\\mathbb{R}', nargs: 0 } }));
        const finalize = createHitFinalizer(load);
        expect(load).not.toHaveBeenCalled();
        expect((finalize(exactHit('\\R')) as MathHit).latex).toBe('\\mathbb{R}');
        expect((finalize(exactHit('\\R^2')) as MathHit).latex).toBe('\\mathbb{R}^2');
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('defaults to pageMacros', () => {
        installMathJaxMacros({ R: '\\mathbb R' });
        expect((createHitFinalizer()(exactHit('\\R')) as MathHit).latex).toBe('\\mathbb R');
    });
});

// Final review: TeX `%` comments in an exact source are stripped once, here,
// so no output converter ever sees them (`a % note⏎+ b` must not come out
// of AsciiMath as `a%n o t e+b`).
describe('createHitFinalizer — TeX comments', () => {
    const finalize = createHitFinalizer(() => ({}));
    const latexOf = (src: string) => (finalize(exactHit(src)) as MathHit).latex;

    it('strips a comment through its line end and the next line\'s indentation', () => {
        expect(latexOf('a % note\n  + b')).toBe('a + b');
        expect(latexOf('x^2 % trailing')).toBe('x^2 ');
        expect(latexOf('\\frac{a}{b} % half\n= c')).toBe('\\frac{a}{b} = c');
    });

    it('keeps an escaped \\% and treats \\\\% (line break, then comment) as a comment', () => {
        expect(latexOf('50\\% + 1')).toBe('50\\% + 1');
        expect(latexOf('a \\\\% gone\nb')).toBe('a \\\\b');
    });

    it('leaves a comment-free hit as the same object', () => {
        const plain = exactHit('x + y');
        expect(finalize(plain)).toBe(plain);
    });

    it('an equation that is only a comment converts to nothing: unconverted', () => {
        expect(finalize(exactHit('% just a note'))).toBeNull();
    });

    it('approx hits are left alone', () => {
        const approx = exactHit('a % b', { fidelity: 'approx' });
        expect(finalize(approx)).toBe(approx);
    });

    it('AsciiMath copy of a commented KaTeX source drops the comment', async () => {
        const tex = 'a % note\n+ b';
        const html = '<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>a</mi></mrow>'
            + `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>`
            + '<span class="katex-html" aria-hidden="true"><span class="base">a+b</span></span></span>';
        const out = await copyWith('math_paste_AsciiMath', html);
        resetMathpasteGlobals();
        expect(out.plain).toBe('a + b');
    });
});

describe('copy pipeline with site macros', () => {
    afterEach(() => {
        resetMathpasteGlobals();
    });

    async function copyWithReport(format: string, html: string) {
        const reports: CopyReport[] = [];
        const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);
        window.addEventListener('mathpaste:copy-report', onReport);
        try {
            const out = await copyWith(format, html);
            return { out, reports };
        } finally {
            window.removeEventListener('mathpaste:copy-report', onReport);
        }
    }

    it('ProofWiki without macros available → copied as-is, approx, note names \\R', async () => {
        const { out, reports } = await copyWithReport('math_paste_LaTex', proofwikiMacro);
        expect(out.prevented).toBe(true);
        expect(out.plain).toContain(`Let ${PW_SOURCE}.`);
        expect(reports).toEqual([expect.objectContaining({
            total: 1, exact: 0, approx: 1, unconverted: 0, notes: ['uses site-specific `\\R`'],
        })]);
    });

    it('ProofWiki with the bridge\'s macro table → exact, expanded', async () => {
        installMathJaxMacros({ R: '\\mathbb{R}' });
        const { out, reports } = await copyWithReport('math_paste_LaTex', proofwikiMacro);
        expect(out.plain).toContain('Let a, b, c \\in \\mathbb{R}.');
        expect(reports).toEqual([expect.objectContaining({ total: 1, exact: 1, approx: 0, notes: [] })]);
    });

    it('ProofWiki with its real 297-entry table → exact `\\mathbb R`, as on the live page', async () => {
        installMathJaxMacros(JSON.parse(proofwikiTable));
        const { out, reports } = await copyWithReport('math_paste_LaTex', proofwikiMacro);
        expect(out.plain).toContain('Let a, b, c \\in \\mathbb R.');
        expect(reports).toEqual([expect.objectContaining({ total: 1, exact: 1, approx: 0, notes: [] })]);
    });

    for (const format of ['math_paste_LaTex', 'math_paste_Markdown', 'math_paste_Word', 'math_paste_Typst']) {
        it(`${format}: LibreTexts hidden definition is dropped from output and report; \\vecs expands`, async () => {
            const { out, reports } = await copyWithReport(format, LIBRETEXTS);
            expect(out.prevented).toBe(true);
            expect(out.plain + out.html).not.toContain('newcommand');
            // Word pastes MathJax's own <math>, whose data-latex attributes Word ignores.
            expect(format === 'math_paste_Word' ? out.plain : out.plain + out.html).not.toContain('vecs');
            if (format === 'math_paste_LaTex' || format === 'math_paste_Markdown') expect(out.plain).toContain(VECS_EXPANDED.trim());
            expect(reports).toHaveLength(1);
            expect(reports[0]).toMatchObject({ total: 1, unconverted: 0 });
            expect(reports[0].notes.filter(n => /site-specific|macro/.test(n))).toEqual([]);
            expect(reports[0]).toMatchObject({ exact: 1, approx: 0, notes: [] });
        });
    }

    it('a selection that is only the definition converts nothing and reports nothing', async () => {
        const hidden = LIBRETEXTS.slice(0, LIBRETEXTS.indexOf('<p>The velocity'));
        const { out, reports } = await copyWithReport('math_paste_LaTex', hidden);
        expect(out.prevented).toBe(false);
        expect(reports).toEqual([]);
    });

    it('runaway site macro → copy finishes, approx with the depth note', async () => {
        installMathJaxMacros({ R: '\\R\\R' });
        const { out, reports } = await copyWithReport('math_paste_LaTex', proofwikiMacro);
        expect(out.prevented).toBe(true);
        expect(reports).toEqual([expect.objectContaining({
            total: 1, approx: 1, notes: ['macro expansion depth exceeded'],
        })]);
    });

    it('asks the bridge for macros at most once per copy, and not at all for command-free math', async () => {
        installMathJaxMacros({ R: '\\mathbb{R}' });
        const twice = proofwikiMacro + proofwikiMacro;
        const q = countMacroQueries();
        try {
            await copyWithReport('math_paste_LaTex', twice);
            expect(q.count).toBe(1);
            await copyWithReport('math_paste_Markdown', twice);
            expect(q.count).toBe(2);
            await copyWithReport('math_paste_LaTex', '<mjx-container><mjx-math data-latex="x^2+1">x</mjx-math></mjx-container>');
            expect(q.count).toBe(2);
            await copyWithReport('math_paste_LaTex', '<mjx-container><mjx-math data-latex="\\frac{a}{b}">x</mjx-math></mjx-container>');
            expect(q.count).toBe(3); // a standard command may be shadowed (R24): the table is consulted
        } finally {
            q.stop();
        }
    });

    it('a site macro in a KaTeX annotation with no table → approx note', async () => {
        const el = htmlToElement('<span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi>'
            + '<annotation encoding="application/x-tex">\\vecs{x}</annotation></semantics></math></span></span>');
        const { reports } = await copyWithReport('math_paste_LaTex', el.outerHTML);
        expect(reports[0].notes).toEqual(['uses site-specific `\\vecs`']);
    });
});

// Live on ProofWiki (2026-12-07): MathJax source `\displaystyle \leadsto \ `
// came out as `\leadsto \` after the adapter's trim, which does not compile.
describe('trailing control space survives trimming', () => {
    const hit = (latex: string): MathHit => ({ root: document.body, companions: [], latex, isBlock: false, fidelity: 'exact', adapter: 'mathjax', notes: [] });

    it('restores the space of a trimmed trailing control space', () => {
        const out = createHitFinalizer(() => ({}))(hit('\\displaystyle \\leadsto \\')) as MathHit;
        expect(out.latex).toBe('\\displaystyle \\leadsto \\ ');
    });

    it('leaves a trailing line break (even backslashes) alone', () => {
        const out = createHitFinalizer(() => ({}))(hit('a \\\\')) as MathHit;
        expect(out.latex).toBe('a \\\\');
    });
});
