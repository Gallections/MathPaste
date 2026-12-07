import { describe, it, expect } from 'vitest';
import { latexToTypst } from './latexToTypst';

const text = (latex: string) => latexToTypst(latex).text;

/** Asserts an exact conversion with nothing degraded. */
function exact(latex: string, typst: string) {
    expect(latexToTypst(latex)).toEqual({ text: typst, degraded: [] });
}

describe('latexToTypst — pinned rules (Task 17 brief)', () => {
    it('adjacent letters are separate variables', () => exact('ab', 'a b'));
    it('\\frac', () => exact('\\frac{a}{b}', 'frac(a, b)'));
    it('\\sqrt', () => exact('\\sqrt{x}', 'sqrt(x)'));
    it('\\sqrt with an index', () => exact('\\sqrt[n]{x}', 'root(n, x)'));
    it('single-token superscript', () => exact('x^{2}', 'x^2'));
    it('multi-token superscript is parenthesised', () => exact('x^{ab}', 'x^(a b)'));
    it('greek', () => exact('\\alpha', 'alpha'));
    it('\\mathbb{R}', () => exact('\\mathbb{R}', 'RR'));
    // Ruling R25: \mathbf is upright bold (Typst's bold keeps letters italic).
    it('\\mathbf', () => exact('\\mathbf{v}', 'upright(bold(v))'));
    it('\\text', () => exact('\\text{if}', '"if"'));
    it('sum with limits', () => exact('\\sum_{i=1}^{n}', 'sum_(i=1)^n'));
    it('\\int', () => exact('\\int', 'integral'));
    it('\\infty', () => exact('\\infty', 'infinity'));
    it('\\cdot', () => exact('\\cdot', 'dot'));
    it('\\times', () => exact('\\times', 'times'));
    it('\\le', () => exact('\\le', '<='));
    it('\\ne', () => exact('\\ne', '!='));
    it('\\to', () => exact('\\to', '->'));
    it('\\in', () => exact('\\in', 'in'));
    it('\\left( … \\right)', () => exact('\\left( x+1 \\right)', 'lr(( x+1 ))'));
    it('pmatrix', () => exact('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', 'mat(delim: "(", a, b; c, d)'));
    it('aligned keeps & and maps \\\\ to \\', () =>
        exact('\\begin{aligned}a&=b\\\\c&=d\\end{aligned}', 'a &=b \\ c &=d'));
    // Ruling R26: a Typst string (not a bare name) so the paste still compiles.
    it('unknown command: quoted name, reported', () => {
        expect(latexToTypst('\\foo x')).toEqual({ text: '"foo" x', degraded: ['\\foo'] });
    });
});

describe('latexToTypst — symbols', () => {
    it('lower and upper greek', () => exact('\\beta\\Gamma\\omega\\Omega', 'beta Gamma omega Omega'));

    // Typst: `epsilon` is ε (U+03B5) = LaTeX \varepsilon; `epsilon.alt` is ϵ
    // (U+03F5) = LaTeX \epsilon. Likewise `phi` is φ (= \varphi), `phi.alt` ϕ (= \phi).
    it('greek variants follow the glyphs, not the names', () => {
        exact('\\epsilon', 'epsilon.alt');
        exact('\\varepsilon', 'epsilon');
        exact('\\phi', 'phi.alt');
        exact('\\varphi', 'phi');
        exact('\\vartheta', 'theta.alt');
        exact('\\varrho', 'rho.alt');
        exact('\\varpi', 'pi.alt');
        exact('\\varsigma', 'sigma.alt');
        exact('\\varkappa', 'kappa.alt');
    });

    it('relations', () => {
        exact('a\\geq b', 'a>=b');
        exact('a\\approx b', 'a approx b');
        exact('a\\equiv b', 'a equiv b');
        exact('a\\sim b', 'a tilde.op b');
        exact('a\\subseteq b', 'a subset.eq b');
        exact('a\\notin b', 'a in.not b');
        exact('a\\propto b', 'a prop b');
        exact('a\\ll b', 'a lt.double b');
        exact('a\\perp b', 'a perp b');
    });

    it('\\not before a relation picks the negated symbol', () => {
        exact('a\\not= b', 'a!=b');
        exact('a\\not\\in b', 'a in.not b');
        exact('a\\not\\subset b', 'a subset.not b');
    });

    it('arrows', () => {
        exact('\\Rightarrow', 'arrow.r.double');
        exact('\\implies', 'arrow.r.double.long');
        exact('\\iff', 'arrow.l.r.double.long');
        exact('\\leftarrow', 'arrow.l');
        exact('\\mapsto', 'arrow.r.bar');
        exact('\\longrightarrow', 'arrow.r.long');
    });

    it('operators and misc', () => {
        exact('a\\pm b', 'a plus.minus b');
        exact('A\\cup B\\cap C', 'A union B inter C');
        exact('\\partial f', 'partial f');
        exact('\\nabla\\forall\\exists', 'nabla forall exists');
        exact('\\emptyset', 'emptyset');
        exact('\\hbar', 'planck');
        exact('\\langle x\\rangle', 'chevron.l x chevron.r');
        exact('a\\circ b', 'a compose b');
        exact('a\\oplus b', 'a plus.o b');
    });

    it('dots', () => {
        exact('\\cdots', 'dots.h.c');
        exact('\\ldots', 'dots.h');
        exact('\\dots', 'dots.h');
        exact('\\vdots', 'dots.v');
        exact('\\ddots', 'dots.down');
    });

    it('big operators', () => {
        exact('\\prod_{k}', 'product_k');
        exact('\\iint', 'integral.double');
        exact('\\oint', 'integral.cont');
        exact('\\bigcup_{i}A_i', 'union.big_i A_i');
    });

    it('escapes Typst-special characters', () => {
        exact('a/b', 'a\\/b');
        exact('\\#\\$\\&\\%\\_', '\\#\\$\\&%\\_');
    });

    it('braces are plain delimiters', () => exact('\\{x\\}', '{x}'));
});

