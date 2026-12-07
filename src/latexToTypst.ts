// ─── LaTeX → Typst ───────────────────────────────────────────────────────────
// Hand-written converter from LaTeX math to Typst math syntax
// (https://typst.app/docs/reference/math/). Tokenizer + recursive parser, in
// the style of latexToMathML.ts. Anything it cannot express faithfully is
// listed in `degraded` (the copy report then counts that equation approx for
// Typst); presentational no-ops (\displaystyle, \limits, \bigl, …) and pure
// spacing tweaks (\!, \hspace) are dropped without a report.
//
// Typst naming notes (checked against https://typst.app/docs/reference/symbols/sym/):
//  - Glyphs, not names, decide variants: Typst `epsilon` is ε (U+03B5), which is
//    LaTeX \varepsilon; `epsilon.alt` is ϵ (U+03F5), LaTeX \epsilon. Likewise
//    `phi` φ = \varphi and `phi.alt` ϕ = \phi. \vartheta etc. map to `*.alt`.
//  - Current names are used: `chevron.l/r` (⟨⟩), `plus.o`/`times.o`, `planck` (ħ).
//
// Output-safety rules (Typst syntax hazards LaTeX does not have):
//  - Adjacent letters/names are separated by a space (`ab` → `a b`, never the
//    unknown identifier `ab`); adjacent operator characters too (`!` `=` must
//    not fuse into the `!=` shorthand).
//  - A multi-letter name is never followed directly by `(`: `dot(x)` would be
//    an accent call, so `\cdot(b)` becomes `dot (b)`.
//  - Inside a function call's argument, LaTeX's own `,` and `;` are escaped
//    (`\,` `\;`) so they cannot split arguments or rows, and unmatched
//    brackets are escaped so they cannot pair with the call's parentheses.
//  - `/` is escaped (`\/`): a bare slash is a fraction in Typst.

import type { FormatOutput } from './renderers/types';
import { PRESENTATIONAL_NOOPS } from './presentationalCommands';

type TokenType = 'cmd' | 'lbrace' | 'rbrace' | 'sup' | 'sub' | 'amp' | 'char';
interface Token { type: TokenType; value: string; }

function tokenize(src: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (c === '\\') {
            const m = /^\\([a-zA-Z]+|[\s\S])/.exec(src.slice(i));
            if (m) {
                tokens.push({ type: 'cmd', value: m[1] });
                i += m[0].length;
                continue;
            }
        }
        const type: TokenType = c === '{' ? 'lbrace' : c === '}' ? 'rbrace' : c === '^' ? 'sup'
            : c === '_' ? 'sub' : c === '&' ? 'amp' : 'char';
        tokens.push({ type, value: c });
        i++;
    }
    return tokens;
}

// ─── Tables ───────────────────────────────────────────────────────────────────

const words = (s: string): string[] => s.trim().split(/\s+/);
const same = (s: string): Record<string, string> => Object.fromEntries(words(s).map(w => [w, w]));

const GREEK: Record<string, string> = {
    ...same(`alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau
        upsilon chi psi omega digamma
        Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma
        Tau Upsilon Phi Chi Psi Omega`),
    epsilon: 'epsilon.alt', varepsilon: 'epsilon',
    phi: 'phi.alt', varphi: 'phi',
    vartheta: 'theta.alt', varrho: 'rho.alt', varpi: 'pi.alt', varsigma: 'sigma.alt', varkappa: 'kappa.alt',
    ...Object.fromEntries(words('Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega')
        .map(g => [`var${g}`, `italic(${g})`])),
};

