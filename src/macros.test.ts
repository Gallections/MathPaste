import { describe, it, expect } from 'vitest';
import {
    expandMacros, fromMathJaxConfig, isDefinitionOnly, parseDefinitions, unknownCommands, type MacroTable,
} from './macros';

const R: MacroTable = { R: { body: '\\mathbb{R}', nargs: 0 } };
const VECS = '\\newcommand{\\vecs}[1]{\\overset{\\scriptstyle\\rightharpoonup}{\\mathbf{#1}}}';

describe('parseDefinitions', () => {
    it('\\newcommand{\\x}[n]{body}', () => {
        expect(parseDefinitions(VECS)).toEqual({
            vecs: { body: '\\overset{\\scriptstyle\\rightharpoonup}{\\mathbf{#1}}', nargs: 1 },
        });
    });

    it('\\newcommand\\x{body} (unbraced name), \\renewcommand, \\newcommand*, \\providecommand', () => {
        expect(parseDefinitions('\\newcommand\\R{\\mathbb{R}} \\renewcommand{\\C}{\\mathbb{C}}'
            + ' \\newcommand*{\\N}{\\mathbb N} \\providecommand{\\Z}{\\mathbb Z}')).toEqual({
            R: { body: '\\mathbb{R}', nargs: 0 },
            C: { body: '\\mathbb{C}', nargs: 0 },
            N: { body: '\\mathbb N', nargs: 0 },
            Z: { body: '\\mathbb Z', nargs: 0 },
        });
    });

    it('optional default argument', () => {
        expect(parseDefinitions('\\newcommand{\\norm}[2][2]{\\lVert #2 \\rVert_{#1}}')).toEqual({
            norm: { body: '\\lVert #2 \\rVert_{#1}', nargs: 2, defaultArg: '2' },
        });
    });

    it('\\def\\x#1#2{body}', () => {
        expect(parseDefinitions('\\def\\pair#1#2{(#1,#2)}\\def\\e{\\varepsilon}')).toEqual({
            pair: { body: '(#1,#2)', nargs: 2 },
            e: { body: '\\varepsilon', nargs: 0 },
        });
    });

    it('\\DeclareMathOperator → \\operatorname', () => {
        expect(parseDefinitions('\\DeclareMathOperator{\\rank}{rank}\\DeclareMathOperator*{\\esssup}{ess\\,sup}')).toEqual({
            rank: { body: '\\operatorname{rank}', nargs: 0 },
            esssup: { body: '\\operatorname*{ess\\,sup}', nargs: 0 },
        });
    });

    it('nested braces in the body; later definitions win', () => {
        expect(parseDefinitions('\\newcommand{\\a}{x}\\newcommand{\\a}{{y}^{z}}')).toEqual({
            a: { body: '{y}^{z}', nargs: 0 },
        });
    });

    it('malformed definitions are skipped, never throw', () => {
        expect(parseDefinitions('\\newcommand{\\a}[1]{unclosed')).toEqual({});
        expect(parseDefinitions('\\newcommand')).toEqual({});
        expect(parseDefinitions('\\def\\x#1\\stop{#1}')).toEqual({}); // delimited parameters unsupported
        expect(parseDefinitions('\\newcommand{\\b}[x]{y}')).toEqual({});
    });
});

describe('fromMathJaxConfig', () => {
    it('string and [body, nargs, default?] values', () => {
        expect(fromMathJaxConfig({
            R: '\\mathbb R',
            paren: ['\\left( #1 \\right)', 1],
            norm: ['\\lVert #2 \\rVert_{#1}', 2, '2'],
        })).toEqual({
            R: { body: '\\mathbb R', nargs: 0 },
            paren: { body: '\\left( #1 \\right)', nargs: 1 },
            norm: { body: '\\lVert #2 \\rVert_{#1}', nargs: 2, defaultArg: '2' },
        });
    });

    it('ignores junk', () => {
        expect(fromMathJaxConfig(null)).toEqual({});
        expect(fromMathJaxConfig('x')).toEqual({});
        expect(fromMathJaxConfig([1, 2])).toEqual({});
        expect(fromMathJaxConfig({ a: 3, b: [1], c: ['x', 'y'], d: ['x', 12], 'not a name': 'x', e: ['ok', 0, 5] }))
            .toEqual({ e: { body: 'ok', nargs: 0 } });
    });
});