describe('latexToTypst — structure', () => {
    it('nested fractions', () => exact('\\frac{1}{\\frac{a}{b}+1}', 'frac(1, frac(a, b)+1)'));
    it('\\dfrac and \\tfrac are fractions', () => {
        exact('\\dfrac{a}{b}', 'frac(a, b)');
        exact('\\tfrac12', 'frac(1, 2)');
    });
    it('\\binom', () => exact('\\binom{n}{k}', 'binom(n, k)'));

    it('scripts: subscript, both, and order', () => {
        exact('x_1', 'x_1');
        exact('x_{10}', 'x_10');
        exact('x_{i,j}', 'x_(i,j)');
        exact('x^{-1}', 'x^(-1)');
        exact('x^2_i', 'x_i^2');
        exact('e^{i\\pi}', 'e^(i pi)');
        exact('x^\\alpha', 'x^alpha');
    });

    it('LaTeX one-token script binds only the first digit', () => exact('x^10', 'x^1 0'));

    it('primes', () => {
        exact("f'(x)", "f'(x)");
        exact('f(x)', 'f(x)');
        exact('x_1(a)', 'x_1 (a)');
        exact('(a)(b)', '(a) (b)');
        exact("f''", "f''");
        exact('f^{\\prime}', "f'");
    });

    it('empty base keeps prescripts attachable', () => exact('{}^{14}C', '""^14 C'));

    it('a scripted multi-token group uses attach', () => exact('{a+b}^2', 'attach(a+b, t: 2)'));

    it('functions and operator names', () => {
        exact('\\sin x', 'sin x');
        exact('\\log_2 n', 'log_2 n');
        exact('\\lim_{x\\to 0} f', 'lim_(x->0) f');
        exact('\\operatorname{f}(x)', 'op("f") (x)');
        exact('\\operatorname*{argmax}_x', 'op("argmax", limits: #true)_x');
        exact('a\\bmod b', 'a mod b');
        exact('a\\pmod{n}', 'a quad (mod n)');
    });

    it('single-letter function application stays tight after other pieces', () => {
        exact('P(A)P(B)', 'P(A) P(B)');
        exact('\\frac{1}{2}f(x)', 'frac(1, 2) f(x)');
        exact('E[X]', 'E [X]');
    });

    it('TeX infix fractions', () => {
        exact('{a \\over b}', 'frac(a, b)');
        exact('x = {-b \\pm c \\over 2a}', 'x=frac(-b plus.minus c, 2 a)');
        exact('{n \\choose k}', 'binom(n, k)');
        exact('{a,b \\over c}', 'frac(a\\,b, c)');
        expect(latexToTypst('{a \\atop b}')).toEqual({ text: 'frac(a, b)', degraded: ['\\atop'] });
    });

    it('a symbol name is never called by a following parenthesis', () => {
        exact('a\\cdot(b+c)', 'a dot (b+c)');
        exact('\\alpha(x)', 'alpha (x)');
    });

    it('fonts', () => {
        exact('\\mathbb{N}', 'NN');
        exact('\\mathbb{1}', 'bb(1)');
        exact('\\mathrm{d}x', 'upright(d) x');
        exact('\\mathrm{Var}', 'upright("Var")');
        exact('\\mathcal{O}', 'cal(O)');
        exact('\\mathfrak{g}', 'frak(g)');
        exact('\\mathsf{A}', 'upright(sans(A))');
        exact('\\mathtt{x}', 'mono(x)');
        exact('\\mathit{x}', 'italic(x)');
        exact('\\boldsymbol{\\mu}', 'bold(mu)');
    });

    it('accents', () => {
        exact('\\hat{x}', 'hat(x)');
        exact('\\bar{x}', 'macron(x)');
        exact('\\vec{v}', 'arrow(v)');
        exact('\\tilde{a}', 'tilde(a)');
        exact('\\dot{x}', 'dot(x)');
        exact('\\ddot{x}', 'dot.double(x)');
        exact('\\overline{AB}', 'overline(A B)');
        exact('\\underline{x}', 'underline(x)');
        exact('\\widehat{xy}', 'hat(x y)');
    });

    it('braces with annotations', () => {
        exact('\\underbrace{a+b}_{n}', 'underbrace(a+b, n)');
        exact('\\overbrace{a}^{k}', 'overbrace(a, k)');
    });

    it('\\overset / \\underset / \\stackrel', () => {
        exact('\\overset{!}{=}', 'limits(=)^(!)');
        exact('\\underset{x}{\\max}', 'limits(max)_x');
        exact('\\stackrel{\\text{def}}{=}', 'limits(=)^"def"');
    });

    it('text: quotes and backslashes are escaped, spaces kept', () => {
        exact('\\text{say "hi"}', '"say \\"hi\\""');
        exact('x\\text{ if }y', 'x " if " y');
        exact('\\textbf{bold}', 'bold("bold")');
        exact('\\text{for $x>0$}', '"for " x>0');
    });

    it('spacing', () => {
        exact('a\\,b', 'a thin b');
        exact('a\\:b', 'a med b');
        exact('a\\;b', 'a thick b');
        exact('a\\quad b', 'a quad b');
        exact('a\\qquad b', 'a wide b');
        exact('a\\ b', 'a space b');
        exact('a\\!b', 'a b');
    });

    it('presentational commands are dropped silently', () => {
        exact('\\displaystyle\\sum\\limits_{i}\\bigl(x\\bigr)', 'sum_i (x)');
    });

    it('\\left/\\right variants', () => {
        exact('\\left[ x \\right]', 'lr([ x ])');
        exact('\\left| x \\right|', 'lr(| x |)');
        exact('\\left. x \\right|', 'lr(x |)');
        exact('\\left\\{ x \\right.', 'lr(\\{ x)');
        // Mismatched pair: both escaped, so Typst never pairs them with the call's own parens.
        exact('\\left[ 0,1 \\right)', 'lr(\\[ 0\\,1 \\))');
        exact('\\left\\langle x \\right\\rangle', 'lr(chevron.l x chevron.r)');
        exact('\\left\\| x \\right\\|', 'lr(bar.v.double x bar.v.double)');
        exact('\\left( a \\middle| b \\right)', 'lr(( a mid(|) b ))');
    });

    it('commas and semicolons inside call arguments are escaped', () => {
        exact('\\frac{a,b}{c}', 'frac(a\\,b, c)');
        exact('\\sqrt{a;b}', 'sqrt(a\\;b)');
    });

    it('unbalanced brackets inside a call argument are escaped', () => {
        exact('\\frac{[0,1)}{2}', 'frac(\\[0\\,1\\), 2)');
        exact('\\frac{f(x,y)}{2}', 'frac(f(x\\,y), 2)');
        exact('\\frac{(a}{2}', 'frac(\\(a, 2)');
    });
});

