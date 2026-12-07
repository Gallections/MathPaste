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
    '˙': '\\dot', '¨': '\\ddot', 'ˇ': '\\check', '˘': '\\breve', '´': '\\acute', '`': '\\grave',
    '⏞': '\\overbrace',
};

const UNDER_ACCENTS: Record<string, string> = {
    '_': '\\underline', '‾': '\\underline', '¯': '\\underline', '̲': '\\underline', '⏟': '\\underbrace',
};

/** Opening fence → matrix environment, with the closing fence it needs. */
const FENCED_ENVS: Record<string, { close: string; env: string }> = {
    '(': { close: ')', env: 'pmatrix' },
    '[': { close: ']', env: 'bmatrix' },
    '|': { close: '|', env: 'vmatrix' },
    '‖': { close: '‖', env: 'Vmatrix' },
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
    const raw = collapse(el.textContent).trim();
    const variant = variantOf(el, ctx);
    if (raw.length > 1 && /^[A-Za-z]+$/.test(raw)) {
        if (!variant && FUNCTIONS.has(raw)) return `\\${raw}`;
        return wrapVariant(variant ?? 'normal', raw);
    }
    return wrapVariant(variant, mapChars(raw));
}

function operator(el: Element, ctx: Ctx): string {
    const raw = collapse(el.textContent).trim();
    if (FUNCTIONS.has(raw)) return `\\${raw}`;
    const variant = el.getAttribute('mathvariant') ?? ctx.variant;
    return wrapVariant(variant === 'normal' ? null : variant, mapChars(raw));
}

function number(el: Element, ctx: Ctx): string {
    const variant = variantOf(el, ctx);
    return wrapVariant(variant === 'normal' ? null : variant, mapChars(collapse(el.textContent).trim()));
}

function text(el: Element, quote = ''): string {
    const raw = collapse(el.textContent);
    if (!raw) return '';
    if (!raw.trim() && !quote) return '\\ ';
    const body = Array.from(raw).map(ch => TEXT_ESCAPES[ch] ?? ch).join('');
    return `\\text{${quote}${body}${quote}}`;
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
    const supPart = sup === null ? '' : isPrimes(sup) ? sup : `^{${sup}}`;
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

function overUnder(el: Element, ctx: Ctx): string {
    const [b, first, second] = kids(el);
    const name = el.localName;
    if (name === 'mover' || name === 'munder') {
        const accents = name === 'mover' ? OVER_ACCENTS : UNDER_ACCENTS;
        const mark = moText(first);
        if (mark !== null && accents[mark]) return `${accents[mark]}{${arg(b, ctx)}}`;
        return name === 'mover'
            ? scripts(base(b, ctx), null, arg(first, ctx))
            : scripts(base(b, ctx), arg(first, ctx), null);
    }
    return scripts(base(b, ctx), arg(first, ctx), arg(second, ctx));
}

function table(el: Element, ctx: Ctx, env = 'matrix'): string {
    const rows: string[] = [];
    for (const tr of kids(el)) {
        if (tr.localName !== 'mtr' && tr.localName !== 'mlabeledtr') continue;
        const cells = kids(tr).filter(td => td.localName === 'mtd');
        if (tr.localName === 'mlabeledtr') cells.shift();
        rows.push(cells.map(td => row(kids(td), ctx)).join(' & '));
    }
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

function degrade(el: Element, ctx: Ctx): string {
    if (!ctx.degraded.includes(el.localName)) ctx.degraded.push(el.localName);
    return mapChars(el.textContent ?? '');
}

function convert(el: Element, ctx: Ctx): string {
    const c = kids(el);
    switch (el.localName) {
        case 'math':
        case 'mrow':
        case 'mpadded':
        case 'mtd':
        case 'mtr':
            return row(c, ctx);
        case 'mstyle': {
            const variant = el.getAttribute('mathvariant');
            return row(c, variant ? { ...ctx, variant } : ctx);
        }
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
    const ctx: Ctx = { degraded: [], variant: null };
    return { latex: convert(math, ctx).trim(), degraded: ctx.degraded };
}
