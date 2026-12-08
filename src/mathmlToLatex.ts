// Presentation MathML → LaTeX, the approximate route of the fidelity ladder
// (step 3) for pages that ship MathML but no TeX source (OpenStax, MathJax 3
// without data-latex, Wikipedia with an unusable data-mw). The result is never
// the author's source, so callers always mark it `approx`.
//
// Spacing rule (one canonical rule, applied everywhere): pieces are
// concatenated with no spaces, except that a control word (`\alpha`, `\to`,
// `\quad`) followed by a letter (any script, `\p{L}`) gets exactly one space
// (`\pi r`, `\quad b`, `\lambda д`; but `\pi2`, `\pi+\theta`,
// `\sum_{i=1}^{n}`). Table cells are joined with ` & ` and rows with ` \\ `
// (` \\ {}` before a row starting with `[` or `*`); nothing is padded inside `\begin{…}…\end{…}`.
//
// Output is always compilable LaTeX: no double scripts (`x^{2}{}^{\circ}`),
// prime-only superscripts attach to their base (`f'`), and `\\` is never
// followed directly by `[` or `*`.
//
// Elements with no LaTeX mapping contribute their text content and their
// name is returned in `degraded` (once each, in first-seen order).

import { GREEK_MAP, MATHML_SYMBOL_MAP, SYMBOL_MAP } from './symbols';

export interface MathmlLatex {
    latex: string;
    /** Names of MathML elements that had no mapping and were flattened to text. */
    degraded: string[];
}

interface Ctx {
    degraded: string[];
    /** `mathvariant` inherited from an enclosing `mstyle`. */
    variant: string | null;
    /** Display style in effect (`<math display="block">`, `mstyle displaystyle`). */
    display: boolean;
}

/** Function application, invisible times / separator / plus: no LaTeX output. */
const INVISIBLE = new Set(['⁡', '⁢', '⁣', '⁤', '​']);

/** ASCII characters that are special in LaTeX math mode. */
const MATH_ESCAPES: Record<string, string> = {
    '#': '\\#', '%': '\\%', '&': '\\&', '$': '\\$', '_': '\\_',
    '\\': '\\backslash', '~': '\\sim', '^': '\\hat{}',
};

const TEXT_ESCAPES: Record<string, string> = {
    '#': '\\#', '%': '\\%', '&': '\\&', '$': '\\$', '_': '\\_', '{': '\\{', '}': '\\}',
    '\\': '\\textbackslash{}', '^': '\\^{}', '~': '\\~{}',
};

const FUNCTIONS = new Set([
    'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth',
    'arcsin', 'arccos', 'arctan', 'arg', 'deg', 'det', 'dim', 'exp', 'gcd', 'hom',
    'inf', 'ker', 'lg', 'lim', 'liminf', 'limsup', 'ln', 'log', 'max', 'min', 'Pr', 'sup',
]);

const VARIANTS: Record<string, string> = {
    'bold': '\\mathbf', 'double-struck': '\\mathbb', 'script': '\\mathcal', 'bold-script': '\\mathcal',
    'fraktur': '\\mathfrak', 'bold-fraktur': '\\mathfrak', 'sans-serif': '\\mathsf',
    'monospace': '\\mathtt', 'bold-italic': '\\boldsymbol',
};

const OVER_ACCENTS: Record<string, string> = {
    '^': '\\hat', 'ˆ': '\\hat', '̂': '\\hat', '~': '\\tilde', '˜': '\\tilde', '̃': '\\tilde',
    '¯': '\\overline', '‾': '\\overline', '̅': '\\overline', '→': '\\vec', '⃗': '\\vec',
    'ˉ': '\\bar', '˙': '\\dot', '¨': '\\ddot', 'ˇ': '\\check', '˘': '\\breve', '´': '\\acute', 'ˊ': '\\acute',
    '`': '\\grave', 'ˋ': '\\grave', '˚': '\\mathring', '⏞': '\\overbrace',
};

/** Stretchy (`stretchy="true"`) accents are the wide forms. */
const WIDE_OVER_ACCENTS: Record<string, string> = {
    '^': '\\widehat', 'ˆ': '\\widehat', '~': '\\widetilde', '˜': '\\widetilde', 'ˇ': '\\widecheck',
    '‾': '\\overline', '¯': '\\overline', '→': '\\overrightarrow', '←': '\\overleftarrow',
    '↔': '\\overleftrightarrow', '⇒': '\\Overrightarrow', '⏞': '\\overbrace', '⏠': '\\overgroup',
};