describe('latexToTypst — environments', () => {
    it('matrix delimiters', () => {
        exact('\\begin{bmatrix}1&0\\\\0&1\\end{bmatrix}', 'mat(delim: "[", 1, 0; 0, 1)');
        exact('\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}', 'mat(delim: "|", a, b; c, d)');
        exact('\\begin{Vmatrix}a\\end{Vmatrix}', 'mat(delim: "‖", a)');
        exact('\\begin{Bmatrix}a\\end{Bmatrix}', 'mat(delim: "{", a)');
        exact('\\begin{matrix}a&b\\end{matrix}', 'mat(delim: #none, a, b)');
    });

    it('trailing row break and empty cells', () => {
        exact('\\begin{pmatrix}a&\\\\c&d\\\\\\end{pmatrix}', 'mat(delim: "(", a, ""; c, d)');
    });

    it('cells escape commas', () => exact('\\begin{pmatrix}f(a,b)\\end{pmatrix}', 'mat(delim: "(", f(a\\,b))'));

    it('cases', () => {
        exact(
            'f(x)=\\begin{cases}1 & x>0\\\\0 & \\text{otherwise}\\end{cases}',
            'f(x)=cases(1 &x>0, 0 &"otherwise")',
        );
    });

    it('align*, gathered and split behave like aligned', () => {
        exact('\\begin{align*}x&=1\\end{align*}', 'x &=1');
        exact('\\begin{gathered}a\\\\b\\end{gathered}', 'a \\ b');
        exact('\\begin{split}a&=b\\end{split}', 'a &=b');
    });

    it('array without rules becomes a delimiter-less matrix', () => {
        exact('\\begin{array}{cc}a&b\\\\c&d\\end{array}', 'mat(delim: #none, a, b; c, d)');
    });

    it('array with a uniform l or r column spec aligns the matrix', () => {
        exact('\\begin{array}{ll}a&b\\end{array}', 'mat(delim: #none, align: left, a, b)');
        exact('\\begin{array}{rr}a&b\\end{array}', 'mat(delim: #none, align: right, a, b)');
        exact('\\begin{array}{ c c }a&b\\end{array}', 'mat(delim: #none, a, b)');
    });

    it('array with mixed or non-l/c/r column alignment is reported', () => {
        expect(latexToTypst('\\begin{array}{lc}a&b\\end{array}')).toEqual({
            text: 'mat(delim: #none, a, b)', degraded: ['\\begin{array}'],
        });
        expect(latexToTypst('\\begin{array}{p{2cm}c}a&b\\end{array}').degraded).toEqual(['\\begin{array}']);
    });

    it('array with vertical rules is reported', () => {
        expect(latexToTypst('\\begin{array}{c|c}a&b\\end{array}')).toEqual({
            text: 'mat(delim: #none, a, b)', degraded: ['\\begin{array}'],
        });
    });

    it('nested matrix inside \\left…\\right', () => {
        exact('\\left(\\begin{matrix}a\\end{matrix}\\right)', 'lr(( mat(delim: #none, a) ))');
    });

    it('unknown environment is flattened and reported', () => {
        expect(latexToTypst('\\begin{weird}a&b\\end{weird}')).toEqual({
            text: 'a &b', degraded: ['\\begin{weird}'],
        });
    });
});

