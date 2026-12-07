import { describe, it, expect } from 'vitest';
import { latexToAsciiMath } from './latexToAsciiMath';

describe('latexToAsciiMath — output', () => {
    it('converts a fraction with no degradation', () => {
        expect(latexToAsciiMath('\\frac{a}{b}')).toEqual({ text: '(a)/(b)', degraded: [] });
    });

    it('converts greek letters, operators and scripts without degradation', () => {
        expect(latexToAsciiMath('\\alpha^{2} \\leq \\sum_{i} x_i \\cdot \\infty'))
            .toEqual({ text: 'alpha^(2) <= sum_(i) x_i * oo', degraded: [] });
    });

    it('handles nested known commands without degradation', () => {
        expect(latexToAsciiMath('\\sqrt{\\frac{1}{2}}')).toEqual({ text: 'sqrt((1)/(2))', degraded: [] });
    });

    it('treats spacing commands as non-degrading', () => {
        expect(latexToAsciiMath('a\\quad b\\,c').degraded).toEqual([]);
    });
});

describe('latexToAsciiMath — degradation reporting', () => {
    it('reports an unrecognised command removed by the strip pass', () => {
        const out = latexToAsciiMath('\\foo{x}+1');
        expect(out.degraded).toEqual(['\\foo']);
        expect(out.text).toBe('(x)+1');
    });

    it('reports each distinct unrecognised command once, in first-seen order', () => {
        expect(latexToAsciiMath('\\foo x + \\baz y + \\foo z + \\mathfrak{g}').degraded)
            .toEqual(['\\foo', '\\baz', '\\mathfrak']);
    });

    it('reports a collapsed environment as \\begin{name}', () => {
        const out = latexToAsciiMath('A = \\begin{pmatrix} 1 & 2 \\end{pmatrix}');
        expect(out.text).toBe('A = ...');
        expect(out.degraded).toEqual(['\\begin{pmatrix}']);
    });

    it('reports every collapsed environment', () => {
        expect(latexToAsciiMath('\\begin{cases} a \\end{cases} + \\begin{matrix} b \\end{matrix}').degraded)
            .toEqual(['\\begin{cases}', '\\begin{matrix}']);
    });

    it('only reports the environment, not the row breaks inside it', () => {
        expect(latexToAsciiMath('\\begin{pmatrix} a \\\\ b \\end{pmatrix}').degraded).toEqual(['\\begin{pmatrix}']);
    });
});

// Presentational commands change nothing AsciiMath can express: dropped
// silently, never reported.
describe('latexToAsciiMath — presentational no-ops', () => {
    it('\\displaystyle and \\limits', () => {
        expect(latexToAsciiMath('\\displaystyle \\sum\\limits_{i=1}^n x_i'))
            .toEqual({ text: 'sum_(i=1)^n x_i', degraded: [] });
    });

    it('\\bigl / \\bigr delimiter sizing', () => {
        expect(latexToAsciiMath('\\bigl( x \\bigr)')).toEqual({ text: '( x )', degraded: [] });
        expect(latexToAsciiMath('\\Bigg[ y \\Biggr]')).toEqual({ text: '[ y ]', degraded: [] });
    });

    it('\\left / \\right before a named delimiter', () => {
        expect(latexToAsciiMath('\\left\\langle a \\right\\rangle')).toEqual({ text: '<< a >>', degraded: [] });
    });

    it('\\left / \\right before an unknown delimiter reports only the delimiter', () => {
        expect(latexToAsciiMath('\\left\\lvert a \\right\\rvert').degraded).toEqual(['\\lvert', '\\rvert']);
    });
});

// Ruling R15: commands that share a prefix used to be mangled by
// substring replacement (e.g. `\cdots` → `*s`). Whole-name matching fixes
// them; each formerly-wrong case is pinned here.
describe('latexToAsciiMath — prefix collisions (R15)', () => {
    const text = (latex: string) => latexToAsciiMath(latex).text;

    it('\\cdots is cdots, not *s', () => {
        expect(text('a \\cdots b')).toBe('a cdots b');
        expect(text('a \\cdot b')).toBe('a * b');
    });

    it('\\subseteq / \\supseteq are sube / supe, not subeq / supeq', () => {
        expect(text('A \\subseteq B')).toBe('A sube B');
        expect(text('A \\supseteq B')).toBe('A supe B');
        expect(text('A \\subset B \\supset C')).toBe('A sub B sup C');
    });

    it('\\sum\\limits drops \\limits instead of producing sumlimits', () => {
        expect(text('\\sum\\limits_{k} a_k')).toBe('sum_(k) a_k');
        expect(text('\\lim\\limits_{n \\to \\infty}')).toBe('lim_(n -> oo)');
    });

    it('\\top is TT, not ->p', () => {
        expect(text('A^\\top')).toBe('A^TT');
        expect(text('a \\to b')).toBe('a -> b');
    });

    it('\\left\\lfloor keeps lfloor instead of swallowing it as \\leftlfloor', () => {
        expect(latexToAsciiMath('\\left\\lfloor x \\right\\rfloor')).toEqual({ text: 'lfloor x rfloor', degraded: [] });
        expect(text('\\left\\lceil x \\right\\rceil')).toBe('lceil x rceil');
    });

    it('unsupported longer names are reported instead of mangled', () => {
        expect(latexToAsciiMath('A \\subsetneq B')).toEqual({ text: 'A B', degraded: ['\\subsetneq'] });
        expect(latexToAsciiMath('a \\approxeq b')).toEqual({ text: 'a b', degraded: ['\\approxeq'] });
    });

    it('\\in, \\int, \\infty and \\inf stay distinct', () => {
        expect(text('\\int_0^\\infty x \\in S, \\inf T')).toBe('int_0^oo x in S, inf T');
    });

    it('\\le / \\leq / \\leftarrow / \\left( stay distinct', () => {
        expect(text('a \\le b \\leq c \\leftarrow d \\left( e \\right)')).toBe('a <= b <= c <- d ( e )');
    });

    it('hyperbolic functions still convert (formerly right only by prefix accident)', () => {
        expect(latexToAsciiMath('\\sinh x + \\cosh y + \\tanh z')).toEqual({ text: 'sinh x + cosh y + tanh z', degraded: [] });
    });
});