describe('expandMacros', () => {
    it('\\R → \\mathbb{R}', () => {
        expect(expandMacros('\\R', R)).toEqual({ latex: '\\mathbb{R}', capped: false });
    });

    it('respects TeX tokenisation: \\R never matches inside \\Rightarrow', () => {
        expect(expandMacros('x \\Rightarrow y \\in \\R', R).latex).toBe('x \\Rightarrow y \\in \\mathbb{R}');
    });

    it('keeps a letter after the expansion separate from it', () => {
        expect(expandMacros('\\R x', { R: { body: '\\mathbb R', nargs: 0 } }).latex).toBe('\\mathbb R x');
        expect(expandMacros('\\e x', { e: { body: '\\varepsilon', nargs: 0 } }).latex).toBe('\\varepsilon x');
    });

    it('keeps token boundaries when substituting after a control word', () => {
        expect(expandMacros('\\bfx x', parseDefinitions('\\newcommand{\\bfx}[1]{\\mathbf#1}')).latex).toBe('\\mathbf x');
        expect(expandMacros('\\b\\R', { b: { body: '\\mathbb', nargs: 0 }, R: { body: 'R', nargs: 0 } }).latex)
            .toBe('\\mathbb R');
        expect(expandMacros('\\\\\\R', { R: { body: 'R', nargs: 0 } }).latex).toBe('\\\\R');
    });

    it('LibreTexts \\vecs{v}', () => {
        expect(expandMacros('\\vecs{v}', parseDefinitions(VECS)).latex)
            .toBe('\\overset{\\scriptstyle\\rightharpoonup}{\\mathbf{v}}');
    });

    it('arguments: brace groups or single tokens, spaces skipped', () => {
        const defs = parseDefinitions('\\newcommand{\\pair}[2]{(#1,#2)}');
        expect(expandMacros('\\pair{a+b}{c}', defs).latex).toBe('(a+b,c)');
        expect(expandMacros('\\pair ab', defs).latex).toBe('(a,b)');
        expect(expandMacros('\\pair \\alpha {\\beta}', defs).latex).toBe('(\\alpha,\\beta)');
        expect(expandMacros('\\pair{\\frac{1}{2}} x', defs).latex).toBe('(\\frac{1}{2},x)');
    });

    it('#1…#9 substitution', () => {
        const defs = parseDefinitions('\\newcommand{\\nine}[9]{#9#8#7#6#5#4#3#2#1}');
        expect(expandMacros('\\nine123456789', defs).latex).toBe('987654321');
    });

    it('optional [default] first argument', () => {
        const defs = parseDefinitions('\\newcommand{\\norm}[2][2]{\\lVert #2 \\rVert_{#1}}');
        expect(expandMacros('\\norm{x}', defs).latex).toBe('\\lVert x \\rVert_{2}');
        expect(expandMacros('\\norm[\\infty]{x}', defs).latex).toBe('\\lVert x \\rVert_{\\infty}');
        expect(expandMacros('\\norm[{[a]}]{x}', defs).latex).toBe('\\lVert x \\rVert_{[a]}');
    });

    it('expands recursively, including inside arguments', () => {
        const defs = { ...R, ...parseDefinitions('\\newcommand{\\set}[1]{\\{#1\\}}\\newcommand{\\RR}{\\R^2}') };
        expect(expandMacros('\\set{\\RR}', defs).latex).toBe('\\{\\mathbb{R}^2\\}');
    });

    it('leaves definitions themselves alone', () => {
        const src = '\\newcommand{\\R}{\\mathbb{R}} x \\in \\R';
        expect(expandMacros(src, parseDefinitions(src)).latex).toBe('\\newcommand{\\R}{\\mathbb{R}} x \\in \\mathbb{R}');
    });

    it('nothing to expand → unchanged', () => {
        expect(expandMacros('\\frac{a}{b} \\% \\\\ \\{', R)).toEqual({ latex: '\\frac{a}{b} \\% \\\\ \\{', capped: false });
    });

    it('a missing argument at the end of the source is empty', () => {
        const defs = parseDefinitions('\\newcommand{\\pair}[2]{(#1,#2)}');
        expect(expandMacros('\\pair{a}', defs).latex).toBe('(a,)');
    });

    it('runaway \\def\\a{\\a x} stops at the depth cap and finishes (Review Focus 5)', () => {
        const out = expandMacros('\\a', parseDefinitions('\\def\\a{\\a x}'));
        expect(out.capped).toBe(true);
        expect(out.latex.startsWith('\\a')).toBe(true);
    });

    it('custom depth cap', () => {
        const defs = parseDefinitions('\\def\\a{\\a x}');
        expect(expandMacros('\\a', defs, 3)).toEqual({ latex: '\\a x x x', capped: true });
    });

    it('exponential blow-up (\\def\\a{\\a\\a}) is capped quickly', () => {
        const start = Date.now();
        const out = expandMacros('\\a', parseDefinitions('\\def\\a{\\a\\a}'));
        expect(out.capped).toBe(true);
        expect(Date.now() - start).toBeLessThan(1000);
        expect(out.latex.length).toBeLessThan(200_000);
    });

    it('large bodies stop at the total size budget, across nesting levels', () => {
        const big = 'x'.repeat(20_000);
        const out = expandMacros('\\a', { a: { body: `${big}\\a\\a`, nargs: 0 } });
        expect(out.capped).toBe(true);
        expect(out.latex.length).toBeLessThan(300_000);
    });

    it('mutual recursion is capped', () => {
        const out = expandMacros('\\a', parseDefinitions('\\def\\a{\\b}\\def\\b{\\a}'));
        expect(out.capped).toBe(true);
    });
});