const SYMBOLS: Record<string, string> = {
    // Relations
    le: '<=', leq: '<=', ge: '>=', geq: '>=', ne: '!=', neq: '!=',
    ...same('approx equiv prec succ models parallel perp subset supset in smile frown'),
    sim: 'tilde.op', simeq: 'tilde.eq', cong: 'tilde.equiv', propto: 'prop',
    ll: 'lt.double', gg: 'gt.double',
    subseteq: 'subset.eq', supseteq: 'supset.eq', subsetneq: 'subset.neq', supsetneq: 'supset.neq',
    nsubseteq: 'subset.eq.not', nsupseteq: 'supset.eq.not',
    notin: 'in.not', ni: 'in.rev', owns: 'in.rev', mid: 'divides', nmid: 'divides.not',
    preceq: 'prec.eq', succeq: 'succ.eq', vdash: 'tack.r', dashv: 'tack.l', vDash: 'tack.r.double',
    doteq: 'eq.dot', coloneqq: 'colon.eq', approxeq: 'approx.eq',
    leqslant: 'lt.eq.slant', geqslant: 'gt.eq.slant', lesssim: 'lt.tilde', gtrsim: 'gt.tilde',
    nleq: 'lt.eq.not', ngeq: 'gt.eq.not', nless: 'lt.not', ngtr: 'gt.not', nsim: 'tilde.not',
    triangleleft: 'lt.tri', triangleright: 'gt.tri', lhd: 'lt.tri', rhd: 'gt.tri', triangleq: 'eq.delta',
    // Arrows
    to: '->', rightarrow: '->', gets: 'arrow.l', leftarrow: 'arrow.l', leftrightarrow: 'arrow.l.r',
    Rightarrow: 'arrow.r.double', Leftarrow: 'arrow.l.double', Leftrightarrow: 'arrow.l.r.double',
    implies: 'arrow.r.double.long', impliedby: 'arrow.l.double.long', iff: 'arrow.l.r.double.long',
    longrightarrow: 'arrow.r.long', longleftarrow: 'arrow.l.long', longleftrightarrow: 'arrow.l.r.long',
    Longrightarrow: 'arrow.r.double.long', Longleftarrow: 'arrow.l.double.long',
    Longleftrightarrow: 'arrow.l.r.double.long',
    mapsto: 'arrow.r.bar', longmapsto: 'arrow.r.long.bar',
    hookrightarrow: 'arrow.r.hook', hookleftarrow: 'arrow.l.hook',
    uparrow: 'arrow.t', downarrow: 'arrow.b', updownarrow: 'arrow.t.b',
    Uparrow: 'arrow.t.double', Downarrow: 'arrow.b.double', Updownarrow: 'arrow.t.b.double',
    nearrow: 'arrow.tr', searrow: 'arrow.br', nwarrow: 'arrow.tl', swarrow: 'arrow.bl',
    rightharpoonup: 'harpoon.rt', rightharpoondown: 'harpoon.rb',
    leftharpoonup: 'harpoon.lt', leftharpoondown: 'harpoon.lb',
    rightleftharpoons: 'harpoons.rtlb', leadsto: 'arrow.r.squiggly', rightsquigarrow: 'arrow.r.squiggly',
    // Binary operators
    pm: 'plus.minus', mp: 'minus.plus', cdot: 'dot', ast: 'ast.op', star: 'star.op', circ: 'compose',
    oplus: 'plus.o', ominus: 'minus.o', otimes: 'times.o', oslash: 'slash.o', odot: 'dot.o',
    cup: 'union', cap: 'inter', sqcup: 'union.sq', sqcap: 'inter.sq', uplus: 'union.plus',
    setminus: 'without', land: 'and', wedge: 'and', lor: 'or', vee: 'or', neg: 'not', lnot: 'not',
    wr: 'wreath', ddagger: 'dagger.double', diamond: 'diamond.stroked.small',
    ...same('times div bullet dagger'),
    // Misc
    infty: 'infinity', nexists: 'exists.not', varnothing: 'emptyset', hbar: 'planck', hslash: 'planck',
    wp: 'pee', triangle: 'triangle.stroked.t', imath: 'dotless.i', jmath: 'dotless.j',
    square: 'square.stroked', Box: 'square.stroked',
    ...same(`partial nabla forall exists emptyset ell aleph beth gimel Re Im angle top bot therefore
        because prime checkmark sharp flat natural complement`),
    // Dots
    cdots: 'dots.h.c', dotsb: 'dots.h.c', dotsm: 'dots.h.c', dotsi: 'dots.h.c',
    ldots: 'dots.h', dots: 'dots.h', dotsc: 'dots.h', dotso: 'dots.h', vdots: 'dots.v', ddots: 'dots.down',
    // Delimiters (outside \left…\right too)
    langle: 'chevron.l', rangle: 'chevron.r', lfloor: 'floor.l', rfloor: 'floor.r',
    lceil: 'ceil.l', rceil: 'ceil.r', vert: '|', lvert: '|', rvert: '|',
    Vert: 'bar.v.double', lVert: 'bar.v.double', rVert: 'bar.v.double', '|': 'bar.v.double',
    lbrace: '{', rbrace: '}', '{': '{', '}': '}', lbrack: '[', rbrack: ']', backslash: 'backslash',
    colon: ':',
    // Escaped specials
    '#': '\\#', '$': '\\$', '&': '\\&', '%': '%', '_': '\\_',
    // Modular arithmetic
    bmod: 'mod', mod: 'mod',
};

/** Big operators: Typst attaches limits/scripts to these like LaTeX does. */
const BIG_OPS: Record<string, string> = {
    sum: 'sum', prod: 'product', coprod: 'product.co',
    int: 'integral', iint: 'integral.double', iiint: 'integral.triple', iiiint: 'integral.quad',
    oint: 'integral.cont', oiint: 'integral.surf',
    bigcup: 'union.big', bigcap: 'inter.big', bigoplus: 'plus.o.big', bigotimes: 'times.o.big',
    bigodot: 'dot.o.big', bigvee: 'or.big', bigwedge: 'and.big', bigsqcup: 'union.sq.big',
    biguplus: 'union.plus.big',
};

/** LaTeX operator names that are also Typst's predefined text operators. */
const TYPST_OPERATORS = new Set(words(`arccos arcsin arctan arg cos cosh cot coth csc csch ctg deg det dim
    exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sec sech sin sinh sup tan tanh tg`));

/** LaTeX/KaTeX operator names Typst does not predefine: emitted as `op("…")`. */
const OTHER_OPERATORS = new Set(words('arcctg cosec cotg sh ch th cth injlim projlim'));

const SPACING: Record<string, string> = {
    ',': 'thin', thinspace: 'thin', ':': 'med', '>': 'med', medspace: 'med',
    ';': 'thick', thickspace: 'thick', quad: 'quad', qquad: 'wide', ' ': 'space', enspace: 'space.en',
};

