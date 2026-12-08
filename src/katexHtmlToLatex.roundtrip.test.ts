// Round-trip regression suite for the KaTeX HTML-only reconstruction (the
// ChatGPT-style fallback, also feeding Word output). Each source is rendered
// by real KaTeX — both 0.16 (`.base`, `.root`, `.accent` …) and 0.19+
// (`.katex-base`, `.katex-root`, `.katex-accent` …) — reconstructed, rendered
// again, and the two renders must match glyph for glyph.
import { describe, it, expect } from 'vitest';
import { katexHtmlToLatex } from './katexHtmlToLatex';
import { roundTrip, type KatexVersion } from './testHelpers/katexRoundtrip';

const t = String.raw;

/** Sources found failing by the 2026-12-07 corpus audit, plus their neighbours. */
export const PROBES: string[] = [
    // scripts and fractions
    t`x_i^2`, t`x_{i}`, t`a_{ij}`, t`e^{i\pi}`, t`f'(x)`, t`x^{\frac{1}{2}}`,
    t`\frac{a}{b}`, t`\frac{1}{2}x`, t`\tfrac{1}{2}`, t`\dfrac{1}{2}`, t`\frac{\frac{a}{b}}{c}`,
    t`\binom{n}{k}`, t`\left( \frac{a}{b} \right)`, t`\left[ x^2 \right]`, t`\left\{ x \right.`,
    t`\left. \frac{df}{dx} \right|_{x=0}`, t`\bigl( x \bigr)`, t`\Bigl[ x \Bigr]`,
    // roots
    t`\sqrt{x}`, t`\sqrt[3]{x}`, t`\sqrt[n]{x^2+1}`, t`\sqrt{\vec{v}}`,
    // fonts and text
    t`\mathbf{x}`, t`\mathbf{F}=m\mathbf{a}`, t`\mathbb{R}`, t`\mathcal{L}`, t`\mathfrak{g}`, t`\mathsf{s}`,
    t`\mathtt{t}`, t`\mathit{i}`, t`\mathrm{d}x`, t`\boldsymbol{\mu}`, t`\text{if } x > 0`, t`\text{W/m}^{2}`,
    t`\textbf{b}`,
    // operators and limits
    t`\sin x`, t`\cos^2\theta`, t`\log_2 n`, t`\operatorname{f}(x)`, t`\operatorname{tr}(A)`,
    t`\lim_{x\to 0} f`, t`\max_{i} a_i`, t`\sum_{i=1}^n i`, t`\prod_{k} a_k`, t`\int_0^1 f\,dx`,
    t`\int\limits_a^b f`, t`\oint_C`, t`\sum\nolimits_i`, t`\operatorname*{argmax}_x f`,
    // accents and decorations
    t`\hat{x}`, t`\bar{x}`, t`\dot{x}`, t`\ddot{x}`, t`\tilde{x}`, t`\vec{v}`, t`\check{x}`, t`\breve{x}`,
    t`\acute{x}`, t`\grave{x}`, t`\mathring{x}`, t`\widehat{AB}`, t`\widetilde{AB}`, t`\overline{AB}`,
    t`\underline{x}`, t`\overrightarrow{AB}`, t`\overleftarrow{AB}`, t`\overleftrightarrow{AB}`,
    t`\overbrace{x+y}^{n}`, t`\underbrace{x+y}_{n}`, t`\dot{Q}`, t`\hat{\mathbf{n}}`,
    // arrows, boxes, symbols
    t`\xrightarrow{f}`, t`\xleftarrow{g}`, t`\xrightarrow[b]{a}`, t`\boxed{x}`, t`a\cdot b`, t`\partial_t u`,
    t`\infty`, t`\{a\}`, t`a \mid b`, t`\langle x\rangle`, t`|x|`, t`\|x\|`, t`\ell`, t`\nabla \times \mathbf{B}`,
    t`a\quad b`, t`a\qquad b`,
    // arrays
    t`\begin{pmatrix}a&b\\c&d\end{pmatrix}`, t`\begin{bmatrix}1&0\\0&1\end{bmatrix}`,
    t`\begin{cases}a&x\\b&y\end{cases}`, t`\begin{aligned}a&=b\\c&=d\end{aligned}`,
    t`\begin{vmatrix}a&b\\c&d\end{vmatrix}`,
    // tall delimiters (stacked glyph pieces / SVG)
    t`\left( \begin{matrix}a\\b\\c\\d\end{matrix} \right)`, t`\left\{ \begin{matrix}a\\b\\c\\d\end{matrix} \right.`,
    t`\left| \begin{matrix}a\\b\\c\\d\end{matrix} \right|`, t`\left\| x^{2^{2^2}} \right\|`, t`\left[ \frac{\frac{a}{b}}{\frac{c}{d}} \right]`,
    // second audit round: inner parens, \middle, symbols, misc constructs
    t`\left|f(t)e^{-st}\right|`, t`\exp\left(-1+\lambda_2(x-\mu)^2\right)`, t`\left( a \middle| b \right)`,
    t`\left\langle V'(X)\right\rangle`, t`\cfrac{1}{1+\cfrac{1}{2}}`, t`\stackrel{\mathcal{F}}{\longleftrightarrow}`,
    t`\mathop{\mathrm K}_{i=1}^{n}`, t`\cancel{5}`, t`\bcancel{5}`, t`\xcancel{ABC}`, t`a \bigm| b`, t`\Bigl| x \Bigr|`,
    t`\mathbf{\hat{e}}_i`, t`\boldsymbol{\dot q}`, t`a \ne 0`, t`a \not= b`, t`50\% \# \& \_ \$`, t`\lim\limits_x f`,
    t`\oiint_S`, t`\oiiint_V`, t`\text{\textbraceleft}`, t`\text{\textbraceright x}`, t`\text{50\% \& \$5 \#1 a\_b}`, t`\text{\(\frac a b\)}`, t`\text{if \(x>0\) then}`, t`\Box \hslash \lhd \models \nleqq \backslash`, t`\imath \jmath`,
];

describe.each<KatexVersion>(['16', '19'])('KaTeX %s HTML-only round trip', version => {
    describe.each([false, true])('display=%s', display => {
        it.each(PROBES)('%s', tex => {
            const r = roundTrip(tex, display, version, katexHtmlToLatex);
            expect(r, 'KaTeX rejected the probe itself').not.toBeNull();
            expect(r!.diff, `reconstructed as ${r!.rec}`).toBe('');
        });
    });
});
