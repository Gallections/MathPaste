import { describe, it, expect } from 'vitest';
import { latexToMathML, latexToMathMLReport } from './latexToMathML';

// Unwraps the outer <math ...><mrow>...</mrow></math> wrapper for terser
// assertions on the interesting inner content.
function inner(latex: string, isBlock = false): string {
    const xml = latexToMathML(latex, isBlock);
    const m = /^<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML"( display="block")?><mrow>([\s\S]*)<\/mrow><\/math>$/.exec(xml);
    expect(m, `unexpected wrapper shape: ${xml}`).not.toBeNull();
    return m![2];
}

describe('latexToMathML — wrapper', () => {
    it('wraps inline math without a display attribute', () => {
        const xml = latexToMathML('x', false);
        expect(xml).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>');
        expect(xml).not.toContain('display=');
    });

    it('wraps block math with display="block"', () => {
        const xml = latexToMathML('x', true);
        expect(xml).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>');
    });
});

describe('latexToMathML — basics', () => {
    it('converts a single letter to <mi>', () => {
        expect(inner('x')).toBe('<mi>x</mi>');
    });

    it('converts a digit to <mn>', () => {
        expect(inner('5')).toBe('<mn>5</mn>');
    });

    it('batches consecutive digits (and a decimal point) into one <mn>', () => {
        expect(inner('3.14')).toBe('<mn>3.14</mn>');
    });

    it('converts a bare operator character to <mo>', () => {
        expect(inner('+')).toBe('<mo>+</mo>');
    });

    it('concatenates a simple expression left to right', () => {
        expect(inner('x+1')).toBe('<mi>x</mi><mo>+</mo><mn>1</mn>');
    });

    it('skips literal whitespace', () => {
        expect(inner('x + 1')).toBe('<mi>x</mi><mo>+</mo><mn>1</mn>');
    });

    it('strips a group\'s braces but keeps its content', () => {
        expect(inner('{x+1}')).toBe('<mi>x</mi><mo>+</mo><mn>1</mn>');
    });
});

describe('latexToMathML — scripts', () => {
    it('converts a superscript', () => {
        expect(inner('x^2')).toBe('<msup><mrow><mi>x</mi></mrow><mrow><mn>2</mn></mrow></msup>');
    });

    it('converts a subscript', () => {
        expect(inner('x_i')).toBe('<msub><mrow><mi>x</mi></mrow><mrow><mi>i</mi></mrow></msub>');
    });

    it('converts a braced superscript group', () => {
        expect(inner('x^{2n}')).toBe('<msup><mrow><mi>x</mi></mrow><mrow><mn>2</mn><mi>n</mi></mrow></msup>');
    });

    it('combines a subscript and superscript on the same base, sup-then-sub order', () => {
        expect(inner('x^2_3')).toBe('<msubsup><mrow><mi>x</mi></mrow><mrow><mn>3</mn></mrow><mrow><mn>2</mn></mrow></msubsup>');
    });

    it('combines a subscript and superscript on the same base, sub-then-sup order', () => {
        expect(inner('x_3^2')).toBe('<msubsup><mrow><mi>x</mi></mrow><mrow><mn>3</mn></mrow><mrow><mn>2</mn></mrow></msubsup>');
    });
});

describe('latexToMathML — fractions and roots', () => {
    it('converts \\frac', () => {
        expect(inner('\\frac{a}{b}')).toBe('<mfrac><mi>a</mi><mi>b</mi></mfrac>');
    });

    it('converts a nested fraction inside a superscript', () => {
        expect(inner('x^{\\frac{1}{2}}')).toBe(
            '<msup><mrow><mi>x</mi></mrow><mrow><mfrac><mn>1</mn><mn>2</mn></mfrac></mrow></msup>'
        );
    });

    it('converts \\sqrt', () => {
        expect(inner('\\sqrt{x}')).toBe('<msqrt><mi>x</mi></msqrt>');
    });

    it('converts \\sqrt with an explicit degree', () => {
        expect(inner('\\sqrt[3]{x}')).toBe('<mroot><mi>x</mi><mrow><mn>3</mn></mrow></mroot>');
    });
});

describe('latexToMathML — greek letters and symbols', () => {
    it('converts a greek letter to its unicode character', () => {
        expect(inner('\\alpha')).toBe('<mi>α</mi>');
    });

    it('converts an uppercase greek letter', () => {
        expect(inner('\\Omega')).toBe('<mi>Ω</mi>');
    });

    it('converts common relation/operator symbols', () => {
        expect(inner('\\leq')).toBe('<mo>≤</mo>');
        expect(inner('\\times')).toBe('<mo>×</mo>');
        expect(inner('\\infty')).toBe('<mo>∞</mo>');
    });

    it('converts a recognized function name to an upright <mi>', () => {
        expect(inner('\\sin')).toBe('<mi>sin</mi>');
    });
});