/** Negative/explicit spacing and invisible struts: dropped without a report. */
const SILENT_DROPS = new Set(words('! negthinspace negmedspace negthickspace nonumber notag allowbreak nobreak strut mathstrut'));
/** Spacing / labelling commands whose single braced argument is consumed and dropped silently. */
const SILENT_DROP_WITH_ARG = new Set(words('hspace hskip kern mkern mskip mspace label vphantom'));

/** Commands that wrap their argument in a one-argument Typst function. */
const WRAPPERS: Record<string, string> = {
    // Ruling R25: \mathbf / \mathsf are upright in LaTeX, but Typst's bold/sans
    // keep single letters italic, so they are wrapped in upright(…).
    // \boldsymbol / \bm are bold italic, which is Typst's bold as is.
    mathbf: 'upright(bold', mathsf: 'upright(sans', boldsymbol: 'bold', bm: 'bold', mathit: 'italic',
    mathcal: 'cal', mathscr: 'scr', mathfrak: 'frak', mathtt: 'mono',
    hat: 'hat', widehat: 'hat', tilde: 'tilde', widetilde: 'tilde', bar: 'macron',
    overline: 'overline', underline: 'underline',
    vec: 'arrow', overrightarrow: 'arrow', overleftarrow: 'arrow.l', overleftrightarrow: 'arrow.l.r',
    dot: 'dot', ddot: 'dot.double', dddot: 'dot.triple', acute: 'acute', grave: 'grave',
    breve: 'breve', check: 'caron', mathring: 'circle',
    cancel: 'cancel', overbracket: 'overbracket', underbracket: 'underbracket',
};

/** Commands whose argument is kept as is (pure positioning / no Typst analogue needed). */
const TRANSPARENT = new Set(words('mathnormal smash clap mathclap llap rlap mathllap mathrlap substack'));

/** Text-mode commands → wrapper around the quoted string (null = plain string). */
const TEXT_COMMANDS: Record<string, string | null> = {
    text: null, textrm: null, textnormal: null, textup: null, mbox: null, hbox: null, mathtext: null,
    textbf: 'bold', textit: 'italic', emph: 'italic', textsf: 'sans', texttt: 'mono',
};

/** Text-mode accent commands → combining character (composed with NFC). */
const TEXT_ACCENTS: Record<string, string> = {
    "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄',
    '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', r: '̊',
};

/** Text-mode symbol commands. `\i` / `\j` are the dotless letters accents sit on. */
const TEXT_SYMBOLS: Record<string, string> = { i: 'ı', j: 'ȷ', textbackslash: '\\', ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ' };

/**
 * The letter a text accent applies to, starting at `tokens[j]`: a `{…}` group
 * or the next character. A dotless `\i` / `\j` under an accent is the
 * ordinary letter. `end` is the index after what was consumed.
 */
function accentBase(tokens: Token[], j: number): { base: string; end: number } {
    while (tokens[j]?.type === 'char' && /\s/.test(tokens[j].value)) j++;
    const read = (t: Token) => (t.type === 'cmd' ? ({ i: 'i', j: 'j' } as Record<string, string>)[t.value] ?? '' : t.value);
    const t = tokens[j];
    if (!t) return { base: '', end: j };
    if (t.type !== 'lbrace') return { base: t.type === 'rbrace' ? '' : read(t), end: t.type === 'rbrace' ? j : j + 1 };
    let base = '';
    for (j++; j < tokens.length && tokens[j].type !== 'rbrace'; j++) base += read(tokens[j]);
    return { base, end: j + 1 };
}

const CLASSES: Record<string, string> = {
    mathbin: 'binary', mathrel: 'relation', mathopen: 'opening', mathclose: 'closing',
    mathpunct: 'punctuation', mathord: 'normal',
};

/** `\not` + relation → Typst's negated symbol. */
const NEGATED: Record<string, string> = {
    '=': '!=', '<': 'lt.not', '>': 'gt.not',
    in: 'in.not', subset: 'subset.not', supset: 'supset.not', subseteq: 'subset.eq.not',
    supseteq: 'supset.eq.not', equiv: 'equiv.not', sim: 'tilde.not', approx: 'approx.not',
    le: 'lt.eq.not', leq: 'lt.eq.not', ge: 'gt.eq.not', geq: 'gt.eq.not', mid: 'divides.not',
    exists: 'exists.not', prec: 'prec.not', succ: 'succ.not',
};

const MATRIX_DELIMS: Record<string, string> = {
    pmatrix: '"("', bmatrix: '"["', Bmatrix: '"{"', vmatrix: '"|"', Vmatrix: '"‖"',
    matrix: '#none', smallmatrix: '#none', array: '#none', subarray: '#none',
};

const CASES_ENVS: Record<string, string> = { cases: '', dcases: '', rcases: 'reverse: #true, ' };

const ALIGNED_ENVS = new Set(words(`aligned align align* alignat alignat* alignedat split gathered gather gather*
    equation equation* multline multline* eqnarray eqnarray*`));

// ─── Output helpers ───────────────────────────────────────────────────────────

const WORD_START = /^[\p{L}\p{N}"]/u;
const OPERATOR_CHARS = new Set('<>=!-:|~*+[]');

/**
 * Whether two adjacent output pieces need a separating space so Typst does
 * not read them as one token (see the header's output-safety rules).
 */
function needsSpace(prev: string, next: string): boolean {
    if (prev.endsWith('\\') || next === '\\') return true; // line break `\` must stand alone
    const a = prev[prev.length - 1];
    const b = next[0];
    if (/[\p{L}\p{N}")]$/u.test(prev) && WORD_START.test(next)) return true;
    if (a === "'" && WORD_START.test(next)) return false;
    if (OPERATOR_CHARS.has(a) && OPERATOR_CHARS.has(b)) return true;
    if (/\p{L}$/u.test(prev) && b === '.') return true;
    if (a === '.' && /\p{L}/u.test(b)) return true;
    // `name(` is a call (`dot(x)` is an accent!) and `name[` could read as a
    // content-block argument; a lone letter before `(` is plain f(x).
    if (b === '[' && /[\p{L}\p{N})]$/u.test(prev)) return true;
    if (b === '(' && /[\p{L}\p{N})]$/u.test(prev) && !/^\p{L}$/u.test(prev)) return true;
    return false;
}

function join(pieces: string[]): string {
    let out = '';
    let last = '';
    for (const p of pieces) {
        if (!p) continue;
        if (last && needsSpace(last, p)) out += ' ';
        out += p;
        last = p;
    }
    return out;
}

const OPENERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const CLOSERS = new Set([')', ']', '}']);

/**
 * Escapes the brackets in `s` that do not pair up (strict type matching),
 * skipping string literals and existing escapes — so a call argument or a
 * parenthesised script can never pair with the surrounding call's parens.
 */
function balance(s: string): string {
    const stack: number[] = [];
    const bad = new Set<number>();
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '\\') { i++; continue; }
        if (c === '"') {
            for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === '\\') i++;
            continue;
        }
        if (c in OPENERS) stack.push(i);
        else if (CLOSERS.has(c)) {
            const top = stack[stack.length - 1];
            if (top !== undefined && OPENERS[s[top]] === c) stack.pop();
            else bad.add(i);
        }
    }
    for (const i of stack) bad.add(i);
    if (bad.size === 0) return s;
    let out = '';
    for (let i = 0; i < s.length; i++) out += (bad.has(i) ? '\\' : '') + s[i];
    return out;
}

