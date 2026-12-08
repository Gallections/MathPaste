// ─── KaTeX rendered HTML → LaTeX ─────────────────────────────────────────────
// Reconstructs an approximate LaTeX source by walking KaTeX's own *visual*
// HTML output (the `.katex-html` tree) — used as a last-resort fallback when
// no `<annotation encoding="application/x-tex">` exists anywhere in the DOM.
// That happens when KaTeX is configured with `output: 'html'` (visual only,
// no MathML companion) — confirmed live: some renderers (e.g. ChatGPT, at
// least in some configurations) emit `.katex > .katex-html` with no
// `.katex-mathml` sibling, so there is no machine-readable LaTeX to read.
//
// This is inherently lossy — custom spacing, macros and colors disappear once
// rendered — but KaTeX's HTML builder uses a stable set of CSS classes for
// each construct, so fonts, scripts, limits, fractions, roots, accents,
// delimiters and arrays can be recovered. Every construct is checked by a
// render → reconstruct → re-render round trip against real KaTeX (both the
// 0.16 and the 0.19+ class names; 0.19 prefixes several with `katex-`).
// Anything unrecognized degrades to its content rather than being dropped.

import { SYMBOL_MAP, GREEK_MAP } from './symbols';
import { KATEX_AMS_SYMBOLS, KATEX_MAIN_SYMBOLS } from './katexSymbols';

/** KaTeX ≥ 0.19 prefixes some layout classes (`katex-base`, `katex-root`, …). */
function has(el: Element, cls: string): boolean {
    return el.classList.contains(cls) || el.classList.contains(`katex-${cls}`);
}

const childEls = (el: Element): Element[] => Array.from(el.children);
const childWith = (el: Element, cls: string): Element | undefined => childEls(el).find(c => has(c, cls));

/** Reads a KaTeX vlist entry's `top` inline-style value in em, e.g. "-2.314em" → -2.314. */
function topEm(el: Element): number {
    const m = /-?[\d.]+/.exec((el as HTMLElement).style?.top ?? '');
    return m ? parseFloat(m[0]) : 0;
}

/**
 * How far a vlist entry's content sits from the baseline, in em: negative is
 * raised, positive is lowered. KaTeX positions each entry with `top` measured
 * from the top of its `.pstrut` strut, so the strut height must be added back.
 */
function shiftEm(entry: Element): number {
    const strut = childWith(entry, 'pstrut') as HTMLElement | undefined;
    const m = /[\d.]+/.exec(strut?.style?.height ?? '');
    return topEm(entry) + (m ? parseFloat(m[0]) : 0);
}

interface Entry { el: Element; shift: number }

/** The positioned entries of an element's first vlist, highest on screen first. */
function stack(el: Element): Entry[] {
    const vlist = el.querySelector(':scope > .vlist-t > .vlist-r > .vlist, :scope > .vlist-t2 > .vlist-r > .vlist');
    if (!vlist) return [];
    return childEls(vlist)
        .filter(c => c.hasAttribute('style'))
        .map(c => ({ el: c, shift: shiftEm(c) }))
        .sort((a, b) => a.shift - b.shift);
}

/** The content of one vlist entry, with its layout-only `.pstrut` stripped. */
const entryContent = (entry: Element): Element[] => childEls(entry).filter(c => !has(c, 'pstrut'));

/** Math style of the surrounding context; decides \frac vs \tfrac/\dfrac and \limits. */
type Style = 'display' | 'text' | 'script';

interface Ctx { style: Style }

const smaller = (s: Style): Style => (s === 'display' ? 'text' : 'script');

/** True when `el` (or its only child chain) is a script-size `.sizing … mtight` wrapper. */
function isShrunk(nodes: Element[]): boolean {
    return nodes.length === 1 && has(nodes[0], 'sizing') && nodes[0].classList.contains('mtight');
}

function entryLatex(entry: Element, ctx: Ctx): string {
    return join(entryContent(entry).map(n => nodeToLatex(n, ctx))).trim();
}

/**
 * Concatenates LaTeX fragments, inserting a space only where a control word
 * would otherwise run into a following letter (`\sin` + `x` → `\sin x`).
 */
function join(parts: string[]): string {
    let out = '';
    for (const p of parts) {
        if (!p) continue;
        if (/\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z0-9]/.test(p)) out += ' ';
        out += p;
    }
    return out;
}

const group = (s: string): string => (s.length === 1 || /^\\[a-zA-Z]+$/.test(s) ? s : `{${s}}`);

// ─── fractions ───────────────────────────────────────────────────────────────