describe('latexToMathML — big operators with limits', () => {
    it('converts \\sum with both bounds to munderover', () => {
        expect(inner('\\sum_{i=1}^{n}')).toBe(
            '<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mrow><mi>n</mi></mrow></munderover>'
        );
    });

    it('converts \\int with only a lower bound to munder', () => {
        expect(inner('\\int_0')).toBe('<munder><mo>∫</mo><mrow><mn>0</mn></mrow></munder>');
    });

    it('leaves a bare nary operator (no limits) as a plain <mo>', () => {
        expect(inner('\\sum')).toBe('<mo>∑</mo>');
    });
});

describe('latexToMathML — accents', () => {
    it('converts \\hat to an accented mover', () => {
        expect(inner('\\hat{x}')).toBe('<mover accent="true"><mrow><mi>x</mi></mrow><mo>^</mo></mover>');
    });

    it('converts \\vec', () => {
        expect(inner('\\vec{v}')).toBe('<mover accent="true"><mrow><mi>v</mi></mrow><mo>→</mo></mover>');
    });
});

describe('latexToMathML — text and delimiters', () => {
    it('converts \\text to a literal <mtext> run, not per-letter <mi>', () => {
        expect(inner('\\text{if}')).toBe('<mtext>if</mtext>');
    });

    it('converts \\left( … \\right) to one grouped row of delimiter operators', () => {
        expect(inner('\\left(x\\right)')).toBe('<mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow>');
    });

    it('drops an invisible \\right. delimiter', () => {
        expect(inner('\\left(x\\right.')).toBe('<mrow><mo>(</mo><mi>x</mi></mrow>');
    });

    it('applies a script after \\right to the whole group, as TeX does', () => {
        expect(inner('\\left(x\\right)^2')).toBe('<msup><mrow><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow><mrow><mn>2</mn></mrow></msup>');
    });

    it('reports text-mode commands inside \\text instead of leaking their names', () => {
        const r = latexToMathMLReport('\\text{\\OE 50\\%}', false);
        expect(r.xml).toContain('<mtext>50%</mtext>');
        expect(r.degraded).toContain('\\OE');
    });
});

describe('latexToMathML — graceful degradation', () => {
    it('drops an unknown no-argument command', () => {
        expect(inner('\\totallyMadeUpCommand')).toBe('');
    });

    it('inlines the argument of an unknown command with one', () => {
        expect(inner('\\madeUpWrapper{x}')).toBe('<mi>x</mi>');
    });

    it('drops \\begin/\\end environment names without leaking them as symbols', () => {
        const xml = inner('\\begin{matrix}x\\end{matrix}');
        expect(xml).not.toContain('matrix');
        expect(xml).toContain('<mi>x</mi>');
    });

    it('drops spacing commands', () => {
        expect(inner('a\\,b')).toBe('<mi>a</mi><mi>b</mi>');
    });

    it('does not loop forever on a stray, argument-less script token', () => {
        expect(() => inner('^')).not.toThrow();
    });
});

describe('latexToMathMLReport — degradation reporting', () => {
    const degraded = (latex: string) => latexToMathMLReport(latex, false).degraded;

    it('reports nothing for fully supported input', () => {
        expect(degraded('x^2')).toEqual([]);
        expect(degraded('\\frac{\\alpha}{\\sqrt[3]{x}} \\leq \\sum_{i=1}^n \\hat{y}_i')).toEqual([]);
        expect(degraded('\\text{if } \\left( a \\right) \\quad \\sin x')).toEqual([]);
    });

    it('reports dropped font styling', () => {
        expect(degraded('\\mathbb{R}')).toEqual(['\\mathbb']);
        expect(degraded('\\mathbf{v} + \\mathcal{F} + \\boldsymbol{\\mu}'))
            .toEqual(['\\mathbf', '\\mathcal', '\\boldsymbol']);
    });

    it('reports a flattened environment as \\begin{name}', () => {
        expect(degraded('\\begin{pmatrix}a & b\\end{pmatrix}')).toEqual(['\\begin{pmatrix}']);
    });

    it('reports unrecognised commands, with or without an argument', () => {
        expect(degraded('\\madeUpWrapper{x} + \\totallyMadeUp')).toEqual(['\\madeUpWrapper', '\\totallyMadeUp']);
    });

    it('de-duplicates within one equation, first-seen order', () => {
        expect(degraded('\\mathbb{R} \\foo \\mathbb{C} \\foo')).toEqual(['\\mathbb', '\\foo']);
    });

    it('returns the same xml as latexToMathML', () => {
        for (const [tex, block] of [['\\mathbb{R}', false], ['\\frac{a}{b}', true], ['\\begin{matrix}x\\end{matrix}', false]] as const) {
            expect(latexToMathMLReport(tex, block).xml).toBe(latexToMathML(tex, block));
        }
    });

    it('does not report presentational no-ops', () => {
        expect(degraded('\\displaystyle \\sum\\limits_{i=1}^n x_i')).toEqual([]);
        expect(degraded('\\textstyle a \\scriptstyle b \\scriptscriptstyle c \\sum\\nolimits_i')).toEqual([]);
        expect(degraded('\\bigl( x \\bigr) \\Big[ y \\Bigm| z \\Bigg]')).toEqual([]);
        expect(degraded('\\left\\langle a \\right\\rangle')).toEqual([]);
    });

    it('reports only the environment, not the row breaks inside it', () => {
        expect(degraded('\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}')).toEqual(['\\begin{pmatrix}']);
    });

    it('still reports a row break outside any environment', () => {
        expect(degraded('a \\\\ b')).toEqual(['\\\\']);
    });
});