/** A call argument: brackets balanced, never empty. */
const callArg = (s: string): string => balance(s) || '""';

/** A script: bare when it is a single Typst token, else parenthesised. */
function script(s: string): string {
    if (/^(?:\p{L}+|\p{N}+|"(?:[^"\\]|\\.)*")$/u.test(s)) return s;
    return `(${balance(s)})`;
}

const quote = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

interface Atom {
    text: string;
    /** A braced group of more than one piece (needs `attach` to take scripts). */
    multi?: boolean;
}

// ─── Parser ───────────────────────────────────────────────────────────────────

class Parser {
    private pos = 0;

    constructor(
        private readonly tokens: Token[],
        /** Constructs Typst cannot express, de-duplicated in first-seen order. */
        readonly degraded: Set<string>,
        /** > 0 while inside a Typst call's argument: `,` and `;` are escaped. */
        private argDepth = 0,
    ) {}

    private peek(): Token | undefined { return this.tokens[this.pos]; }
    private next(): Token | undefined { return this.tokens[this.pos++]; }
    private atEnd(): boolean { return this.pos >= this.tokens.length; }

    private isSpace(t: Token | undefined): boolean {
        return t?.type === 'char' && /\s/.test(t.value);
    }

    private skipSpaces(): void {
        while (this.isSpace(this.peek())) this.pos++;
    }

    /** Runs `fn` as a call argument (commas/semicolons escaped). */
    private inArg<T>(fn: () => T): T {
        this.argDepth++;
        try { return fn(); } finally { this.argDepth--; }
    }

    private isCmd(t: Token | undefined, ...names: string[]): boolean {
        return t?.type === 'cmd' && names.includes(t.value);
    }

    /** Whole input; stray closing braces are skipped. */
    parseAll(): string {
        const pieces: string[] = [];
        while (!this.atEnd()) {
            pieces.push(join(this.parseSeq()));
            if (this.peek()?.type === 'rbrace') this.next();
        }
        return join(pieces);
    }

    /** Pieces until a closing brace, end of input, or a token `stop` accepts (not consumed). */
    parseSeq(stop?: (t: Token) => boolean): string[] {
        const infix = this.infixAhead(stop);
        if (infix) return this.inArg(() => this.parseInfix(infix, stop));
        const pieces: string[] = [];
        while (!this.atEnd()) {
            const tok = this.peek()!;
            if (tok.type === 'rbrace' || stop?.(tok)) break;
            if (this.isSpace(tok)) { this.next(); continue; }
            if (tok.type === 'char' && /[0-9]/.test(tok.value)) {
                pieces.push(this.applyScripts({ text: this.readNumber() }));
                continue;
            }
            pieces.push(this.applyScripts(this.parseAtom()));
        }
        return pieces;
    }

