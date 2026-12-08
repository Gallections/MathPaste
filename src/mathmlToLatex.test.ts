import { describe, it, expect } from 'vitest';
import { mathmlToLatex } from './mathmlToLatex';

/** Parses `inner` inside an HTML `<math>` (jsdom puts it in the MathML namespace). */
function math(inner: string, attrs = ''): Element {
    const div = document.createElement('div');
    div.innerHTML = `<math ${attrs}>${inner}</math>`;
    return div.firstElementChild!;
}

const tex = (inner: string) => mathmlToLatex(math(inner)).latex;

describe('mathmlToLatex — brief cases (exact strings)', () => {
    it('msup', () => {
        expect(mathmlToLatex(math('<msup><mi>x</mi><mn>2</mn></msup>'))).toEqual({ latex: 'x^{2}', degraded: [] });
    });

    it('mfrac', () => {
        expect(tex('<mfrac><mi>a</mi><mi>b</mi></mfrac>')).toBe('\\frac{a}{b}');
    });

    it('msqrt', () => {
        expect(tex('<msqrt><mi>x</mi></msqrt>')).toBe('\\sqrt{x}');
    });

    it('double-struck mi', () => {
        expect(tex('<mi mathvariant="double-struck">R</mi>')).toBe('\\mathbb{R}');
    });

    it('munderover sum', () => {
        expect(tex('<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover>'))
            .toBe('\\sum_{i=1}^{n}');
    });

    it('2×2 mtable in ( … ) → pmatrix', () => {
        const t = '<mtable><mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr><mtr><mtd><mi>c</mi></mtd><mtd><mi>d</mi></mtd></mtr></mtable>';
        expect(tex(`<mrow><mo>(</mo>${t}<mo>)</mo></mrow>`)).toBe('\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}');
    });

    it('menclose → its text content, degraded', () => {
        expect(mathmlToLatex(math('<menclose notation="box"><mi>x</mi><mo>+</mo><mn>1</mn></menclose>')))
            .toEqual({ latex: 'x+1', degraded: ['menclose'] });
    });
});