const UNDER_ACCENTS: Record<string, string> = {
    '_': '\\underline', '‾': '\\underline', '¯': '\\underline', '̲': '\\underline', '⏟': '\\underbrace',
    '←': '\\underleftarrow', '→': '\\underrightarrow', '↔': '\\underleftrightarrow', '⏡': '\\undergroup',
};

/** Operators whose under/over scripts are limits (written `_{}^{}`), not `\underset`/`\overset`. */
const LIMIT_BASES = new Set(['∑', '∏', '∐', '⋃', '⋂', '⨁', '⨂', '⨀', '⨄', '⨆', '⋁', '⋀', '∫', '∬', '∭', '∮', '∯', '∰']);

/** Delimiter glyph → LaTeX for `\left`/`\right`/`\big`. */
const DELIMS: Record<string, string> = {
    '': '.', '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '∣': '|',
    '‖': '\\|', '∥': '\\|', '⟨': '\\langle', '⟩': '\\rangle', '〈': '\\langle', '〉': '\\rangle',
    '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil', '/': '/', '\\': '\\backslash',
    '↑': '\\uparrow', '↓': '\\downarrow', '⇑': '\\Uparrow', '⇓': '\\Downarrow',
};
const OPENING = new Set(['(', '[', '{', '⟨', '〈', '⌊', '⌈']);
const BIG_SIZES: Record<string, string> = { '1.2em': '\\big', '1.8em': '\\Big', '2.4em': '\\bigg', '3em': '\\Bigg', '3.0em': '\\Bigg' };

const TEXT_VARIANTS: Record<string, string> = {
    'bold': '\\textbf', 'italic': '\\textit', 'sans-serif': '\\textsf', 'monospace': '\\texttt',
    'bold-italic': '\\textbf', 'bold-sans-serif': '\\textsf',
};

/** Opening fence → matrix environment, with the closing fence it needs. */
const FENCED_ENVS: Record<string, { close: string; env: string }> = {
    '(': { close: ')', env: 'pmatrix' },
    '[': { close: ']', env: 'bmatrix' },
    '|': { close: '|', env: 'vmatrix' },
    '∣': { close: '∣', env: 'vmatrix' },
    '‖': { close: '‖', env: 'Vmatrix' },
    '∥': { close: '∥', env: 'Vmatrix' },
    '{': { close: '}', env: 'Bmatrix' },
};

/** Named MathML space widths, in em. */
const NAMED_SPACES: Record<string, number> = {
    veryverythinmathspace: 1 / 18, verythinmathspace: 2 / 18, thinmathspace: 3 / 18,
    mediummathspace: 4 / 18, thickmathspace: 5 / 18, verythickmathspace: 6 / 18,
    veryverythickmathspace: 7 / 18,
};

/** The script character (`^`/`_`) whose braced group ends `s`, if any. */
function trailingScript(s: string): string | null {
    if (!s.endsWith('}') || s.endsWith('\\}')) return null;
    let depth = 0;
    for (let i = s.length - 1; i >= 0; i--) {
        const ch = s[i];
        if ((ch === '{' || ch === '}') && s[i - 1] === '\\') { i--; continue; }
        if (ch === '}') depth++;
        else if (ch === '{' && --depth === 0) {
            const before = s[i - 1];
            return before === '^' || before === '_' ? before : null;
        }
    }
    return null;
}

/**
 * Concatenates LaTeX pieces under the spacing rule (see header), keeping the
 * result valid: a superscript (`^…`, `'`) or subscript directly after the
 * same kind of script gets an empty base `{}` (no double scripts), and a
 * `\\` line break followed by `[` or `*` gets `{}` (not `\\[dimen]`/`\\*`).
 */