    /**
     * The TeX infix fraction command (`\over`, `\choose`, `\atop`) at this
     * sequence's own brace level before it ends, if any.
     */
    private infixAhead(stop?: (t: Token) => boolean): string | null {
        let depth = 0;
        for (let i = this.pos; i < this.tokens.length; i++) {
            const t = this.tokens[i];
            if (t.type === 'lbrace') depth++;
            else if (t.type === 'rbrace' && depth-- === 0) return null;
            else if (depth === 0 && stop?.(t)) return null;
            else if (depth === 0 && this.isCmd(t, 'over', 'choose', 'atop')) return t.value;
        }
        return null;
    }

    /** `a \over b` → `frac(a, b)`; `\choose` → `binom`; `\atop` (no rule) → `frac`, reported. */
    private parseInfix(infix: string, stop?: (t: Token) => boolean): string[] {
        const isInfix = (t: Token) => this.isCmd(t, infix) || !!stop?.(t);
        const num = join(this.parseSeq(isInfix));
        if (this.isCmd(this.peek(), infix)) this.next();
        const den = join(this.parseSeq(stop));
        if (infix === 'atop') this.degraded.add('\\atop');
        return [`${infix === 'choose' ? 'binom' : 'frac'}(${callArg(num)}, ${callArg(den)})`];
    }

    private readNumber(): string {
        let digits = '';
        for (;;) {
            const t = this.peek();
            if (t?.type !== 'char') break;
            const following = this.tokens[this.pos + 1];
            if (/[0-9]/.test(t.value) || (t.value === '.' && following?.type === 'char' && /[0-9]/.test(following.value) && digits)) {
                digits += t.value;
                this.next();
            } else break;
        }
        return digits;
    }

    /** `{…}` group contents, joined; the braces are consumed. */
    private parseGroupPieces(): string[] {
        this.next(); // {
        const pieces = this.parseSeq();
        if (this.peek()?.type === 'rbrace') this.next();
        return pieces;
    }

    /** A command argument: a `{…}` group or a single atom (no scripts). */
    private parseArg(): string {
        this.skipSpaces();
        const t = this.peek();
        if (!t || t.type === 'rbrace') return '';
        if (t.type === 'lbrace') return join(this.parseGroupPieces());
        return this.parseAtom().text;
    }

    /** A command argument that becomes a Typst call argument. */
    private callArgument(): string {
        return callArg(this.inArg(() => this.parseArg()));
    }

    /** Raw tokens of a `{…}` group (braces consumed, nesting kept), or [] when none follows. */
    private readGroupTokens(): Token[] {
        this.skipSpaces();
        if (this.peek()?.type !== 'lbrace') return [];
        this.next();
        const out: Token[] = [];
        let depth = 1;
        while (!this.atEnd()) {
            const t = this.next()!;
            if (t.type === 'lbrace') depth++;
            if (t.type === 'rbrace' && --depth === 0) break;
            out.push(t);
        }
        return out;
    }

    /** Raw text of a `{…}` group (for environment names and column specs). */
    private readRawGroup(): string {
        return this.readGroupTokens().map(t => (t.type === 'cmd' ? `\\${t.value}` : t.value)).join('');
    }

    /** Tokens of an optional `[…]` argument, or null when none follows. */
    private readOptionalTokens(): Token[] | null {
        const save = this.pos;
        this.skipSpaces();
        if (!(this.peek()?.type === 'char' && this.peek()!.value === '[')) {
            this.pos = save;
            return null;
        }
        this.next();
        const out: Token[] = [];
        let depth = 0;
        while (!this.atEnd()) {
            const t = this.next()!;
            if (t.type === 'lbrace') depth++;
            if (t.type === 'rbrace') depth--;
            if (depth === 0 && t.type === 'char' && t.value === ']') break;
            out.push(t);
        }
        return out;
    }

    /** Converts a token slice with a child parser sharing this one's report. */
    private sub(tokens: Token[], argDepth = this.argDepth): string {
        return new Parser(tokens, this.degraded, argDepth).parseAll();
    }

    /** Whether the `{` at the current position closes into `^`, `_` or `'`. */
    private groupTakesScripts(): boolean {
        let depth = 0;
        let i = this.pos;
        for (; i < this.tokens.length; i++) {
            const t = this.tokens[i];
            if (t.type === 'lbrace') depth++;
            if (t.type === 'rbrace' && --depth === 0) break;
        }
        for (i++; i < this.tokens.length && this.isSpace(this.tokens[i]); i++);
        const t = this.tokens[i];
        return t?.type === 'sup' || t?.type === 'sub' || (t?.type === 'char' && t.value === "'");
    }

