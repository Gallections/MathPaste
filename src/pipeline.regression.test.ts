import { describe, it, expect, afterEach, vi } from 'vitest';
import { copyWith, resetMathpasteGlobals } from './testHelpers/copyHarness';

// Pins the copy pipeline's current output for every format x fixture so the
// renderer-adapter refactor cannot silently change behavior.

const FORMATS = [
    'math_paste_Obsidian', 'math_paste_LaTex', 'math_paste_MathJax', 'math_paste_Typst',
    'math_paste_MediaWiki', 'math_paste_AsciiMath', 'math_paste_Markdown', 'math_paste_Word',
    'math_paste_None',
];

const mathml = (tex: string, shown: string, display?: string) =>
    `<span class="katex-mathml"><math${display ? ` display="${display}"` : ''}><semantics><mrow><mi>${shown}</mi></mrow>` +
    `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>`;

const katexHtmlOnly =
    '<span class="katex"><span class="katex-html" aria-hidden="true"><span class="base">' +
    '<span class="mfrac"><span class="vlist-t vlist-t2"><span class="vlist-r"><span class="vlist" style="height:1.3714em;">' +
    '<span style="top:-3.23em;"><span class="pstrut" style="height:3em;"></span>' +
    '<span class="mord"><span class="mord mathnormal">d</span></span></span>' +
    '<span style="top:-2.314em;"><span class="pstrut" style="height:3em;"></span>' +
    '<span class="mord"><span class="mord mathnormal">d</span><span class="mord mathnormal">x</span></span></span>' +
    '</span></span></span></span></span></span></span>';

const fixtures: Record<string, { html: string; selectAll?: boolean }> = {
    katexDisplay: {
        html: `<span class="katex-display"><span class="katex">${mathml('\\frac{a}{b}+x^2', 'ab', 'block')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">ab</span></span></span></span></span>`,
    },
    katexInline: {
        html: `<span class="katex">${mathml('E=mc^2', 'E', undefined)}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">E</span></span></span></span>`,
    },
    chatgptStyle: {
        html: '<span class="katex"><math display="block"><semantics><mrow><mi>y</mi></mrow><annotation encoding="application/x-tex">\\sum_{i=1}^n i</annotation></semantics></math></span>',
    },
    katexHtmlOnly: {
        html: `<span class="katex-display">${katexHtmlOnly}</span>`,
    },
    mathjaxDisplayTex: {
        html: '<mjx-container class="MathJax" display="true"><mjx-math>x</mjx-math><mjx-assistive-mml><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\int_0^1 x\\,dx</annotation></semantics></math></mjx-assistive-mml></mjx-container>',
    },
    mathjaxNoAnnotation: {
        html: '<mjx-container class="MathJax" display="true"><mjx-math>z</mjx-math></mjx-container>',
    },
    proseMixed: {
        html: `<p>Given <span class="katex">${mathml('a^2', 'a')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">a</span></span></span></span> we get:</p>` +
            `<span class="katex-display"><span class="katex">${mathml('a^2+b^2=c^2', 'abc', 'block')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">abc</span></span></span></span></span><p>Done.</p>`,
    },
    partialSelection: {
        html: `<p>Intro text</p><span class="katex-display"><span class="katex">${mathml('x^2', 'x', 'block')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord mathnormal">x</span></span></span></span></span><p>Tail</p>`,
        selectAll: false,
    },
    partialSelectionHtmlOnly: {
        html: `<p>Intro</p><span class="katex-display">${katexHtmlOnly}</span><p>Tail</p>`,
        selectAll: false,
    },
};

describe('copy pipeline regression snapshots', () => {
    afterEach(() => {
        resetMathpasteGlobals();
        vi.unstubAllGlobals();
    });

    for (const [name, fx] of Object.entries(fixtures)) {
        describe(name, () => {
            for (const format of FORMATS) {
                it(format, async () => {
                    const result = await copyWith(format, fx.html, fx.selectAll ?? true);
                    expect(result).toMatchSnapshot();
                });
            }
        });
    }
});