describe('mathmlToLatex — structure', () => {
    it('semantics uses its first child, ignoring annotations', () => {
        expect(tex('<semantics><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><annotation encoding="text/plain">a plus b</annotation><annotation-xml encoding="MathML-Content"><ci>a</ci></annotation-xml></semantics>'))
            .toBe('a+b');
    });

    it('mstyle, mpadded and mrow are transparent', () => {
        expect(tex('<mstyle displaystyle="true"><mpadded><mrow><mi>x</mi></mrow></mpadded></mstyle>')).toBe('x');
    });

    it('msub and msubsup', () => {
        expect(tex('<msub><mi>a</mi><mi>i</mi></msub>')).toBe('a_{i}');
        expect(tex('<msubsup><mo>∫</mo><mn>0</mn><mn>1</mn></msubsup>')).toBe('\\int_{0}^{1}');
    });

    it('a compound base is braced; a single token or command is not', () => {
        expect(tex('<msup><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mn>2</mn></msup>')).toBe('{a+b}^{2}');
        expect(tex('<msup><msup><mi>x</mi><mn>2</mn></msup><mn>3</mn></msup>')).toBe('{x^{2}}^{3}');
        expect(tex('<msup><mi>α</mi><mn>2</mn></msup>')).toBe('\\alpha^{2}');
        expect(tex('<msup><mi mathvariant="bold">v</mi><mi>T</mi></msup>')).toBe('\\mathbf{v}^{T}');
        expect(tex('<msup><mrow></mrow><mn>14</mn></msup><mi mathvariant="normal">C</mi>')).toBe('{}^{14}\\mathrm{C}');
    });

    it('mfrac with linethickness="0" → \\genfrac', () => {
        expect(tex('<mfrac linethickness="0"><mi>n</mi><mi>k</mi></mfrac>')).toBe('\\genfrac{}{}{0pt}{}{n}{k}');
        expect(tex('<mfrac linethickness="0px"><mi>n</mi><mi>k</mi></mfrac>')).toBe('\\genfrac{}{}{0pt}{}{n}{k}');
    });

    it('msqrt with several children; mroot', () => {
        expect(tex('<msqrt><mi>x</mi><mo>+</mo><mn>1</mn></msqrt>')).toBe('\\sqrt{x+1}');
        expect(tex('<mroot><mi>x</mi><mn>3</mn></mroot>')).toBe('\\sqrt[3]{x}');
    });

    it('mover accents → \\hat, \\tilde, \\overline, \\vec', () => {
        expect(tex('<mover><mi>x</mi><mo>^</mo></mover>')).toBe('\\hat{x}');
        expect(tex('<mover accent="true"><mi>x</mi><mo>ˆ</mo></mover>')).toBe('\\hat{x}');
        expect(tex('<mover><mi>y</mi><mo>˜</mo></mover>')).toBe('\\tilde{y}');
        expect(tex('<mover><mi>y</mi><mo>~</mo></mover>')).toBe('\\tilde{y}');
        expect(tex('<mover><mrow><mi>a</mi><mi>b</mi></mrow><mo>¯</mo></mover>')).toBe('\\overline{ab}');
        expect(tex('<mover><mi>v</mi><mo>→</mo></mover>')).toBe('\\vec{v}');
    });

    it('munder underline accent; otherwise limits with _ / ^', () => {
        expect(tex('<munder><mi>x</mi><mo>_</mo></munder>')).toBe('\\underline{x}');
        expect(tex('<munder><mo>lim</mo><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder>')).toBe('\\lim_{x\\to0}');
        // A brace's label stays its script (regression caught by the suite, 2026-12-07).
        expect(tex('<munder><munder accent="true"><mrow><mi>a</mi></mrow><mo stretchy="true">⏟</mo></munder><mtext>note</mtext></munder>'))
            .toBe('\\underbrace{a}_{\\text{note}}');
        // A relation with text stacked over it is \stackrel, not a superscript (2026-12-07 audit).
        expect(tex('<mover><mo>=</mo><mtext>def</mtext></mover>')).toBe('\\stackrel{\\text{def}}{=}');
    });

    it('mtable without fences → matrix; [ ] → bmatrix; | | → vmatrix', () => {
        const t = '<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mn>0</mn></mtd></mtr><mtr><mtd><mn>0</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable>';
        expect(tex(t)).toBe('\\begin{matrix}1 & 0 \\\\ 0 & 1\\end{matrix}');
        expect(tex(`<mo>[</mo>${t}<mo>]</mo>`)).toBe('\\begin{bmatrix}1 & 0 \\\\ 0 & 1\\end{bmatrix}');
        expect(tex(`<mrow><mo>|</mo><mrow>${t}</mrow><mo>|</mo></mrow>`)).toBe('\\begin{vmatrix}1 & 0 \\\\ 0 & 1\\end{vmatrix}');
        expect(tex(`<mi>A</mi><mo>=</mo><mrow><mo>(</mo>${t}<mo>)</mo></mrow>`)).toBe('A=\\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}');
    });

    it('{ before a table with no (or an empty) closing fence → cases', () => {
        const t = '<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mi>x</mi><mo>&gt;</mo><mn>0</mn></mtd></mtr><mtr><mtd><mn>0</mn></mtd><mtd><mtext>otherwise</mtext></mtd></mtr></mtable>';
        const cases = '\\begin{cases}1 & x>0 \\\\ 0 & \\text{otherwise}\\end{cases}';
        expect(tex(`<mi>f</mi><mo>=</mo><mrow><mo>{</mo>${t}</mrow>`)).toBe(`f=${cases}`);
        expect(tex(`<mrow><mo>{</mo>${t}<mo fence="true" stretchy="true"></mo></mrow>`)).toBe(cases);
        expect(tex(`<mo>{</mo>${t}<mo>}</mo>`)).toBe(cases.replace(/cases/g, 'Bmatrix'));
    });

    it('mismatched fences around a table stay literal', () => {
        const t = '<mtable><mtr><mtd><mn>1</mn></mtd></mtr></mtable>';
        expect(tex(`<mo>(</mo>${t}<mo>]</mo>`)).toBe('(\\begin{matrix}1\\end{matrix}]');
    });

    it('mlabeledtr drops its label cell', () => {
        expect(tex('<mtable><mlabeledtr><mtd><mtext>(1)</mtext></mtd><mtd><mi>x</mi></mtd></mlabeledtr></mtable>'))
            .toBe('\\begin{matrix}x\\end{matrix}');
    });

    it('mfenced: default ( ) and comma separators; custom fences; a table inside picks the env', () => {
        expect(tex('<mfenced><mi>a</mi><mi>b</mi></mfenced>')).toBe('(a,b)');
        expect(tex('<mfenced open="{" close="}" separators=";"><mi>a</mi><mi>b</mi></mfenced>')).toBe('\\{a;b\\}');
        expect(tex('<mfenced open="[" close="]"><mtable><mtr><mtd><mi>x</mi></mtd></mtr></mtable></mfenced>'))
            .toBe('\\begin{bmatrix}x\\end{bmatrix}');
    });

    it('mathvariants', () => {
        expect(tex('<mi mathvariant="bold">x</mi>')).toBe('\\mathbf{x}');
        expect(tex('<mi mathvariant="script">L</mi>')).toBe('\\mathcal{L}');
        expect(tex('<mi mathvariant="fraktur">g</mi>')).toBe('\\mathfrak{g}');
        expect(tex('<mi mathvariant="normal">d</mi>')).toBe('\\mathrm{d}');
        expect(tex('<mi mathvariant="normal">∞</mi>')).toBe('\\infty');
        expect(tex('<mstyle mathvariant="bold"><mi>x</mi><mi>y</mi></mstyle>')).toBe('\\mathbf{x}\\mathbf{y}');
    });

    it('mtext → \\text{} with LaTeX specials escaped; blank mtext → nothing', () => {
        expect(tex('<mtext>if </mtext><mi>x</mi>')).toBe('\\text{if }x');
        expect(tex('<mtext>50% & {x}</mtext>')).toBe('\\text{50\\% \\& \\{x\\}}');
        expect(tex('<mi>a</mi><mtext></mtext><mi>b</mi>')).toBe('ab');
    });

    it('mspace by width', () => {
        expect(tex('<mi>a</mi><mspace width="0.167em"></mspace><mi>b</mi>')).toBe('a\\,b');
        expect(tex('<mi>a</mi><mspace width="1em"></mspace><mi>b</mi>')).toBe('a\\quad b');
        expect(tex('<mi>a</mi><mspace width="2em"></mspace><mi>b</mi>')).toBe('a\\qquad b');
        expect(tex('<mi>a</mi><mspace width="-0.167em"></mspace><mi>b</mi>')).toBe('a\\!b');
        expect(tex('<mi>a</mi><mspace></mspace><mi>b</mi>')).toBe('ab');
        expect(tex('<mi>a</mi><mspace linebreak="newline"></mspace><mi>b</mi>')).toBe('a\\\\b');
    });

    it('mphantom → \\phantom; maction → its selected child', () => {
        expect(tex('<mphantom><mi>x</mi></mphantom>')).toBe('\\phantom{x}');
        expect(tex('<mphantom></mphantom><mo>=</mo><mi>b</mi>')).toBe('=b');
        expect(tex('<maction actiontype="toggle" selection="2"><mi>a</mi><mi>b</mi></maction>')).toBe('b');
        expect(tex('<maction actiontype="tooltip"><mi>a</mi><mtext>tip</mtext></maction>')).toBe('a');
    });
});