const DELIM_PIECES: Record<string, string> = {
    '⎛': '(', '⎞': ')', '⎡': '[', '⎤': ']', '⎧': '\\{', '⎫': '\\}', '⎢': '[', '⎥': ']',
    '⎜': '(', '⎟': ')', '⎨': '\\{', '⎬': '\\}', '⌈': '\\lceil', '⌉': '\\rceil', '⌊': '\\lfloor', '⌋': '\\rfloor',
    '∣': '|', '∥': '\\|', '‖': '\\|', '{': '\\{', '}': '\\}', '⟨': '\\langle', '⟩': '\\rangle',
    '|': '|', '(': '(', ')': ')', '[': '[', ']': ']', '/': '/', '\\': '\\backslash',
    '⎩': '\\{', '⎭': '\\}', '⎣': '[', '⎦': ']', '⎝': '(', '⎠': ')',
    '↑': '\\uparrow', '↓': '\\downarrow', '⇑': '\\Uparrow', '⇓': '\\Downarrow', '⌜': '\\ulcorner', '⌝': '\\urcorner',
};

/**
 * Very tall delimiters are drawn as SVG (KaTeX ≥ 0.16) with no text: the
 * viewBox width names the family, the path shape and the open/close side the
 * glyph. Measured against KaTeX 0.16 and 0.19 output.
 */
function svgDelim(el: Element): string {
    const svg = el.querySelector('svg');
    const width = svg?.getAttribute('viewBox')?.split(/\s+/)[2];
    const d = svg?.querySelector('path')?.getAttribute('d') ?? '';
    const open = el.classList.contains('mopen') || !!el.closest('.mopen');
    switch (width) {
        case '333': return '|';
        case '556': return '\\|';
        case '875': return open ? '(' : ')';
        case '667':
            if (/^M319\b/.test(d)) return open ? '\\lfloor' : '\\rfloor';
            if (/v602 h84z/.test(d)) return open ? '\\lceil' : '\\rceil';
            return open ? '[' : ']';
        default: return '.';
    }
}

/** A delimiter span as LaTeX (`.` for KaTeX's invisible null delimiter). */
function delimLatex(el: Element | undefined): string {
    if (!el || el.classList.contains('nulldelimiter')) return '.';
    // Stacked delimiters list their glyph pieces bottom-up; any piece names the delimiter.
    const text = (el.textContent ?? '').replace(/[\s​]/g, '');
    if (!text) return svgDelim(el);
    for (const ch of text) if (DELIM_PIECES[ch]) return DELIM_PIECES[ch];
    return SYMBOL_MAP[text[0]] ?? text[0];
}

function fracToLatex(wrapper: Element, mfrac: Element, ctx: Ctx): string {
    const entries = stack(mfrac).filter(e => !entryContent(e.el).some(c => has(c, 'frac-line')));
    const hasLine = stack(mfrac).some(e => entryContent(e.el).some(c => has(c, 'frac-line')));
    if (entries.length < 2) return mfrac.textContent ?? '';
    const inner: Ctx = { style: smaller(ctx.style) };
    const numNodes = entryContent(entries[0].el);
    const num = entryLatex(entries[0].el, inner);
    const den = entryLatex(entries[entries.length - 1].el, inner);

    // KaTeX draws a numerator one style smaller than the fraction: display → text
    // (no size wrapper), text → script (`.sizing … mtight`). A mismatch with the
    // context means an explicit \tfrac / \dfrac.
    const open = delimLatex(childEls(wrapper).find(c => c.classList.contains('mopen')));
    const close = delimLatex(childEls(wrapper).find(c => c.classList.contains('mclose')));
    // \cfrac closes with a bare classless span instead of a null delimiter.
    const last = childEls(wrapper)[childEls(wrapper).length - 1];
    if (wrapper !== mfrac && last && last !== mfrac && last.className === '' && !last.textContent) {
        const display: Ctx = { style: 'display' };
        return `\\cfrac{${entryLatex(entries[0].el, display)}}{${entryLatex(entries[entries.length - 1].el, display)}}`;
    }
    const shrunk = isShrunk(numNodes);
    let cmd = '\\frac';
    // Only real KaTeX output (a fraction inside its null-delimiter ord) carries
    // reliable sizing; a bare `.mfrac` gives no evidence either way.
    if (wrapper !== mfrac) {
        if (ctx.style === 'display' && shrunk) cmd = '\\tfrac';
        else if (ctx.style === 'text' && !shrunk) cmd = '\\dfrac';
    }

    if (!hasLine && !(open === '.' && close === '.')) {
        if (open === '(' && close === ')') {
            const style = cmd === '\\tfrac' ? '\\tbinom' : cmd === '\\dfrac' ? '\\dbinom' : '\\binom';
            return `${style}{${num}}{${den}}`;
        }
        return `\\genfrac{${open === '.' ? '' : open}}{${close === '.' ? '' : close}}{0pt}{}{${num}}{${den}}`;
    }
    const frac = `${cmd}{${num}}{${den}}`;
    if (open === '.' && close === '.') return frac;
    return `\\left${open}${frac}\\right${close}`;
}