    private applyScripts(atom: Atom): string {
        let sub: string | null = null;
        let sup: string | null = null;
        let primes = 0;
        for (;;) {
            const save = this.pos;
            this.skipSpaces();
            const t = this.peek();
            if (this.isCmd(t, 'limits', 'nolimits')) { this.next(); continue; }
            if (t?.type === 'char' && t.value === "'") { this.next(); primes++; continue; }
            if (t?.type === 'sup' || t?.type === 'sub') {
                this.next();
                const arg = this.parseArg();
                if (t.type === 'sub') sub = arg;
                else if (/^prime(?: prime)*$/.test(arg)) primes += arg.split(' ').length;
                else sup = arg;
                continue;
            }
            this.pos = save;
            break;
        }
        if (sub === null && sup === null && primes === 0) return atom.text;
        if (sub === '') sub = null;
        if (sup === '') sup = null;
        if (sub === null && sup === null && primes === 0) return atom.text;

        if (atom.multi) {
            const top = [...Array<string>(primes).fill('prime'), ...(sup !== null ? [sup] : [])].join(' ');
            const args = [callArg(atom.text)];
            if (sub !== null) args.push(`b: ${callArg(sub)}`);
            if (top) args.push(`t: ${callArg(top)}`);
            return `attach(${args.join(', ')})`;
        }
        const base = atom.text === '' ? '""' : atom.text;
        return base + "'".repeat(primes)
            + (sub !== null ? `_${script(sub)}` : '')
            + (sup !== null ? `^${script(sup)}` : '');
    }

    private parseAtom(): Atom {
        const tok = this.peek();
        if (!tok) return { text: '' };

        if (tok.type === 'lbrace') {
            const scripted = this.groupTakesScripts();
            const pieces = scripted ? this.inArg(() => this.parseGroupPieces()) : this.parseGroupPieces();
            return { text: join(pieces), multi: pieces.filter(Boolean).length > 1 };
        }
        if (tok.type === 'sup' || tok.type === 'sub') return { text: '' }; // base-less script
        this.next();
        if (tok.type === 'rbrace') return { text: '' };
        if (tok.type === 'amp') return { text: '&' };
        if (tok.type === 'cmd') return { text: this.parseCommand(tok.value) };
        return { text: this.charText(tok.value) };
    }

    private charText(c: string): string {
        if ((c === ',' || c === ';') && this.argDepth > 0) return `\\${c}`;
        if (c === '/' || c === '"' || c === '#' || c === '$' || c === '@') return `\\${c}`;
        if (c === '~') return 'space';
        return c;
    }

    private parseCommand(name: string): string {
        if (name in GREEK) return GREEK[name];
        if (name in BIG_OPS) return BIG_OPS[name];
        if (TYPST_OPERATORS.has(name)) return name;
        if (OTHER_OPERATORS.has(name)) return `op("${name}")`;
        if (name in SYMBOLS) return SYMBOLS[name];
        if (name in SPACING) return SPACING[name];
        if (PRESENTATIONAL_NOOPS.has(name) || SILENT_DROPS.has(name)) return '';
        if (SILENT_DROP_WITH_ARG.has(name)) {
            if (this.peek()?.type === 'char' && this.peek()!.value === '*') this.next();
            this.readGroupTokens();
            return '';
        }

        switch (name) {
            case 'frac': case 'dfrac': case 'tfrac': case 'cfrac':
                return `frac(${this.callArgument()}, ${this.callArgument()})`;
            case 'binom': case 'dbinom': case 'tbinom':
                return `binom(${this.callArgument()}, ${this.callArgument()})`;
            case 'sqrt': {
                const index = this.readOptionalTokens();
                const radicand = this.callArgument();
                return index ? `root(${callArg(this.sub(index, this.argDepth + 1))}, ${radicand})` : `sqrt(${radicand})`;
            }
            case 'mathbb': return this.blackboard();
            case 'mathrm': case 'mathup': return this.upright();
            case 'operatorname': return this.operatorName();
            case 'mathop': return `op(${this.callArgument()})`;
            case 'pmod': return `quad (mod ${this.parseArg()})`;
            case 'pod': return `quad (${this.parseArg()})`;
            case 'overset': case 'stackrel': case 'underset': {
                const annotation = this.parseArg();
                const base = this.callArgument();
                return `limits(${base})${name === 'underset' ? '_' : '^'}${script(annotation)}`;
            }
            case 'overbrace': case 'underbrace': {
                const body = this.callArgument();
                const save = this.pos;
                this.skipSpaces();
                const wanted = name === 'overbrace' ? 'sup' : 'sub';
                if (this.peek()?.type === wanted) {
                    this.next();
                    return `${name}(${body}, ${this.callArgument()})`;
                }
                this.pos = save;
                return `${name}(${body})`;
            }
            case 'xrightarrow': case 'xleftarrow': {
                const below = this.readOptionalTokens();
                const above = this.parseArg();
                const arrow = name === 'xrightarrow' ? 'arrow.r' : 'arrow.l';
                const b = below ? this.sub(below, 0) : '';
                return `stretch(${arrow})` + (b ? `_${script(b)}` : '') + (above ? `^${script(above)}` : '');
            }
            case 'bcancel': return `cancel(${this.callArgument()}, inverted: #true)`;
            case 'xcancel': return `cancel(${this.callArgument()}, cross: #true)`;
            case 'not': return this.negation();
            case 'left': return this.leftRight();
            case 'right': case 'middle': return this.delimiter();
            case 'begin': return this.environment();
            case 'end': this.readRawGroup(); return '';
            case '\\': case 'cr': case 'newline':
                this.readOptionalTokens();
                return '\\';
            case 'hline': case 'hdashline':
                this.degraded.add(`\\${name}`);
                return '';
        }

        if (name in WRAPPERS) {
            const wrapper = WRAPPERS[name];
            const closing = ')'.repeat(wrapper.split('(').length);
            return `${wrapper}(${this.callArgument()}${closing}`;
        }
        if (name in TEXT_COMMANDS) {
            const wrapper = TEXT_COMMANDS[name];
            const text = this.textGroup();
            return wrapper && text ? `${wrapper}(${text})` : text;
        }
        if (name in CLASSES) return `class("${CLASSES[name]}", ${this.callArgument()})`;
        if (TRANSPARENT.has(name)) return this.parseArg();

        // Expressible only as styling or layout Typst math lacks: keep content, report.
        if (name === 'color') { this.degraded.add('\\color'); this.readGroupTokens(); return ''; }
        if (name === 'textcolor' || name === 'colorbox') {
            this.degraded.add(`\\${name}`);
            this.readGroupTokens();
            return this.parseArg();
        }
        if (name === 'tag' || name === 'phantom' || name === 'hphantom') {
            this.degraded.add(`\\${name}`);
            this.readGroupTokens();
            return '';
        }

        // Unknown (ruling R26): emitted as a Typst string so the paste still
        // compiles (a bare `foo` is an unknown variable), and reported. A
        // following braced argument is left in the stream and converts as a group.
        this.degraded.add(`\\${name}`);
        return /^[a-zA-Z]+$/.test(name) ? quote(name) : '';
    }

