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
});