// ─── roots ───────────────────────────────────────────────────────────────────

function sqrtToLatex(sqrt: Element, ctx: Ctx): string {
    // The index sits in its own `.root` span; the sqrt's own vlist holds the
    // radicand plus the radical glyph (`.hide-tail` svg) — skip the glyph.
    const rootIndex = childWith(sqrt, 'root');
    const radEntries = stack(sqrt).map(e => e.el);
    const radicand = radEntries.find(e =>
        !entryContent(e).some(c => has(c, 'hide-tail') || has(c, 'sqrt-line') || c.localName === 'svg'),
    ) ?? radEntries[radEntries.length - 1];
    const rad = radicand ? entryLatex(radicand, ctx) : '';
    const index = rootIndex
        ? join(stack(rootIndex).map(e => entryLatex(e.el, { style: 'script' }))).trim() || nodeChildren(rootIndex, ctx).trim()
        : '';
    return index ? `\\sqrt[${index}]{${rad}}` : `\\sqrt{${rad}}`;
}

// ─── accents, over/under constructs ──────────────────────────────────────────

const ACCENT_GLYPHS: Record<string, string> = {
    '^': '\\hat', 'ˆ': '\\hat', 'ˉ': '\\bar', '¯': '\\bar', '˙': '\\dot', '¨': '\\ddot', '~': '\\tilde', '˜': '\\tilde',
    'ˇ': '\\check', '˘': '\\breve', 'ˊ': '\\acute', '´': '\\acute', 'ˋ': '\\grave', '`': '\\grave', '˚': '\\mathring',
    '...': '\\dddot', '....': '\\ddddot',
};

/** Names a stretchy SVG decoration (wide accents, arrows) from its shape. */
function svgDecoration(el: Element): string | null {
    const halves = el.querySelectorAll('.halfarrow-left, .halfarrow-right').length;
    if (halves === 2) return 'leftright';
    if (el.querySelector('.brace-left')) return 'brace';
    const svg = el.querySelector('svg');
    if (!svg) return null;
    const ratio = svg.getAttribute('preserveAspectRatio') ?? '';
    const d = svg.querySelector('path')?.getAttribute('d')?.trim() ?? '';
    if (/^xMax/.test(ratio)) return 'right';
    if (/^xMin/.test(ratio) && /slice/.test(ratio) && (has(el, 'hide-tail') || el.querySelector('.hide-tail'))) return 'left';
    if (ratio === 'none') {
        if (/^M[\d.]+[ ,][\d.]+c/.test(d)) return 'widetilde';
        if (/^M[\d.]+[ ,]0[^.\d]/.test(d)) return 'widehat';
        return 'widecheck';
    }
    if (/^xMinYMin$/.test(ratio)) return 'vec';
    return null;
}

const OVER_ARROWS: Record<string, string> = { right: '\\overrightarrow', left: '\\overleftarrow', leftright: '\\overleftrightarrow' };
const UNDER_ARROWS: Record<string, string> = { right: '\\underrightarrow', left: '\\underleftarrow', leftright: '\\underleftrightarrow' };

/** Base + decoration stacked vertically (`.accent`, `.overline`, `.underline`). */
function accentToLatex(el: Element, ctx: Ctx): string {
    const entries = stack(el);
    const isDeco = (e: Entry) => entryContent(e.el).some(c => has(c, 'accent-body') || c.querySelector('svg') || c.localName === 'svg'
        || has(c, 'overline-line') || has(c, 'underline-line') || has(c, 'stretchy') || has(c, 'hide-tail'))
        || has(e.el, 'svg-align') && !entryContent(e.el).some(c => c.classList.contains('mord'));
    const deco = entries.find(isDeco);
    const base = entries.find(e => e !== deco);
    const baseLatex = base ? entryLatex(base.el, ctx) : '';
    if (has(el, 'overline')) return `\\overline{${baseLatex}}`;
    if (has(el, 'underline')) return `\\underline{${baseLatex}}`;
    if (!deco) return baseLatex;
    const below = base ? deco.shift > base.shift : false;
    const body = entryContent(deco.el)[0];
    const glyph = (body?.textContent ?? '').replace(/​/g, '').trim();
    if (glyph && ACCENT_GLYPHS[glyph]) {
        // A bold accent mark means the font wrapped the accent: \mathbf{\hat{e}}.
        const font = body ? fontOf(body) ?? (body.firstElementChild ? fontOf(body.firstElementChild) : null) : null;
        if (font) {
            const inner = baseLatex.startsWith(`${font}{`) && baseLatex.endsWith('}') ? baseLatex.slice(font.length + 1, -1) : baseLatex;
            return `${font}{${ACCENT_GLYPHS[glyph]}{${inner}}}`;
        }
        return `${ACCENT_GLYPHS[glyph]}{${baseLatex}}`;
    }
    const kind = body ? svgDecoration(body) ?? svgDecoration(deco.el) : null;
    if (kind && (below ? UNDER_ARROWS : OVER_ARROWS)[kind]) return `${(below ? UNDER_ARROWS : OVER_ARROWS)[kind]}{${baseLatex}}`;
    if (kind === 'vec') return `\\vec{${baseLatex}}`;
    if (kind === 'widehat' || kind === 'widetilde' || kind === 'widecheck') {
        // Single-glyph bases use the narrow accent glyphs, so an SVG here means the wide form.
        return `\\${kind}{${baseLatex}}`;
    }
    if (kind === 'brace') return `${below ? '\\underbrace' : '\\overbrace'}{${baseLatex}}`;
    return glyph ? `\\overset{${glyph}}{${baseLatex}}` : baseLatex;
}