    /** `\mathbb{R}` → `RR`; anything else → `bb(…)`. */
    private blackboard(): string {
        const save = this.pos;
        const raw = this.readGroupTokens();
        if (raw.length === 1 && raw[0].type === 'char' && /^[A-Z]$/.test(raw[0].value)) {
            return raw[0].value + raw[0].value;
        }
        this.pos = save;
        return `bb(${this.callArgument()})`;
    }

    /** `\mathrm{d}` → `upright(d)`; a run of letters → `upright("Var")`. */
    private upright(): string {
        const save = this.pos;
        const raw = this.readGroupTokens();
        const letters = raw.filter(t => !this.isSpace(t));
        if (letters.length > 1 && letters.every(t => t.type === 'char' && /^\p{L}$/u.test(t.value))) {
            return `upright(${quote(letters.map(t => t.value).join(''))})`;
        }
        this.pos = save;
        return `upright(${this.callArgument()})`;
    }

    /**
     * `\operatorname{f}` → `op("f")`; the starred form takes limits. Only a
     * name of letters (and spacing) becomes a string; anything with other
     * commands in it (`\mathrm{sgn}`, `\mathbb{E}`) converts as math: `op(EE)`.
     */
    private operatorName(): string {
        let limits = false;
        if (this.peek()?.type === 'char' && this.peek()!.value === '*') {
            this.next();
            limits = true;
        }
        const options = limits ? ', limits: #true' : '';
        const save = this.pos;
        const tokens = this.readGroupTokens();
        const plain = tokens.every(t => (t.type === 'char' && /^[\p{L}\s]$/u.test(t.value))
            || (t.type === 'cmd' && t.value in SPACING));
        if (!plain) {
            this.pos = save;
            return `op(${this.callArgument()}${options})`;
        }
        const raw = tokens.map(t => (t.type === 'cmd' ? ' ' : t.value)).join('').replace(/\s+/g, ' ').trim();
        return `op(${quote(raw)}${options})`;
    }