describe('unknownCommands', () => {
    it('lists non-standard, undefined commands', () => {
        expect(unknownCommands('\\R + \\frac{a}{b}', {})).toEqual(['\\R']);
    });

    it('de-duplicated, in order of appearance; defined commands are known', () => {
        expect(unknownCommands('\\foo \\R \\bar{x} \\foo \\baz', { baz: { body: 'z', nargs: 0 } }))
            .toEqual(['\\foo', '\\R']);
    });

    it('control symbols are standard', () => {
        expect(unknownCommands('\\{ \\} \\| \\, \\; \\! \\  \\\\ \\# \\$ \\% \\& \\_ \\: \\>', {})).toEqual([]);
    });

    it('\\R is not found inside \\Rightarrow', () => {
        expect(unknownCommands('a \\Rightarrow b', {})).toEqual([]);
    });

    it('names being defined are not reported', () => {
        expect(unknownCommands(VECS, {})).toEqual([]);
        expect(unknownCommands('\\def\\e{\\varepsilon}', {})).toEqual([]);
    });

    it('ignores comments', () => {
        expect(unknownCommands('x % \\foo\n+ y', {})).toEqual([]);
    });
});

describe('isDefinitionOnly', () => {
    it('true for a source made only of definitions and whitespace', () => {
        expect(isDefinitionOnly(VECS)).toBe(true);
        expect(isDefinitionOnly(` ${VECS}\n \\def\\e{\\varepsilon}  \\renewcommand\\R{\\mathbb R} `)).toBe(true);
    });

    it('false when anything else is present', () => {
        expect(isDefinitionOnly(`${VECS} \\vecs{v}`)).toBe(false);
        expect(isDefinitionOnly('x^2')).toBe(false);
        expect(isDefinitionOnly('')).toBe(false);
        expect(isDefinitionOnly('\\newcommand{\\a}{unclosed')).toBe(false);
    });
});