/** `\overbrace{…}^{…}` / `\underbrace{…}_{…}` outer layer: a nested `.mover`/`.munder` plus a script. */
function overUnderToLatex(el: Element, ctx: Ctx): string {
    const entries = stack(el);
    const inner = entries.find(e => entryContent(e.el).some(c => c.classList.contains('mover') || c.classList.contains('munder')));
    if (!inner) return accentToLatex(el, ctx);
    const innerLatex = entryLatex(inner.el, ctx);
    const script = entries.find(e => e !== inner);
    if (!script) return innerLatex;
    const s = entryLatex(script.el, { style: 'script' });
    return `${innerLatex}${script.shift < inner.shift ? '^' : '_'}{${s}}`;
}

/** `\xrightarrow[below]{above}` and friends. */
function xArrowToLatex(el: Element): string {
    const entries = stack(el);
    const arrow = entries.find(e => has(e.el, 'svg-align') || entryContent(e.el).some(c => c.querySelector('svg')));
    const kind = arrow ? svgDecoration(entryContent(arrow.el)[0] ?? arrow.el) : 'right';
    const cmd = kind === 'left' ? '\\xleftarrow' : kind === 'leftright' ? '\\xleftrightarrow' : '\\xrightarrow';
    const above = entries.find(e => e !== arrow && arrow && e.shift < arrow.shift);
    const below = entries.find(e => e !== arrow && arrow && e.shift > arrow.shift);
    const a = above ? entryLatex(above.el, { style: 'script' }) : '';
    const b = below ? entryLatex(below.el, { style: 'script' }) : '';
    return b ? `${cmd}[${b}]{${a}}` : `${cmd}{${a}}`;
}

// ─── operators ───────────────────────────────────────────────────────────────