describe('mathmlToLatex — tokens and spacing', () => {
    it('Greek and operator symbols map through symbols.ts', () => {
        expect(tex('<mi>α</mi><mo>≤</mo><mi>β</mi>')).toBe('\\alpha\\le\\beta');
        expect(tex('<mn>2</mn><mo>×</mo><mn>3</mn><mo>−</mo><mn>1</mn>')).toBe('2\\times3-1');
        expect(tex('<mi>x</mi><mo>∈</mo><mi mathvariant="double-struck">R</mi>')).toBe('x\\in\\mathbb{R}');
    });

    it('extra operators, arrows and relations', () => {
        expect(tex('<mi>A</mi><mo>⊇</mo><mi>B</mi><mo>↦</mo><mi>C</mi><mo>≅</mo><mi>D</mi>')).toBe('A\\supseteq B\\mapsto C\\cong D');
        expect(tex('<mi>p</mi><mo>⟹</mo><mi>q</mi><mo>∘</mo><mi>r</mi>')).toBe('p\\implies q\\circ r');
        expect(tex('<mo>∀</mo><mi>x</mi><mo>∃</mo><mi>y</mi>')).toBe('\\forall x\\exists y');
    });

    it('a control word gets one space only before a letter', () => {
        expect(tex('<mi>π</mi><mi>r</mi>')).toBe('\\pi r');
        expect(tex('<mi>π</mi><mn>2</mn>')).toBe('\\pi2');
        expect(tex('<mi>π</mi><mo>+</mo><mi>θ</mi>')).toBe('\\pi+\\theta');
    });

    it('double-struck letters written as Unicode', () => {
        expect(tex('<mo>ℝ</mo><mo>,</mo>')).toBe('\\mathbb{R},');
        expect(tex('<mi mathvariant="double-struck">ℕ</mi>')).toBe('\\mathbb{N}');
    });

    it('invisible operators are dropped', () => {
        expect(tex('<mi>f</mi><mo>⁡</mo><mo>(</mo><mi>x</mi><mo>)</mo><mo>⁢</mo><mi>y</mi>')).toBe('f(x)y');
    });

    it('known function names become commands; other multi-letter identifiers \\mathrm', () => {
        expect(tex('<mi>sin</mi><mo>⁡</mo><mi>x</mi>')).toBe('\\sin x');
        expect(tex('<mo>max</mo><mi>f</mi>')).toBe('\\max f');
        expect(tex('<mi>var</mi>')).toBe('\\mathrm{var}');
    });

    it('LaTeX specials in tokens are escaped', () => {
        expect(tex('<mo>{</mo><mi>x</mi><mo>}</mo>')).toBe('\\{x\\}');
        expect(tex('<mo>%</mo><mo>#</mo><mo>&amp;</mo>')).toBe('\\%\\#\\&');
        expect(tex('<mi>x</mi><mo>′</mo>')).toBe("x'");
    });

    it('whitespace around token text is ignored', () => {
        expect(tex('<mi> x </mi>\n  <mo> + </mo> <mn> 1 </mn>')).toBe('x+1');
    });
});