    /**
     * `\text{…}` → a quoted string. Inline `$…$` inside it converts as math;
     * text accents (`\'e`, `\c{c}`) become the accented Unicode character.
     */
    private textGroup(): string {
        const tokens = this.readGroupTokens();
        const pieces: string[] = [];
        let text = '';
        let math: Token[] | null = null;
        const flushText = () => { if (text) pieces.push(quote(text)); text = ''; };
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i];
            if (t.type === 'char' && t.value === '$') {
                if (math) { pieces.push(this.sub(math)); math = null; }
                else { flushText(); math = []; }
                continue;
            }
            if (math) { math.push(t); continue; }
            if (t.type === 'lbrace' || t.type === 'rbrace') continue;
            if (t.type === 'cmd') {
                if (t.value in TEXT_ACCENTS) {
                    const { base, end } = accentBase(tokens, i + 1);
                    if (base) text += (base + TEXT_ACCENTS[t.value]).normalize('NFC');
                    else this.degraded.add(`\\${t.value}`);
                    i = end - 1;
                } else if (t.value in TEXT_SYMBOLS) text += TEXT_SYMBOLS[t.value];
                else if (/^[\s,;:]$/.test(t.value) || t.value === 'quad' || t.value === 'qquad') text += ' ';
                else if (!/^[a-zA-Z]+$/.test(t.value)) text += t.value;
                else this.degraded.add(`\\${t.value}`);
                continue;
            }
            text += /\s/.test(t.value) ? ' ' : t.value;
        }
        if (math) pieces.push(this.sub(math));
        flushText();
        return join(pieces);
    }

    private negation(): string {
        this.skipSpaces();
        const t = this.peek();
        const key = t?.type === 'cmd' || t?.type === 'char' ? t.value : '';
        if (key in NEGATED) {
            this.next();
            return NEGATED[key];
        }
        this.degraded.add('\\not');
        return '';
    }

    /** The delimiter after `\left`, `\right`, `\middle` or `\big…`: '' for `.`. */
    private readDelimiter(): string {
        this.skipSpaces();
        const t = this.next();
        if (!t) return '';
        if (t.type === 'char') {
            if (t.value === '.') return '';
            if (t.value === '<') return 'chevron.l';
            if (t.value === '>') return 'chevron.r';
            return t.value;
        }
        if (t.type === 'cmd') {
            if (t.value in SYMBOLS) return SYMBOLS[t.value];
            this.degraded.add(`\\${t.value}`);
            return /^[a-zA-Z]+$/.test(t.value) ? quote(t.value) : '';
        }
        return '';
    }

    /** Stray `\right` / `\middle`: just the delimiter. */
    private delimiter(): string {
        return this.readDelimiter();
    }

    /** `\left( … \right)` → `lr(( … ))`; `.` omits that side. */
    private leftRight(): string {
        const open = this.readDelimiter();
        const inner = this.inArg(() => {
            const pieces: string[] = [];
            for (;;) {
                pieces.push(...this.parseSeq(t => this.isCmd(t, 'right', 'middle')));
                if (this.isCmd(this.peek(), 'middle')) {
                    this.next();
                    const d = this.readDelimiter();
                    if (d) pieces.push(`mid(${d})`);
                    continue;
                }
                return join(pieces);
            }
        });
        let close = '';
        if (this.isCmd(this.peek(), 'right')) {
            this.next();
            close = this.readDelimiter();
        }
        return `lr(${balance([open, inner, close].filter(Boolean).join(' '))})`;
    }

    private environment(): string {
        const name = this.readRawGroup().trim();
        let spec = '';
        if (name === 'array' || name === 'subarray') spec = this.readRawGroup();
        if (name.startsWith('alignat') || name === 'alignedat') this.readRawGroup();

        const delim = MATRIX_DELIMS[name];
        const cases = CASES_ENVS[name];
        const callLike = delim !== undefined || cases !== undefined;
        if (!callLike && !ALIGNED_ENVS.has(name)) this.degraded.add(`\\begin{${name}}`);
        const align = spec ? this.columnAlign(name, spec) : '';

        const rows = callLike ? this.inArg(() => this.readRows()) : this.readRows();
        if (delim !== undefined) {
            const body = rows.map(r => r.map(c => callArg(c)).join(', ')).join('; ');
            return `mat(delim: ${delim}${align}${body ? `, ${body}` : ''})`;
        }
        if (cases !== undefined) {
            return `cases(${cases}${rows.map(r => balance(joinCells(r))).join(', ')})`;
        }
        return rows.map(joinCells).join(' \\ ');
    }

    /**
     * An `array` column spec as a `mat` option. Typst's `mat` has one
     * alignment for all columns: uniform `l` / `r` → `, align: left|right`,
     * uniform `c` → '' (the default). Mixed columns, rules (`|`) or anything
     * else (`p{…}`, `@{…}`) cannot be expressed and are reported.
     */
    private columnAlign(name: string, spec: string): string {
        const cols = spec.replace(/\s+/g, '');
        if (/^(l+|c+|r+)$/.test(cols)) {
            return cols[0] === 'l' ? ', align: left' : cols[0] === 'r' ? ', align: right' : '';
        }
        this.degraded.add(`\\begin{${name}}`);
        return '';
    }

    /** Rows of cells up to the matching `\end{…}` (consumed). Trailing empty rows are dropped. */
    private readRows(): string[][] {
        const rows: string[][] = [];
        let row: string[] = [];
        const isBoundary = (t: Token) => t.type === 'amp' || this.isCmd(t, '\\', 'cr', 'end');
        for (;;) {
            row.push(join(this.parseSeq(isBoundary)));
            const t = this.next();
            if (!t || t.type === 'rbrace') { rows.push(row); break; }
            if (t.type === 'amp') continue;
            if (t.type === 'cmd' && t.value === 'end') {
                this.readRawGroup();
                rows.push(row);
                break;
            }
            this.readOptionalTokens(); // `\\[2pt]`
            rows.push(row);
            row = [];
        }
        while (rows.length > 0 && rows[rows.length - 1].every(c => c === '')) rows.pop();
        return rows;
    }
}

/** Alignment cells joined with `&`: `a &=b`. */
function joinCells(cells: string[]): string {
    return cells.reduce((acc, cell, i) => (i === 0 ? cell : `${acc}${acc ? ' ' : ''}&${cell}`), '');
}

/**
 * Converts LaTeX math to Typst math (the text between Typst's `$` delimiters).
 * `degraded` lists what could not be expressed (`\cmd`, `\begin{env}`),
 * de-duplicated in first-seen order; empty means the conversion is exact.
 */
export function latexToTypst(latex: string): FormatOutput {
    const degraded = new Set<string>();
    const text = new Parser(tokenize(latex.trim()), degraded).parseAll();
    return { text, degraded: Array.from(degraded) };
}