describe('latexToMathML — presentational no-ops keep the output correct', () => {
    it('\\limits leaves the scripts on the big operator', () => {
        expect(inner('\\displaystyle \\sum\\limits_{i=1}^n x_i')).toBe(inner('\\sum_{i=1}^n x_i'));
        expect(inner('\\int\\nolimits_0^1')).toBe(inner('\\int_0^1'));
    });

    it('delimiter sizing commands drop out', () => {
        expect(inner('\\bigl( x \\bigr)')).toBe(inner('( x )'));
    });
});

// R15 accuracy: bare square brackets used to be dropped as unknown commands,
// and a top-level `]` ended parsing — everything after it was silently lost.
describe('latexToMathML — square brackets', () => {
    it('keeps brackets and the content after them', () => {
        expect(inner('[a,b] + c')).toBe('<mo>[</mo><mi>a</mi><mo>,</mo><mi>b</mi><mo>]</mo><mo>+</mo><mi>c</mi>');
        expect(degraded('[a,b] + c')).toEqual([]);
    });

    it('keeps brackets inside a group', () => {
        expect(inner('x_{[1]}')).toBe('<msub><mrow><mi>x</mi></mrow><mrow><mo>[</mo><mn>1</mn><mo>]</mo></mrow></msub>');
    });

    it('still reads \\sqrt[n] as the root degree', () => {
        expect(inner('\\sqrt[3]{x} + [y]')).toBe('<mroot><mi>x</mi><mrow><mn>3</mn></mrow></mroot><mo>+</mo><mo>[</mo><mi>y</mi><mo>]</mo>');
    });

    function degraded(latex: string) {
        return latexToMathMLReport(latex, false).degraded;
    }
});

// Silent Word-output errors found by the 2026-12-07 corpus audit (our MathML vs
// KaTeX's MathML for 6,810 real formulas, counting mismatches with no warning).
describe('latexToMathML — corpus audit regressions', () => {
    it('skips whitespace before an unbraced or braced argument', () => {
        expect(inner(String.raw`\hat a`)).toBe('<mover accent="true"><mrow><mi>a</mi></mrow><mo>^</mo></mover>');
        expect(inner(String.raw`\sqrt n`)).toBe('<msqrt><mi>n</mi></msqrt>');
        expect(inner(String.raw`\frac {a} {b}`)).toBe('<mfrac><mi>a</mi><mi>b</mi></mfrac>');
    });

    it('attaches scripts across whitespace', () => {
        expect(inner('x ^2')).toBe('<msup><mrow><mi>x</mi></mrow><mrow><mn>2</mn></mrow></msup>');
    });

    it('makes primes a superscript, combined with a following ^', () => {
        expect(inner("f'")).toBe('<msup><mrow><mi>f</mi></mrow><mrow><mo>′′</mo></mrow></msup>'.replace('′′', '′'));
        expect(inner("y''^2")).toBe('<msup><mrow><mi>y</mi></mrow><mrow><mo>′′</mo><mn>2</mn></mrow></msup>');
    });

    it('maps \phi/\epsilon to the straight forms and the var- forms to the curly ones', () => {
        expect(inner(String.raw`\phi\varphi\epsilon\varepsilon`)).toBe('<mi>ϕ</mi><mi>φ</mi><mi>ϵ</mi><mi>ε</mi>');
    });

    it('renders \\| and \\Vert as KaTeX does (∥ U+2225)', () => {
        expect(inner('\\|f\\|')).toBe('<mo>∥</mo><mi>f</mi><mo>∥</mo>');
    });

    it('renders ~ as a non-breaking space, not a tilde', () => {
        expect(inner('a~b')).toBe('<mi>a</mi><mtext> </mtext><mi>b</mi>');
    });

    it('converts commands inside \operatorname instead of leaking their names', () => {
        expect(inner(String.raw`\operatorname{log\Gamma}`)).toBe('<mrow><mi>l</mi><mi>o</mi><mi>g</mi><mi>Γ</mi></mrow>');
    });
});