// Final review: `\\ [` reads as a row break with an optional `[len]`
// argument (and `\\*` as the starred break) — a row starting with `[` or `*`
// gets an empty group first.
describe('mathmlToLatex — row breaks before [ and *', () => {
    const cell = (inner: string) => `<mtd>${inner}</mtd>`;
    const tr = (...cells: string[]) => `<mtr>${cells.join('')}</mtr>`;

    it('a row whose first cell starts with [ is preceded by \\\\ {}', () => {
        const t = `<mtable>${tr(cell('<mi>a</mi>'))}${tr(cell('<mo>[</mo><mi>b</mi><mo>]</mo>'))}</mtable>`;
        expect(tex(t)).toBe('\\begin{matrix}a \\\\ {}[b]\\end{matrix}');
    });

    it('a row whose first cell starts with * gets the same guard', () => {
        const t = `<mtable>${tr(cell('<mi>a</mi>'))}${tr(cell('<mo>*</mo><mi>b</mi>'))}</mtable>`;
        expect(tex(t)).toBe('\\begin{matrix}a \\\\ {}*b\\end{matrix}');
    });

    it('other rows keep the plain separator', () => {
        const t = `<mtable>${tr(cell('<mi>a</mi>'))}${tr(cell('<mi>b</mi>'))}</mtable>`;
        expect(tex(t)).toBe('\\begin{matrix}a \\\\ b\\end{matrix}');
    });
});

