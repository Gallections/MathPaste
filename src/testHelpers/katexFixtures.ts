// KaTeX DOM builders shared by the renderer tests. Same shapes as the
// fixtures in domUtils.test.ts.

function makeAnnotatedMath(latex: string, display?: string): HTMLElement {
    const math = document.createElement('math');
    if (display) math.setAttribute('display', display);
    const annotation = document.createElement('annotation');
    annotation.setAttribute('encoding', 'application/x-tex');
    annotation.textContent = latex;
    math.appendChild(annotation);
    return math;
}

/** `.katex > .katex-mathml > math > annotation` (inline). */
export function makeKatexInline(latex: string): HTMLElement {
    const katex = document.createElement('span');
    katex.className = 'katex';
    const mathml = document.createElement('span');
    mathml.className = 'katex-mathml';
    mathml.appendChild(makeAnnotatedMath(latex));
    katex.appendChild(mathml);
    return katex;
}

/** `.katex-display > .katex > .katex-mathml > math > ... annotation` (block). */
export function makeKatexDisplay(latex: string): HTMLElement {
    const display = document.createElement('span');
    display.className = 'katex-display';
    display.appendChild(makeKatexInline(latex));
    return display;
}

/** ChatGPT-style `.katex > math[display="block"] > ... annotation` (no `.katex-display`). */
export function makeChatGptStyleBlock(latex: string): HTMLElement {
    const katex = document.createElement('span');
    katex.className = 'katex';
    katex.appendChild(makeAnnotatedMath(latex, 'block'));
    return katex;
}

/** `mjx-container[display]` with assistive MathML carrying a TeX annotation. */
export function makeMjxDisplay(latex: string): HTMLElement {
    const container = document.createElement('mjx-container');
    container.setAttribute('display', 'true');
    const assistive = document.createElement('mjx-assistive-mml');
    assistive.appendChild(makeAnnotatedMath(latex));
    container.appendChild(assistive);
    return container;
}

/** KaTeX `output: 'html'` render of `\frac{d}{dx}` — no annotation anywhere. */
export const KATEX_HTML_ONLY_FRAC =
    '<span class="katex"><span class="katex-html" aria-hidden="true"><span class="base">' +
    '<span class="mfrac"><span class="vlist-t vlist-t2"><span class="vlist-r"><span class="vlist" style="height:1.3714em;">' +
    '<span style="top:-3.23em;"><span class="pstrut" style="height:3em;"></span>' +
    '<span class="mord"><span class="mord mathnormal">d</span></span></span>' +
    '<span style="top:-2.314em;"><span class="pstrut" style="height:3em;"></span>' +
    '<span class="mord"><span class="mord mathnormal">d</span><span class="mord mathnormal">x</span></span></span>' +
    '</span></span></span></span></span></span></span>';

/** Parses an HTML string into a detached element (first element child of a div). */
export function htmlToElement(html: string): HTMLElement {
    const div = document.createElement('div');
    div.innerHTML = html;
    return div.firstElementChild as HTMLElement;
}