describe('latexToTypst — degradation', () => {
    it('reports each distinct unknown command once, in first-seen order', () => {
        expect(latexToTypst('\\foo a \\bar{b} \\baz \\foo').degraded).toEqual(['\\foo', '\\baz']);
    });

    it('unknown command with a braced argument keeps the argument', () => {
        expect(latexToTypst('\\foo{x}')).toEqual({ text: '"foo" x', degraded: ['\\foo'] });
    });

    it('unknown delimiter after \\left is quoted and reported', () => {
        expect(latexToTypst('\\left\\foo x \\right)')).toEqual({ text: 'lr("foo" x \\))', degraded: ['\\foo'] });
    });

    it('\\operatorname with a nested command converts its argument', () => {
        exact('\\operatorname{\\mathrm{sgn}}(x)', 'op(upright("sgn")) (x)');
        exact('\\operatorname{\\mathbb{E}}[X]', 'op(EE) [X]');
        exact('\\operatorname{arg\\,max}', 'op("arg max")');
        exact('\\operatorname*{\\mathcal{L}}_x', 'op(cal(L), limits: #true)_x');
    });

    it('\\triangleq', () => exact('a\\triangleq b', 'a eq.delta b'));

    it('text-mode accents become Unicode characters', () => {
        exact("\\text{caf\\'e}", '"café"');
        exact('\\text{na\\"{i}ve \\`a \\^o \\~n \\c{c} \\v{s} \\={a} \\u{g} \\H{o} \\r{a} \\.{z}}',
            '"naïve à ô ñ ç š ā ğ ő å ż"');
        exact("\\text{\\'{\\i}}", '"í"');
    });

    it('unknown text-mode commands are reported', () => {
        expect(latexToTypst('\\text{\\weird x}')).toEqual({ text: '" x"', degraded: ['\\weird'] });
        expect(latexToTypst('\\text{\\k{a}}').degraded).toEqual(['\\k']);
    });

    it('commands Typst cannot express are reported', () => {
        expect(latexToTypst('\\color{red}{x}').degraded).toEqual(['\\color']);
        expect(latexToTypst('\\tag{1} x').degraded).toEqual(['\\tag']);
    });

    it('trims whitespace and handles empty input', () => {
        exact('  x  ', 'x');
        exact('', '');
    });

    it('never throws on unbalanced input', () => {
        expect(() => latexToTypst('\\frac{a')).not.toThrow();
        expect(() => latexToTypst('}{x^')).not.toThrow();
        expect(() => latexToTypst('\\left(')).not.toThrow();
        expect(() => latexToTypst('\\begin{pmatrix}a')).not.toThrow();
        expect(text('\\frac{a')).toBe('frac(a, "")');
    });
});