const NAMED_OPS = new Set([
    'arcsin', 'arccos', 'arctan', 'arctg', 'arcctg', 'arg', 'ch', 'cos', 'cosec', 'cosh', 'cot', 'cotg', 'coth', 'csc',
    'ctg', 'cth', 'deg', 'det', 'dim', 'exp', 'gcd', 'hom', 'inf', 'ker', 'lg', 'lim', 'ln', 'log', 'max', 'min', 'Pr',
    'sec', 'sh', 'sin', 'sinh', 'sup', 'tan', 'tanh', 'tg', 'th', 'liminf', 'limsup', 'argmax', 'argmin', 'plim',
]);
const LIMIT_OPS = new Set(['lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'Pr', 'plim', 'argmax', 'argmin']);
const INTEGRALS = /^\\(int|iint|iiint|oint|oiint|oiiint|intop|smallint)$/;

/** A `.mop` atom as LaTeX: a big-operator symbol, a named function, or \operatorname. */
function opName(op: Element, ctx: Ctx): string {
    // \oiint / \oiiint: ∬ / ∭ with an SVG ring overlaid; the ring's width says which.
    const ring = op.querySelector('.overlay svg, .katex-overlay svg')?.getAttribute('viewBox')?.split(/\s+/)[2];
    if (ring && op.querySelector('.op-symbol')) {
        if (ring === '957' || ring === '1472') return '\\oiint';
        if (ring === '1304' || ring === '1980') return '\\oiiint';
    }
    const symbol = op.querySelector('.op-symbol') ?? (op.classList.contains('op-symbol') ? op : null);
    const raw = (op.textContent ?? '').trim();
    if (symbol || (raw.length === 1 && !/[a-zA-Z]/.test(raw))) {
        return mapLeafText((symbol ?? op).textContent?.trim() ?? '', !!(symbol ?? op).closest('.amsrm'));
    }
    const text = (op.textContent ?? '').replace(/[\s ​]/g, '');
    if (NAMED_OPS.has(text) && !op.querySelector('.mathrm') && !op.classList.contains('mathrm')) return `\\${text}`;
    // A bare one-glyph \mathop{…} (KaTeX centres it vertically, unlike \operatorname).
    if (op.children.length === 0) {
        const leaf = mapLeafText(raw, false);
        const font = fontOf(op);
        return `\\mathop{${font ? `${font}{${leaf}}` : leaf}}`;
    }
    // \operatorname{…} wraps its letters in a `.mathrm` ord; keep any inner markup.
    const inner = nodeChildren(op, ctx).replace(/^\\mathrm\{(.*)\}$/s, '$1');
    return `\\operatorname{${inner}}`;
}

/** `.mop.op-limits`: an operator with its limits stacked above/below. */
function opLimitsToLatex(el: Element, ctx: Ctx): string {
    const entries = stack(el);
    const opEntry = entries.reduce<Entry | undefined>((best, e) => (!best || Math.abs(e.shift) < Math.abs(best.shift) ? e : best), undefined);
    if (!opEntry) return '';
    const opEl = opEntry.el.querySelector('.mop') ?? opEntry.el;
    let op = opName(opEl, ctx);
    const above = entries.filter(e => e.shift < opEntry.shift);
    const below = entries.filter(e => e.shift > opEntry.shift);
    // Stacked limits are KaTeX's default only for display-style non-integrals
    // (\operatorname* and \mathop too); anything else asked for \limits.
    const defaultLimits = ctx.style === 'display' && !INTEGRALS.test(op);
    if (op.startsWith('\\operatorname{')) {
        op = op.replace('\\operatorname{', '\\operatorname*{');
        if (ctx.style !== 'display') op += '\\limits';
    } else if (!defaultLimits) op += '\\limits';
    const script: Ctx = { style: 'script' };
    let out = op;
    if (below.length) out += `_{${entryLatex(below[below.length - 1].el, script)}}`;
    if (above.length) out += `^{${entryLatex(above[0].el, script)}}`;
    return out;
}

// ─── scripts ─────────────────────────────────────────────────────────────────

function supSubToLatex(supsub: Element): { sup: string; sub: string } {
    const entries = stack(supsub).filter(e => entryContent(e.el).length > 0);
    const script: Ctx = { style: 'script' };
    if (entries.length === 0) return { sup: '', sub: '' };
    if (entries.length === 1) {
        // A single entry could be either: negative shift is raised (superscript).
        const content = entryLatex(entries[0].el, script);
        return entries[0].shift < 0 ? { sup: content, sub: '' } : { sup: '', sub: content };
    }
    return { sup: entryLatex(entries[0].el, script), sub: entryLatex(entries[entries.length - 1].el, script) };
}

// ─── arrays ──────────────────────────────────────────────────────────────────

const MATRIX_ENV_FOR_OPEN_GLYPH: Record<string, string> = {
    '[': 'bmatrix', '(': 'pmatrix', '\\{': 'Bmatrix', '|': 'vmatrix', '\\|': 'Vmatrix',
};

/**
 * KaTeX renders arrays as `.mtable`, one `.col-align-*` span per COLUMN, each
 * a vlist stack of that column's row entries. `.arraycolsep` spacers skip.
 */
function mtableToRows(mtable: Element, ctx: Ctx): string {
    const columns = childEls(mtable).filter(c => Array.from(c.classList).some(cls => cls.startsWith('col-align')));
    const grid: string[][] = columns.map(col => {
        const vlist = col.querySelector('.vlist-r > .vlist');
        if (!vlist) return [];
        return childEls(vlist)
            .filter(c => c.hasAttribute('style'))
            .map(c => ({ el: c, shift: shiftEm(c) }))
            .sort((a, b) => a.shift - b.shift)
            .map(e => entryLatex(e.el, ctx));
    });
    const numRows = grid.reduce((max, col) => Math.max(max, col.length), 0);
    const rows: string[] = [];
    for (let r = 0; r < numRows; r++) rows.push(grid.map(col => col[r] ?? '').join(' & '));
    return rows.join(' \\\\ ');
}

/** `.minner` with an `.mtable`: a delimited matrix (or `cases`, a lone `{`). */
function minnerMatrixToLatex(minner: Element, mtable: Element): string {
    const open = delimLatex(childEls(minner).find(c => c.classList.contains('mopen')));
    const close = delimLatex(childEls(minner).find(c => c.classList.contains('mclose')));
    const rows = mtableToRows(mtable, { style: 'text' });
    const aligns = childEls(mtable).map(c => Array.from(c.classList).find(k => k.startsWith('col-align-'))?.slice(-1)).filter(Boolean);
    // `cases` columns are left-aligned; the matrix environments centre theirs.
    if (aligns.length && aligns.every(a => a === 'l')) {
        if (open === '\\{' && close === '.') return `\\begin{cases} ${rows} \\end{cases}`;
        if (open === '.' && close === '\\}') return `\\begin{rcases} ${rows} \\end{rcases}`;
    }
    const env = MATRIX_ENV_FOR_OPEN_GLYPH[open];
    const mirrored: Record<string, string> = { '(': ')', '[': ']', '\\{': '\\}', '|': '|', '\\|': '\\|' };
    if (env && close === mirrored[open]) return `\\begin{${env}} ${rows} \\end{${env}}`;
    return `\\left${open}\\begin{matrix} ${rows} \\end{matrix}\\right${close}`;
}

// ─── fonts and leaves ────────────────────────────────────────────────────────

const FONT_CMD: Record<string, string> = {
    mathbf: '\\mathbf', mathbb: '\\mathbb', mathcal: '\\mathcal', mathfrak: '\\mathfrak', mathsf: '\\mathsf',
    mathtt: '\\mathtt', mathit: '\\mathit', mathrm: '\\mathrm', boldsymbol: '\\boldsymbol', mathscr: '\\mathscr',
    mathboldsf: '\\mathsf', mathitsf: '\\mathsf', mathsfit: '\\mathsf', mathboldfrak: '\\mathfrak', mathboldcal: '\\mathcal',
};
const TEXT_FONT_CMD: Record<string, string> = { textbf: '\\textbf', textit: '\\textit', textsf: '\\textsf', texttt: '\\texttt', textrm: '\\textrm' };

/** True for spans that exist purely for CSS layout and carry no math content. */
function isLayoutOnly(el: Element): boolean {
    return ['strut', 'pstrut', 'vlist-s', 'frac-line', 'sqrt-line', 'hide-tail', 'nulldelimiter'].some(c => has(el, c))
        || el.localName === 'svg';
}

/**
 * A glyph run as LaTeX. KaTeX's own symbol table (generated) covers every
 * glyph it can draw — escaped specials (`\%`), private-use glyphs (`\not`,
 * `\jmath`) and the AMS font's symbols, which `.amsrm` marks.
 */
function mapLeafText(text: string, ams: boolean, relation = false): string {
    let out = '';
    for (const ch of text.replace(/​/g, '')) {
        // KaTeX draws `|` / `\|` with the ∣ / ∥ glyphs; only a relation atom means \mid / \parallel.
        const bar = ch === '∣' ? (relation ? '\\mid' : '|') : ch === '∥' ? (relation ? '\\parallel' : '\\|') : undefined;
        const mapped = bar
            ?? (ch === '⋮' ? '\\vdots' : undefined)
            ?? GREEK_MAP[ch]
            ?? (ams ? KATEX_AMS_SYMBOLS[ch] : undefined)
            ?? SYMBOL_MAP[ch]?.trim()
            ?? KATEX_MAIN_SYMBOLS[ch]
            ?? KATEX_AMS_SYMBOLS[ch]
            ?? ch;
        out = join([out, mapped]);
    }
    return out;
}

function fontOf(el: Element): string | null {
    for (const c of Array.from(el.classList)) if (FONT_CMD[c]) return FONT_CMD[c];
    return null;
}

/** Text-mode content (`\text{…}`): characters verbatim, nested text fonts kept. */
const TEXT_ESCAPES: Record<string, string> = {
    '{': '\\{', '}': '\\}', '%': '\\%', '$': '\\$', '&': '\\&', '#': '\\#', '_': '\\_',
    '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

function textContentLatex(el: Element): string {
    let out = '';
    for (const n of Array.from(el.childNodes)) {
        // Text-mode specials must be escaped, or a lone brace would not even parse.
        if (n.nodeType === 3) out += Array.from((n.textContent ?? "").replace(/ /g, " ")).map(ch => TEXT_ESCAPES[ch] ?? ch).join("");
        else if (n.nodeType === 1) {
            const c = n as Element;
            if (c.classList.contains('mspace')) { out += ' '; continue; }
            // Math nested in text (`\text{\(\frac a b\)}`): convert it as math, don't flatten it.
            if (c.classList.contains('mathnormal') || c.querySelector(':scope .vlist-t, :scope .mathnormal')) {
                out += `\\(${nodeToLatex(c, { style: 'text' })}\\)`;
                continue;
            }
            const font = Array.from(c.classList).map(k => TEXT_FONT_CMD[k]).find(Boolean);
            const inner = textContentLatex(c);
            out += font ? `${font}{${inner}}` : inner;
        }
    }
    return out;
}

/** Explicit spaces of ≥ 1em are never KaTeX's automatic atom spacing. */
function spaceLatex(el: Element): string {
    const w = parseFloat((el as HTMLElement).style?.marginRight ?? (el as HTMLElement).style?.width ?? '') || 0;
    if (w >= 1.99) return '\\qquad ';
    if (w >= 0.99) return '\\quad ';
    return '';
}

function nodeChildren(el: Element, ctx: Ctx): string {
    return join(childEls(el).map(c => nodeToLatex(c, ctx)));
}

function nodeToLatex(el: Element, ctx: Ctx): string {
    if (isLayoutOnly(el)) return '';
    const cl = el.classList;

    if (cl.contains('mspace')) return spaceLatex(el);
    if (cl.contains('text') && cl.contains('mord')) return `\\text{${textContentLatex(el)}}`;

    // A fraction lives in an ord with its (often null) delimiters: `\binom`, `\left(\frac…\right)`.
    const mfrac = childEls(el).find(c => c.classList.contains('mfrac'));
    if (mfrac && childEls(el).every(c => c === mfrac || c.classList.contains('mopen') || c.classList.contains('mclose')
        || (c.className === '' && !c.textContent))) {
        return fracToLatex(el, mfrac, ctx);
    }
    if (cl.contains('mfrac')) return fracToLatex(el, el, ctx);
    if (cl.contains('sqrt')) return sqrtToLatex(el, ctx);
    if (cl.contains('op-limits')) return opLimitsToLatex(el, ctx);
    if (cl.contains('x-arrow')) return xArrowToLatex(el);
    if (cl.contains('mover') || cl.contains('munder')) return overUnderToLatex(el, ctx);
    if (has(el, 'accent') || has(el, 'overline') || has(el, 'underline')) return accentToLatex(el, ctx);

    // \boxed: a vlist with the boxed content (`.boxpad`) over an `.fbox` frame.
    const boxpad = el.querySelector(':scope > .vlist-t .boxpad');
    if (boxpad && el.querySelector(':scope > .vlist-t .fbox')) return `\\boxed{${nodeChildren(boxpad, ctx)}}`;

    if (cl.contains('minner')) {
        const mtable = Array.from(el.querySelectorAll('.mtable')).find(m => m.parentElement?.closest('.minner') === el);
        if (mtable) return minnerMatrixToLatex(el, mtable);
        const kids = childEls(el);
        const open = kids.find(c => c.classList.contains('mopen'));
        const close = [...kids].reverse().find(c => c.classList.contains('mclose'));
        if (open && close) {
            // \middle delimiters are bare `.delimcenter` spans (or a sized delimiter with
            // no atom class); ordinary parentheses inside stay `.mopen`/`.mclose` atoms.
            const isMiddle = (c: Element) => c.classList.contains('delimcenter') && !c.classList.contains('mopen') && !c.classList.contains('mclose')
                || (!/\bm(open|close|ord|rel|bin|op|punct|inner)\b/.test(c.className) && has(childEls(c)[0] ?? c, 'delimsizing'));
            const inner = kids.filter(c => c !== open && c !== close)
                .map(c => (isMiddle(c) ? `\\middle${delimLatex(c)}` : nodeToLatex(c, ctx)));
            return join([`\\left${delimLatex(open)}`, ...inner, `\\right${delimLatex(close)}`]);
        }
    }
    // A bare .mtable (\begin{matrix}, aligned, array) with no surrounding delimiters.
    if (cl.contains('mtable')) {
        const aligns = childEls(el).filter(c => Array.from(c.classList).some(k => k.startsWith('col-align')))
            .map(c => Array.from(c.classList).find(k => k.startsWith('col-align'))!.slice(-1));
        // aligned/align columns alternate right/left; matrix columns are centred.
        const env = aligns.length > 0 && aligns.every((a, i) => a === (i % 2 === 0 ? 'r' : 'l')) ? 'aligned' : 'matrix';
        return `\\begin{${env}} ${mtableToRows(el, ctx)} \\end{${env}}`;
    }

    // \bigl( … : a fixed-size delimiter atom — a glyph in a size font, or (bars)
    // an SVG whose height is 1.2/1.8/2.4/3.0em for \big/\Big/\bigg/\Bigg.
    const sized = childEls(el).length === 1 ? childEls(el)[0] : null;
    if (sized && sized.classList.contains('delimsizing')) {
        let level = Number(/\bsize([1-4])\b/.exec(sized.className)?.[1] ?? 0);
        if (!level) {
            const h = Number(sized.querySelector('svg')?.getAttribute('viewBox')?.split(/\s+/)[3]);
            level = ({ 1200: 1, 1800: 2, 2400: 3, 3000: 4 } as Record<number, number>)[h] ?? 0;
        }
        if (level) {
            const size = ['\\big', '\\Big', '\\bigg', '\\Bigg'][level - 1];
            const side = cl.contains('mopen') ? 'l' : cl.contains('mclose') ? 'r' : cl.contains('mrel') ? 'm' : '';
            return `${size}${side}${delimLatex(sized)}`;
        }
    }

    // \cancel / \bcancel / \xcancel: content with an SVG of strike lines over it.
    const strike = el.querySelector(':scope > .vlist-t > .vlist-r > .vlist > .svg-align svg');
    if (strike && strike.querySelector('line')) {
        const lines = Array.from(strike.querySelectorAll('line'));
        const cmd = lines.length > 1 ? '\\xcancel' : lines[0].getAttribute('y1') === '0' ? '\\bcancel' : '\\cancel';
        const body = stack(el).find(e => !has(e.el, 'svg-align'));
        return `${cmd}{${body ? entryLatex(body.el, ctx) : ''}}`;
    }

    // \stackrel{a}{b}: a relation wrapping an op-limits stack over its glyph.
    const only = childEls(el).length === 1 ? childEls(el)[0] : null;
    if (cl.contains('mrel') && only?.classList.contains('op-limits')) {
        const entries = stack(only);
        const base = entries.reduce<Entry | undefined>((b, e) => (!b || Math.abs(e.shift) < Math.abs(b.shift) ? e : b), undefined);
        const above = base && entries.find(e => e.shift < base.shift);
        if (base && above && entries.length === 2) {
            return `\\stackrel{${entryLatex(above.el, { style: 'script' })}}{${join(entryContent(base.el).map(c => mapLeafText(c.textContent ?? '', false)))}}`;
        }
    }

    // An atom with a nested .msupsub — combine its base with the sup/sub.
    // .msupsub is a *child* of the atom it attaches to, not a following sibling.
    const supsub = childEls(el).find(c => c.classList.contains('msupsub'));
    if (supsub) {
        const baseEls = childEls(el).filter(c => c !== supsub);
        let base = cl.contains('mop') && baseEls.length === 1 && baseEls[0].classList.contains('mop')
            ? opName(baseEls[0], ctx)
            : cl.contains('mop') && !baseEls.some(c => c.classList.contains('mop'))
                ? opName(el, ctx)
                : join(baseEls.map(c => nodeToLatex(c, ctx))).trim();
        const { sup, sub } = supSubToLatex(supsub);
        // In display style KaTeX stacks limits on big operators and \lim-like
        // names; side scripts there mean the source asked for \nolimits.
        const isOp = cl.contains('mop') || (baseEls.length === 1 && baseEls[0].classList.contains('mop'));
        const named = /^\\([a-zA-Z]+)$/.exec(base)?.[1] ?? '';
        if (isOp && ctx.style === 'display' && named && !INTEGRALS.test(base)
            && (LIMIT_OPS.has(named) || !!el.querySelector('.op-symbol'))) {
            base += '\\nolimits';
        }
        if (!base) base = '{}';
        else if (!/^\\[a-zA-Z]+\*?(\{.*\})?(\\(no)?limits)?$/s.test(base)) base = group(base);
        let result = base;
        if (sub) result += `_{${sub}}`;
        if (sup) result += `^{${sup}}`;
        return result;
    }

    if (cl.contains('mop')) return opName(el, ctx);

    if (el.children.length === 0) {
        const text = mapLeafText(el.textContent ?? '', el.classList.contains('amsrm'), cl.contains('mrel'));
        const font = fontOf(el);
        return font && text ? `${font}{${text}}` : text;
    }

    const font = fontOf(el);
    const inner = nodeChildren(el, has(el, 'sizing') && cl.contains('mtight') && ctx.style !== 'script' ? { style: 'script' } : ctx);
    return font ? `${font}{${inner}}` : inner;
}

/** `\mathbf{a}\mathbf{b}` → `\mathbf{ab}` (KaTeX splits font runs into one span per glyph). */
function mergeFontRuns(latex: string): string {
    const re = /(\\(math[a-z]+|boldsymbol)\{[^{}]*)\}\\\2\{/g;
    let prev;
    do {
        prev = latex;
        latex = latex.replace(re, '$1');
    } while (latex !== prev);
    return latex;
}

/**
 * Reconstructs approximate LaTeX from a KaTeX HTML-only render (no
 * annotation anywhere to read back). `root` should be the KaTeX equation
 * root (inline `.katex` or its display wrapper), or anything containing a
 * `.katex-html` / `.base` descendant.
 */
export function katexHtmlToLatex(root: Element): string {
    const katexHtml = root.querySelector('.katex-html') ?? root;
    const display = root.classList.contains('katex-display') || !!root.closest('.katex-display')
        || !!root.querySelector(':scope > .katex-display');
    const ctx: Ctx = { style: display ? 'display' : 'text' };
    // A single equation can have several *sibling* `.base` groups (KaTeX splits
    // at line-break opportunities and around \left…\right sizing). Real
    // multi-row content renders as `.mtable`, never as sibling bases, so the
    // groups are always concatenated directly.
    const bases = childEls(katexHtml).filter(c => has(c, 'base'));
    const targets = bases.length > 0 ? bases : [katexHtml];
    // KaTeX draws \neq as \not over `=`; give back the command people write.
    return mergeFontRuns(join(targets.map(b => nodeChildren(b, ctx)))).replace(/\\not\s*=(?=([a-zA-Z0-9])?)/g, (_m, next) => (next ? '\\neq ' : '\\neq')).trim();
}
