import { describe, it, expect, afterEach } from 'vitest';
import { buildCopyReport, dispatchCopyReport, COPY_REPORT_EVENT } from './copyReport';
import type { CopyReport, MathHit } from './renderers/types';

function hit(overrides: Partial<MathHit> = {}): MathHit {
    return {
        root: document.createElement('span'),
        companions: [],
        latex: 'x',
        isBlock: false,
        fidelity: 'exact',
        adapter: 'katex',
        notes: [],
        ...overrides,
    };
}

const exact = () => ({ hit: hit(), degraded: [] as string[] });

describe('buildCopyReport — counts', () => {
    it('counts exact, approx and unconverted equations', () => {
        const report = buildCopyReport('math_paste_LaTex', [
            exact(), exact(), exact(),
            { hit: hit({ fidelity: 'approx', notes: ['reconstructed from rendered layout'] }), degraded: [] },
            { hit: null, degraded: [] },
        ]);
        expect(report).toEqual({
            formatId: 'math_paste_LaTex', total: 5, exact: 3, approx: 1, unconverted: 1,
            notes: ['reconstructed from rendered layout'],
        });
    });

    it('an empty result list is an all-zero report', () => {
        expect(buildCopyReport('math_paste_LaTex', [])).toEqual({
            formatId: 'math_paste_LaTex', total: 0, exact: 0, approx: 0, unconverted: 0, notes: [],
        });
    });

    it('output-side degradation makes an exact hit approx', () => {
        const report = buildCopyReport('math_paste_AsciiMath', [{ hit: hit(), degraded: ['\\foo'] }]);
        expect(report).toMatchObject({ total: 1, exact: 0, approx: 1, unconverted: 0 });
    });

    it('accepts a hit-less source entry (plain-text delimiters) as exact', () => {
        const report = buildCopyReport('math_paste_LaTex', [{ hit: { fidelity: 'exact', notes: [] }, degraded: [] }]);
        expect(report).toMatchObject({ total: 1, exact: 1, approx: 0, unconverted: 0 });
    });
});

describe('buildCopyReport — notes', () => {
    it('phrases degraded commands as "uses unsupported `\\cmd`"', () => {
        const report = buildCopyReport('math_paste_AsciiMath', [{ hit: hit(), degraded: ['\\foo', '\\mathbb'] }]);
        expect(report.notes).toEqual(['uses unsupported `\\foo`', 'uses unsupported `\\mathbb`']);
    });

    it('phrases collapsed environments as "uses unsupported environment `name`"', () => {
        const report = buildCopyReport('math_paste_Word', [{ hit: hit(), degraded: ['\\begin{pmatrix}'] }]);
        expect(report.notes).toEqual(['uses unsupported environment `pmatrix`']);
    });

    it('passes the Typst passthrough note through verbatim', () => {
        const report = buildCopyReport('math_paste_Typst', [{ hit: hit(), degraded: ['Typst output is LaTeX passthrough'] }]);
        expect(report.notes).toEqual(['Typst output is LaTeX passthrough']);
        expect(report.approx).toBe(1);
    });

    it('de-duplicates notes across equations in first-seen order (hit notes before degraded)', () => {
        const report = buildCopyReport('math_paste_AsciiMath', [
            { hit: hit({ fidelity: 'approx', notes: ['reconstructed from rendered layout'] }), degraded: ['\\foo'] },
            { hit: hit(), degraded: ['\\bar', '\\foo'] },
            { hit: hit({ fidelity: 'approx', notes: ['reconstructed from rendered layout'] }), degraded: [] },
        ]);
        expect(report.notes).toEqual([
            'reconstructed from rendered layout',
            'uses unsupported `\\foo`',
            'uses unsupported `\\bar`',
        ]);
    });
});

// Ruling R4 (spec "Output-side fidelity"): Word pastes the page's own MathML
// tree verbatim, so the LaTeX's fidelity is irrelevant for that format.
describe('buildCopyReport — Word uses page MathML (R4)', () => {
    const mathml = () => document.createElementNS('http://www.w3.org/1998/Math/MathML', 'math');

    it('counts an approx hit with hit.mathml as exact for Word, without its LaTeX notes', () => {
        const approxWithTree = hit({ fidelity: 'approx', notes: ['reconstructed from MathML'], mathml: mathml() });
        expect(buildCopyReport('math_paste_Word', [{ hit: approxWithTree, degraded: [] }])).toEqual({
            formatId: 'math_paste_Word', total: 1, exact: 1, approx: 0, unconverted: 0, notes: [],
        });
    });

    it('the same hit stays approx for a LaTeX-text format', () => {
        const approxWithTree = hit({ fidelity: 'approx', notes: ['reconstructed from MathML'], mathml: mathml() });
        expect(buildCopyReport('math_paste_LaTex', [{ hit: approxWithTree, degraded: [] }]))
            .toMatchObject({ exact: 0, approx: 1, notes: ['reconstructed from MathML'] });
    });

    it('Word without hit.mathml applies latexToMathML degradation', () => {
        expect(buildCopyReport('math_paste_Word', [{ hit: hit(), degraded: ['\\mathbb'] }])).toEqual({
            formatId: 'math_paste_Word', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['uses unsupported `\\mathbb`'],
        });
    });

    it('Word without hit.mathml keeps an approx source approx', () => {
        const approx = hit({ fidelity: 'approx', notes: ['reconstructed from rendered layout'] });
        expect(buildCopyReport('math_paste_Word', [{ hit: approx, degraded: [] }]))
            .toMatchObject({ exact: 0, approx: 1, notes: ['reconstructed from rendered layout'] });
    });
});

describe('dispatchCopyReport', () => {
    let off: (() => void) | undefined;
    afterEach(() => off?.());

    it('dispatches mathpaste:copy-report on window with the report as detail', () => {
        const seen: CopyReport[] = [];
        const listener = (e: Event) => seen.push((e as CustomEvent<CopyReport>).detail);
        window.addEventListener('mathpaste:copy-report', listener);
        off = () => window.removeEventListener('mathpaste:copy-report', listener);

        const report: CopyReport = { formatId: 'math_paste_LaTex', total: 1, exact: 1, approx: 0, unconverted: 0, notes: [] };
        dispatchCopyReport(report);

        expect(COPY_REPORT_EVENT).toBe('mathpaste:copy-report');
        expect(seen).toEqual([report]);
    });
});