describe('mathmlToLatex — valid LaTeX only (review fix round 1)', () => {
    it('Latin-look-alike Greek capitals → upright Latin, never \\Alpha', () => {
        expect(tex('<mi mathvariant="normal">Α</mi><mo>+</mo><mi>Β</mi>')).toBe('\\mathrm{A}+\\mathrm{B}');
        expect(tex('<mi>Ο</mi><mi>ο</mi><mi>Χ</mi>')).toBe('\\mathrm{O}o\\mathrm{X}');
    });

    it('ε/φ are the variant shapes; ϵ/ϕ the plain ones', () => {
        expect(tex('<mi>φ</mi><mo>+</mo><mi>ε</mi><mo>+</mo><mi>ϕ</mi><mo>+</mo><mi>ϵ</mi>'))
            .toBe('\\varphi+\\varepsilon+\\phi+\\epsilon');
    });

    it('a prime-only superscript attaches to the base: f\', f\'\'(x), f\'\'\'', () => {
        expect(tex('<msup><mi>f</mi><mo>′</mo></msup>')).toBe("f'");
        expect(tex('<msup><mi>f</mi><mo>″</mo></msup><mo>(</mo><mi>x</mi><mo>)</mo>')).toBe("f''(x)");
        expect(tex('<msup><mi>f</mi><mrow><mo>′</mo><mo>′</mo><mo>′</mo></mrow></msup>')).toBe("f'''");
        expect(tex("<msup><mi>g</mi><mo>'</mo></msup>")).toBe("g'");
        expect(tex('<msubsup><mi>y</mi><mi>i</mi><mo>′</mo></msubsup>')).toBe("y_{i}'");
        // y'^2 renders as <msup>y<mrow>′ 2</mrow></msup>; `f^{'2}` would raise the prime twice.
        expect(tex('<msup><mi>f</mi><mrow><mo>′</mo><mn>2</mn></mrow></msup>')).toBe("f'^{2}");
    });

    it('no double superscripts: ° or a lone prime after a scripted piece gets an empty base', () => {
        expect(tex('<msup><mi>x</mi><mn>2</mn></msup><mo>°</mo>')).toBe('x^{2}{}^{\\circ}');
        expect(tex('<msup><mi>x</mi><mn>2</mn></msup><mo>′</mo>')).toBe("x^{2}{}'");
        expect(tex('<msup><mi>x</mi><mrow><mfrac><mn>1</mn><mn>2</mn></mfrac></mrow></msup><mo>°</mo>')).toBe('x^{\\frac{1}{2}}{}^{\\circ}');
        expect(tex('<msub><mi>x</mi><mn>2</mn></msub><mo>°</mo>')).toBe('x_{2}^{\\circ}');
        expect(tex('<mn>90</mn><mo>°</mo>')).toBe('90^{\\circ}');
        expect(tex('<mi>x</mi><mo>′</mo><mo>′</mo>')).toBe("x''");
    });

    it('a newline before [ or * is not read as \\\\[dimen] / \\\\*', () => {
        expect(tex('<mi>a</mi><mspace linebreak="newline"></mspace><mo>[</mo><mi>b</mi><mo>]</mo>')).toBe('a\\\\{}[b]');
        expect(tex('<mi>a</mi><mspace linebreak="newline"></mspace><mo>*</mo>')).toBe('a\\\\{}*');
        expect(tex('<mi>a</mi><mspace linebreak="newline"></mspace><mo>∗</mo>')).toBe('a\\\\\\ast');
        expect(tex('<mo>\\</mo><mo>[</mo>')).toBe('\\backslash[');
    });

    it('a control word is separated from any following letter, not just ASCII', () => {
        expect(tex('<mi>λ</mi><mi>д</mi>')).toBe('\\lambda д');
        expect(tex('<mi>λ</mi><mi>é</mi>')).toBe('\\lambda é');
    });
});

describe('mathmlToLatex — degradation', () => {
    it('unknown elements give their text and are listed once each, in order', () => {
        const r = mathmlToLatex(math('<mmultiscripts><mi>F</mi><mn>1</mn><none/></mmultiscripts><mo>+</mo><menclose><mi>a</mi></menclose><merror><mtext>oops</mtext></merror><menclose><mi>b</mi></menclose>'));
        expect(r.latex).toBe('F1+aoopsb');
        expect(r.degraded).toEqual(['mmultiscripts', 'menclose', 'merror']);
    });

    it('a degraded element nested inside a supported one is still reported', () => {
        expect(mathmlToLatex(math('<mfrac><menclose><mi>a</mi></menclose><mi>b</mi></mfrac>')))
            .toEqual({ latex: '\\frac{a}{b}', degraded: ['menclose'] });
    });

    it('empty or invisible-only math → empty latex', () => {
        expect(mathmlToLatex(math('')).latex).toBe('');
        expect(mathmlToLatex(math('<mo>⁡</mo>')).latex).toBe('');
    });

    it('a missing child in a script element does not throw', () => {
        expect(tex('<msup><mi>x</mi></msup>')).toBe('x^{}');
        expect(tex('<mfrac><mi>a</mi></mfrac>')).toBe('\\frac{a}{}');
    });
});

describe('mathmlToLatex — real MathJax assistive MathML', () => {
    it('Jupyter Book integral (MathJax 3.2.2)', () => {
        const m = math('<msubsup><mo data-mjx-texclass="OP">∫</mo><mn>0</mn><mi mathvariant="normal">∞</mi></msubsup><mfrac><msup><mi>x</mi><mn>3</mn></msup><mrow><msup><mi>e</mi><mi>x</mi></msup><mo>−</mo><mn>1</mn></mrow></mfrac><mstyle scriptlevel="0"><mspace width="0.167em"></mspace></mstyle><mi>d</mi><mi>x</mi><mo>=</mo><mfrac><msup><mi>π</mi><mn>4</mn></msup><mn>15</mn></mfrac>', 'display="block"');
        expect(mathmlToLatex(m)).toEqual({ latex: '\\int_{0}^{\\infty}\\frac{x^{3}}{e^{x}-1}\\,dx=\\frac{\\pi^{4}}{15}', degraded: [] });
    });
});