function cat(parts: string[]): string {
    let out = '';
    for (const p of parts) {
        if (!p) continue;
        const script = trailingScript(out);
        if ((script === '^' && /^[\^']/.test(p)) || (script === '_' && p.startsWith('_'))) out += '{}';
        else if (/(^|[^\\])(\\\\)+$/.test(out) && /^[[*]/.test(p)) out += '{}';
        out += /\\[A-Za-z]+$/.test(out) && /^\p{L}/u.test(p) ? ` ${p}` : p;
    }
    return out;
}

/** True when `s` is only prime marks (as LaTeX `'`). */
function isPrimes(s: string): boolean {
    return /^'+$/.test(s);
}

function kids(el: Element): Element[] {
    return Array.from(el.children);
}

function collapse(s: string | null): string {
    return (s ?? '').replace(/\s+/g, ' ');
}

/** One character as LaTeX math. */
function mapChar(ch: string): string {
    if (INVISIBLE.has(ch)) return '';
    const mapped = GREEK_MAP[ch] ?? SYMBOL_MAP[ch]?.trim() ?? MATHML_SYMBOL_MAP[ch] ?? MATH_ESCAPES[ch];
    if (mapped !== undefined) return mapped;
    const cp = ch.codePointAt(0) ?? 0;
    // Mathematical Alphanumeric Symbols (𝑥, 𝐀, …) → their plain letter/digit.
    if (cp >= 0x1d400 && cp <= 0x1d7ff) return ch.normalize('NFKC');
    return ch;
}

function mapChars(s: string): string {
    return cat(Array.from(s.replace(/\s+/g, '')).map(mapChar));
}

function wrapVariant(variant: string | null, body: string): string {
    if (!variant || !body) return body;
    if (variant === 'normal') return /^[A-Za-z]+$/.test(body) ? `\\mathrm{${body}}` : body;
    if (variant === 'italic') return /^[A-Za-z]{2,}$/.test(body) ? `\\mathit{${body}}` : body;
    const cmd = VARIANTS[variant];
    if (!cmd || body.startsWith(`${cmd}{`)) return body;
    return `${cmd}{${body}}`;
}

function variantOf(el: Element, ctx: Ctx): string | null {
    return el.getAttribute('mathvariant') ?? ctx.variant;
}

function identifier(el: Element, ctx: Ctx): string {
    // KaTeX wraps whole constructs in token elements (`<mi><mover>…</mover></mi>`
    // for \boldsymbol{\dot q}, \overset): convert the structure, not its text.
    if (el.children.length) return row(kids(el), ctx);
    const raw = collapse(el.textContent).trim();
    const variant = variantOf(el, ctx);
    if (raw.length > 1 && /^[A-Za-z]+$/.test(raw)) {
        if (!variant && FUNCTIONS.has(raw)) return `\\${raw}`;
        return wrapVariant(variant ?? 'normal', raw);
    }
    return wrapVariant(variant, mapChars(raw));
}

function operator(el: Element, ctx: Ctx): string {
    if (Array.from(el.children).some(c => c.localName !== 'mtext')) return row(kids(el).filter(c => c.localName !== 'mtext'), ctx);
    const raw = collapse(el.textContent).trim();
    if (FUNCTIONS.has(raw)) return `\\${raw}`;
    // \bigl( / \Bigm| …: a fixed-size delimiter.
    const size = BIG_SIZES[el.getAttribute('minsize') ?? ''];
    if (size && el.getAttribute('minsize') === el.getAttribute('maxsize') && DELIMS[raw] !== undefined) {
        const side = el.getAttribute('fence') === 'false' ? 'm' : OPENING.has(raw) ? 'l' : 'r';
        return `${size}${side}${DELIMS[raw]}`;
    }
    const variant = el.getAttribute('mathvariant') ?? ctx.variant;
    return wrapVariant(variant === 'normal' ? null : variant, mapChars(raw));
}

function number(el: Element, ctx: Ctx): string {
    const variant = variantOf(el, ctx);
    return wrapVariant(variant === 'normal' ? null : variant, mapChars(collapse(el.textContent).trim()));
}

function text(el: Element, quote = ''): string {
    const raw = collapse(Array.from(el.textContent ?? '').filter(ch => !INVISIBLE.has(ch)).join(''));
    if (!raw) return '';
    if (!raw.trim() && !quote) return '\\ ';
    const body = Array.from(raw).map(ch => TEXT_ESCAPES[ch] ?? ch).join('');
    const cmd = TEXT_VARIANTS[el.getAttribute('mathvariant') ?? ''] ?? '\\text';
    return `${cmd}{${quote}${body}${quote}}`;
}

function spaceWidth(width: string | null): number {
    if (!width) return 0;
    const w = width.trim();
    if (w in NAMED_SPACES) return NAMED_SPACES[w];
    const m = /^(-?[\d.]+)\s*(em|ex|px|pt|mu)?$/.exec(w);
    if (!m) return 0;
    const n = parseFloat(m[1]);
    switch (m[2]) {
        case 'ex': return n * 0.43;
        case 'px': return n / 16;
        case 'pt': return n / 10;
        case 'mu': return n / 18;
        default: return n;
    }
}

function space(el: Element): string {
    if (el.getAttribute('linebreak') === 'newline') return '\\\\';
    const w = spaceWidth(el.getAttribute('width'));
    if (w < 0) return '\\!';
    if (w === 0) return '';
    if (w < 0.2) return '\\,';
    if (w < 0.25) return '\\:';
    if (w < 0.5) return '\\;';
    if (w < 1.5) return '\\quad';
    return '\\qquad';
}

/** Single-token LaTeX that can take a script without braces. */
function isAtom(s: string): boolean {
    return Array.from(s).length === 1
        || /^\d+(\.\d+)?$/.test(s)
        || /^\\[A-Za-z]+$/.test(s)
        || /^\\[^A-Za-z]$/.test(s)
        || /^\\[A-Za-z]+\{[^{}]*\}$/.test(s);
}

function base(el: Element | undefined, ctx: Ctx): string {
    const s = el ? convert(el, ctx) : '';
    if (!s) return '{}';
    return isAtom(s) ? s : `{${s}}`;
}

function arg(el: Element | undefined, ctx: Ctx): string {
    return el ? convert(el, ctx) : '';
}

/** `base_{sub}^{sup}`, either script optional. */
function scripts(b: string, sub: string | null, sup: string | null): string {
    // MathJax writes f' as <msup><mi>f</mi><mo>′</mo></msup>: `f^{'}` would be a
    // second-level prime, so prime-only superscripts attach directly.
    // A prime followed by more superscript (y'^2 → <msup>y <mrow>′ 2</mrow></msup>)
    // keeps the prime on the base: `y'^{2}`, not `y^{'2}` (a doubly raised prime).
    const lead = sup === null ? '' : /^'+/.exec(sup)?.[0] ?? '';
    const supPart = sup === null ? '' : isPrimes(sup) ? sup : lead ? `${lead}^{${sup.slice(lead.length)}}` : `^{${sup}}`;
    return b + (sub !== null ? `_{${sub}}` : '') + supPart;
}

/** The text of `el` when it is a lone `mo` (possibly wrapped in single-child `mrow`s). */
function moText(el: Element | undefined): string | null {
    const inner = el ? unwrap(el) : undefined;
    return inner?.localName === 'mo' ? collapse(inner.textContent).trim() : null;
}

/** Strips single-child `mrow` wrappers. */
function unwrap(el: Element): Element {
    let cur = el;
    while (cur.localName === 'mrow' && cur.children.length === 1) cur = cur.children[0];
    return cur;
}

/** True when `el` is a big operator or a `\lim`-like function, whose under/over scripts are limits. */
function isLimitBase(el: Element | undefined): boolean {
    if (!el) return false;
    const inner = unwrap(el);
    const raw = collapse(inner.textContent).replace(/[\s⁡]/g, '');
    if (inner.localName === 'mo' && (LIMIT_BASES.has(raw) || inner.getAttribute('largeop') === 'true' || inner.getAttribute('movablelimits') === 'true')) return true;
    return FUNCTIONS.has(raw) || /^(lim|liminf|limsup|max|min|sup|inf|det|gcd|Pr|argmax|argmin)$/.test(raw);
}

/** True when `el` is a lone relation/arrow operator (the base of \stackrel). */
function isRelationBase(el: Element | undefined): boolean {
    if (!el) return false;
    const inner = unwrap(el);
    return inner.localName === 'mo' && !isLimitBase(inner);
}

function overUnder(el: Element, ctx: Ctx): string {
    const [b, first, second] = kids(el);
    const name = el.localName;
    if (name === 'mover' || name === 'munder') {
        const mark = moText(first);
        if (mark !== null) {
            const markEl = unwrap(first);
            const stretchy = markEl.getAttribute('stretchy') === 'true';
            const accent = name === 'mover'
                ? (stretchy ? WIDE_OVER_ACCENTS[mark] : undefined) ?? OVER_ACCENTS[mark]
                : UNDER_ACCENTS[mark];
            if (accent) return `${accent}{${arg(b, ctx)}}`;
        }
    }
    // A label on \overbrace/\underbrace is its script: \underbrace{…}_{label}.
    const inner = b ? unwrap(b) : undefined;
    const braced = (inner?.localName === 'munder' || inner?.localName === 'mover') && /^[⏟⏞]$/.test(moText(kids(inner)[1]) ?? '');
    if (isLimitBase(b) || braced) {
        // Producers differ on inline limits (MathJax uses munderover with
        // movablelimits, KaTeX msubsup), so `\limits` can't be inferred here.
        const op = base(b, ctx);
        if (name === 'mover') return scripts(op, null, arg(first, ctx));
        if (name === 'munder') return scripts(op, arg(first, ctx), null);
        return scripts(op, arg(first, ctx), arg(second, ctx));
    }
    if (name === 'mover') {
        const cmd = isRelationBase(b) ? '\\stackrel' : '\\overset';
        return `${cmd}{${arg(first, ctx)}}{${arg(b, ctx)}}`;
    }
    if (name === 'munder') return `\\underset{${arg(first, ctx)}}{${arg(b, ctx)}}`;
    return `\\overset{${arg(second, ctx)}}{\\underset{${arg(first, ctx)}}{${arg(b, ctx)}}}`;
}

function table(el: Element, ctx: Ctx, env?: string): string {
    const trs = kids(el).filter(tr => tr.localName === 'mtr' || tr.localName === 'mlabeledtr');
    const cellsOf = (tr: Element) => {
        const cells = kids(tr).filter(td => td.localName === 'mtd');
        if (tr.localName === 'mlabeledtr') cells.shift();
        return cells;
    };
    // KaTeX pads display environments with glue and equation-number cells
    // (`mtr-glue`, `mml-eqn-num`): columns empty in every row are dropped.
    const width = trs.reduce((m, tr) => Math.max(m, cellsOf(tr).length), 0);
    const keep = Array.from({ length: width }, (_, c) => trs.some(tr => (cellsOf(tr)[c]?.textContent ?? '').trim() !== ''
        || !!cellsOf(tr)[c]?.querySelector('mspace, mfrac, msqrt')));
    if (!env) {
        // Right/left alternating columns are an aligned block; matrices centre theirs.
        const aligns = (el.getAttribute('columnalign') ?? '').trim().split(/\s+/).filter(Boolean);
        const kept = keep.filter(Boolean).length;
        env = aligns.length && aligns.every((a, i) => a === (i % 2 === 0 ? 'right' : 'left')) ? 'aligned'
            : aligns.length === 1 && aligns[0] === 'center' && kept === 1 && trs.length > 1 && keep.length > 1 ? 'gathered'
                : 'matrix';
    }
    // aligned/gathered/cases set display style in their cells themselves.
    const cellCtx: Ctx = env === 'aligned' || env === 'gathered' ? { ...ctx, display: true } : ctx;
    const rows = trs.map(tr => cellsOf(tr).filter((_, c) => keep[c]).map(td => row(kids(td), cellCtx)).join(' & '));
    // `\\` looks past spaces for `*` or `[len]`: a row starting with either
    // gets an empty group first, so it can't be read as the break's argument.
    const body = rows.map((r, i) => i === 0 ? r : (/^\s*[[*]/.test(r) ? ' \\\\ {}' : ' \\\\ ') + r).join('');
    return `\\begin{${env}}${body}\\end{${env}}`;
}

/** `mtable` (possibly wrapped in single-child `mrow`s), or null. */
function tableIn(el: Element | undefined): Element | null {
    const inner = el ? unwrap(el) : null;
    return inner?.localName === 'mtable' ? inner : null;
}

/** Converts a sequence of siblings, turning `( mtable )`-style runs into matrix environments. */
function row(els: Element[], ctx: Ctx): string {
    const parts: string[] = [];
    for (let i = 0; i < els.length; i++) {
        const open = moText(els[i]);
        const tbl = tableIn(els[i + 1]);
        if (open !== null && tbl) {
            const close = moText(els[i + 2]);
            if (open === '{' && (close === null || close === '')) {
                parts.push(table(tbl, ctx, 'cases'));
                i += close === null ? 1 : 2;
                continue;
            }
            const fence = FENCED_ENVS[open];
            if (fence && close === fence.close) {
                parts.push(table(tbl, ctx, fence.env));
                i += 2;
                continue;
            }
        }
        parts.push(convert(els[i], ctx));
    }
    return cat(parts);
}

function fenced(el: Element, ctx: Ctx): string {
    const open = el.getAttribute('open') ?? '(';
    const close = el.getAttribute('close') ?? ')';
    const items = kids(el);
    const tbl = items.length === 1 ? tableIn(items[0]) : null;
    const fence = FENCED_ENVS[open];
    if (tbl && fence && fence.close === close) return table(tbl, ctx, fence.env);
    const seps = Array.from((el.getAttribute('separators') ?? ',').replace(/\s+/g, ''));
    const parts: string[] = [mapChars(open)];
    items.forEach((item, i) => {
        if (i > 0 && seps.length) parts.push(mapChars(seps[Math.min(i - 1, seps.length - 1)]));
        parts.push(convert(item, ctx));
    });
    parts.push(mapChars(close));
    return cat(parts);
}

const isFence = (el: Element | undefined): el is Element =>
    el?.localName === 'mo' && el.getAttribute('fence') === 'true' && !el.hasAttribute('minsize');

/**
 * An `mrow` opened and closed by `fence="true"` operators is `\left…\right`
 * (inner fences are `\middle`). A zero-thickness fraction between the fences
 * is a binomial-style `\genfrac` (`\binom` for parentheses). Null otherwise.
 */
function fencedRow(el: Element, ctx: Ctx): string | null {
    const c = kids(el);
    if (c.length < 2 || !isFence(c[0]) || !isFence(c[c.length - 1])) return null;
    const open = collapse(c[0].textContent).trim();
    const close = collapse(c[c.length - 1].textContent).trim();
    if (DELIMS[open] === undefined || DELIMS[close] === undefined) return null;
    const inner = c.slice(1, -1);
    if (inner.length === 1 && tableIn(inner[0])) return null; // matrix environments handle these
    const frac = inner.length === 1 ? unwrap(inner[0]) : null;
    if (frac?.localName === 'mfrac' && /^0(\.0*)?([a-z]+)?$/.test(frac.getAttribute('linethickness')?.trim() ?? '')) {
        const [n, d] = kids(frac);
        if (open === '(' && close === ')') return `\\binom{${arg(n, ctx)}}{${arg(d, ctx)}}`;
        return `\\genfrac{${DELIMS[open] === '.' ? '' : DELIMS[open]}}{${DELIMS[close] === '.' ? '' : DELIMS[close]}}{0pt}{}{${arg(n, ctx)}}{${arg(d, ctx)}}`;
    }
    const parts = inner.map(k => {
        const t = collapse(k.textContent).trim();
        return isFence(k) && DELIMS[t] !== undefined ? `\\middle${DELIMS[t]}` : null;
    });
    if (parts.every(p => p === null)) {
        return cat([`\\left${DELIMS[open]}`, row(inner, ctx), `\\right${DELIMS[close]}`]);
    }
    const pieces: string[] = [`\\left${DELIMS[open]}`];
    let run: Element[] = [];
    inner.forEach((k, i) => {
        if (parts[i] === null) { run.push(k); return; }
        pieces.push(row(run, ctx), parts[i]!);
        run = [];
    });
    pieces.push(row(run, ctx), `\\right${DELIMS[close]}`);
    return cat(pieces);
}

/**
 * True when `el` is the formula's only content (an outer wrapper, as
 * MediaWiki/MathJax emit around everything): its style sets the context
 * rather than switching it.
 */
function isWholeFormula(el: Element): boolean {
    for (let cur: Element = el; cur.localName !== 'math'; ) {
        const parent = cur.parentElement;
        if (!parent || !['mrow', 'semantics', 'math'].includes(parent.localName)) return false;
        if (kids(parent).filter(k => !k.localName.startsWith('annotation')).length !== 1) return false;
        cur = parent;
    }
    return true;
}

/**
 * `mstyle displaystyle` changes: on a lone fraction or binomial it is
 * `\dfrac`/`\tfrac`/`\dbinom`/`\tbinom`; elsewhere `\displaystyle`/`\textstyle`.
 * No output when the style already matches the context.
 */
function styled(el: Element, ctx: Ctx): string {
    const variant = el.getAttribute('mathvariant');
    const ds = el.getAttribute('displaystyle');
    const level = el.getAttribute('scriptlevel');
    const display = ds === null ? ctx.display : ds === 'true';
    const inner: Ctx = { ...ctx, display, ...(variant ? { variant } : {}) };
    const body = row(kids(el), inner);
    if (ds === null || display === ctx.display || (level !== null && level !== '0')) {
        if (level === '1' && ds === 'false') return `{\\scriptstyle ${body}}`;
        if (level === '2' && ds === 'false') return `{\\scriptscriptstyle ${body}}`;
        return body;
    }
    const only = kids(el).length === 1 ? unwrap(kids(el)[0]) : null;
    if (only?.localName === 'mfrac' && /^\\frac\{/.test(body)) return body.replace(/^\\frac/, display ? '\\dfrac' : '\\tfrac');
    if (/^\\binom\{/.test(body) && only?.localName === 'mrow') return body.replace(/^\\binom/, display ? '\\dbinom' : '\\tbinom');
    // An outer wrapper around the whole formula sets the context instead of switching it.
    if (isWholeFormula(el)) return body;
    return `{${display ? '\\displaystyle' : '\\textstyle'} ${body}}`;
}

function degrade(el: Element, ctx: Ctx): string {
    if (!ctx.degraded.includes(el.localName)) ctx.degraded.push(el.localName);
    return mapChars(el.textContent ?? '');
}

function convert(el: Element, ctx: Ctx): string {
    const c = kids(el);
    switch (el.localName) {
        case 'mrow':
            return fencedRow(el, ctx) ?? row(c, ctx);
        case 'math':
        case 'mpadded':
        case 'mtd':
        case 'mtr':
            return row(c, ctx);
        case 'mstyle':
            return styled(el, ctx);
        case 'semantics':
            return c[0] ? convert(c[0], ctx) : '';
        case 'annotation':
        case 'annotation-xml':
            return '';
        case 'maction': {
            const n = parseInt(el.getAttribute('selection') ?? '1', 10);
            const chosen = c[(Number.isFinite(n) && n >= 1 ? n : 1) - 1] ?? c[0];
            return chosen ? convert(chosen, ctx) : '';
        }
        case 'mphantom': {
            const inner = row(c, ctx);
            return inner ? `\\phantom{${inner}}` : '';
        }
        case 'mi':
            return identifier(el, ctx);
        case 'mn':
            return number(el, ctx);
        case 'mo':
            return operator(el, ctx);
        case 'mtext':
            return text(el);
        case 'ms':
            return text(el, '"');
        case 'mspace':
            return space(el);
        case 'msup':
            return scripts(base(c[0], ctx), null, arg(c[1], ctx));
        case 'msub':
            return scripts(base(c[0], ctx), arg(c[1], ctx), null);
        case 'msubsup':
            return scripts(base(c[0], ctx), arg(c[1], ctx), arg(c[2], ctx));
        case 'mfrac': {
            const lt = el.getAttribute('linethickness')?.trim();
            const num = arg(c[0], ctx);
            const den = arg(c[1], ctx);
            return lt !== undefined && /^0(\.0*)?([a-z]+)?$/.test(lt)
                ? `\\genfrac{}{}{0pt}{}{${num}}{${den}}`
                : `\\frac{${num}}{${den}}`;
        }
        case 'msqrt':
            return `\\sqrt{${row(c, ctx)}}`;
        case 'mroot':
            return `\\sqrt[${arg(c[1], ctx)}]{${arg(c[0], ctx)}}`;
        case 'mover':
        case 'munder':
        case 'munderover':
            return overUnder(el, ctx);
        case 'mtable':
            return table(el, ctx);
        case 'mfenced':
            return fenced(el, ctx);
        default:
            return degrade(el, ctx);
    }
}

/** Note every converted hit carries. */
export const CONVERTED_NOTE = 'converted from MathML';

/** A converted hit's notes: the converter note, then one per degraded element. */
export function conversionNotes(degraded: string[]): string[] {
    return [CONVERTED_NOTE, ...degraded.map(name => `uses unsupported MathML \`${name}\``)];
}

/** Approximate LaTeX for a presentation-MathML element (usually `<math>`). */
export function mathmlToLatex(math: Element): MathmlLatex {
    const ctx: Ctx = { degraded: [], variant: null, display: math.getAttribute('display') === 'block' };
    // Trim, but keep an escaped trailing space (`\ `) whole — a bare `\` would not compile.
    const latex = convert(math, ctx).replace(/^\s+/, '').replace(/(\\ )?\s*$/, (_m, esc) => esc ?? '');
    return { latex, degraded: ctx.degraded };
}
