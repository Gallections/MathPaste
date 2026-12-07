// Site-defined TeX macros: parse their definitions (in-page `\newcommand` /
// `\def`, or MathJax's `tex.macros` config), expand them into standard LaTeX,
// and find commands that are neither standard nor defined. Hand-written, no
// dependencies, synchronous.
//
// Expansion works on TeX tokens, not substrings: a control word is a
// backslash plus its maximal run of letters, so `\R` never matches inside
// `\Rightarrow`. Arguments are brace groups or single tokens (spaces before
// them skipped), `#1`…`#9` are substituted, and a macro may take an optional
// `[default]` first argument. Expansion is recursive — a macro's
// substituted body (arguments included) is expanded again one level deeper —
// with a depth cap and a total-work budget, so runaway definitions stop
// (`capped`) instead of hanging the copy. A macro body cannot consume tokens
// that follow its call site (TeX can; site macros practically never do).

import { STANDARD_COMMANDS } from './standardCommands';

export type MacroTable = Record<string, { body: string; nargs: number; defaultArg?: string }>;

type Def = MacroTable[string];

/** Expansions per call before giving up, whatever the depth (exponential definitions). */
const MAX_EXPANSIONS = 10_000;
/** Total expanded-body length (all levels) past which expansion stops. */
const MAX_LENGTH = 100_000;

const DEFINERS = new Set(['newcommand', 'renewcommand', 'providecommand', 'def', 'gdef', 'edef', 'xdef', 'DeclareMathOperator']);

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isLetter = (c: string | undefined) => c !== undefined && /^[A-Za-z]$/.test(c);
const isSpace = (c: string | undefined) => c !== undefined && /^\s$/.test(c);

type Token =
    | { kind: 'cs'; name: string; start: number; end: number }
    | { kind: 'char'; ch: string; start: number; end: number }
    | { kind: 'comment'; start: number; end: number };

const CONTROL_WORD = /[A-Za-z]+/y;

/** The token starting at `i` (which must be < s.length). */
function tokenAt(s: string, i: number): Token {
    const c = s[i];
    if (c === '\\') {
        CONTROL_WORD.lastIndex = i + 1;
        const m = CONTROL_WORD.exec(s);
        if (m) return { kind: 'cs', name: m[0], start: i, end: i + 1 + m[0].length };
        if (i + 1 < s.length) return { kind: 'cs', name: s[i + 1], start: i, end: i + 2 };
        return { kind: 'char', ch: c, start: i, end: i + 1 };
    }
    if (c === '%') {
        const nl = s.indexOf('\n', i);
        return { kind: 'comment', start: i, end: nl < 0 ? s.length : nl + 1 };
    }
    return { kind: 'char', ch: c, start: i, end: i + 1 };
}

function skipSpaces(s: string, i: number): number {
    while (i < s.length && isSpace(s[i])) i++;
    return i;
}

/** The brace group opening at `i` (`s[i] === '{'`): its inner text and the index after `}`; null if unbalanced. */
function readGroup(s: string, i: number): { content: string; end: number } | null {
    let depth = 0;
    for (let j = i; j < s.length;) {
        const t = tokenAt(s, j);
        if (t.kind === 'char' && t.ch === '{') depth++;
        else if (t.kind === 'char' && t.ch === '}' && --depth === 0) return { content: s.slice(i + 1, j), end: t.end };
        j = t.end;
    }
    return null;
}

/** An undelimited argument at `i`: a brace group's content or one token. Missing → empty. */
function readArg(s: string, i: number): { content: string; end: number } {
    const j = skipSpaces(s, i);
    if (j >= s.length || s[j] === '}') return { content: '', end: j };
    if (s[j] === '{') return readGroup(s, j) ?? { content: s.slice(j + 1), end: s.length };
    const t = tokenAt(s, j);
    return { content: s.slice(t.start, t.end), end: t.end };
}

/** `{x}` → `x` when one brace group is the whole text (as TeX strips it from an argument). */
function unbrace(text: string): string {
    if (text[0] !== '{') return text;
    const g = readGroup(text, 0);
    return g && g.end === text.length ? g.content : text;
}

/** An optional `[...]` argument at `i` (brackets inside braces don't close it), or null. */
function readOptional(s: string, i: number): { content: string; end: number } | null {
    const j = skipSpaces(s, i);
    if (s[j] !== '[') return null;
    let depth = 0;
    for (let k = j + 1; k < s.length;) {
        const t = tokenAt(s, k);
        if (t.kind === 'char') {
            if (t.ch === '{') depth++;
            else if (t.ch === '}') depth--;
            else if (t.ch === ']' && depth === 0) return { content: unbrace(s.slice(j + 1, k)), end: t.end };
        }
        k = t.end;
    }
    return null;
}

/** A command name being defined at `i`: `\x` or `{\x}`. */
function readDefinedName(s: string, i: number): { name: string; end: number } | null {
    const j = skipSpaces(s, i);
    if (j >= s.length) return null;
    if (s[j] === '{') {
        const g = readGroup(s, j);
        const inner = g?.content.trim();
        if (!g || !inner) return null;
        const t = tokenAt(inner, 0);
        return t.kind === 'cs' && t.end === inner.length ? { name: t.name, end: g.end } : null;
    }
    const t = tokenAt(s, j);
    return t.kind === 'cs' ? { name: t.name, end: t.end } : null;
}

function readStar(s: string, i: number): { star: boolean; end: number } {
    const j = skipSpaces(s, i);
    return s[j] === '*' ? { star: true, end: j + 1 } : { star: false, end: i };
}

function readBody(s: string, i: number): { content: string; end: number } | null {
    const j = skipSpaces(s, i);
    return s[j] === '{' ? readGroup(s, j) : null;
}

/** The definition whose defining command is the token `t`, or null if malformed / unsupported. */
function readDefinition(s: string, t: Token & { kind: 'cs' }): { name: string; def: Def; end: number } | null {
    if (t.name === 'DeclareMathOperator') {
        const star = readStar(s, t.end);
        const name = readDefinedName(s, star.end);
        const body = name && readBody(s, name.end);
        if (!name || !body) return null;
        return { name: name.name, def: { body: `\\operatorname${star.star ? '*' : ''}{${body.content}}`, nargs: 0 }, end: body.end };
    }
    if (t.name === 'newcommand' || t.name === 'renewcommand' || t.name === 'providecommand') {
        const name = readDefinedName(s, readStar(s, t.end).end);
        if (!name) return null;
        let end = name.end;
        let nargs = 0;
        let defaultArg: string | undefined;
        const n = readOptional(s, end);
        if (n) {
            if (!/^\s*[0-9]\s*$/.test(n.content)) return null;
            nargs = Number(n.content.trim());
            end = n.end;
            const d = readOptional(s, end);
            if (d) {
                defaultArg = d.content;
                end = d.end;
            }
        }
        const body = readBody(s, end);
        if (!body) return null;
        const def: Def = { body: body.content, nargs };
        if (defaultArg !== undefined && nargs > 0) def.defaultArg = defaultArg;
        return { name: name.name, def, end: body.end };
    }
    // \def, \gdef, \edef, \xdef: \name, then #1#2… (undelimited only), then {body}.
    if (s[skipSpaces(s, t.end)] === '{') return null; // \def takes a bare \name, never {\name}
    const name = readDefinedName(s, t.end);
    if (!name) return null;
    const open = s.indexOf('{', name.end);
    if (open < 0) return null;
    const params = s.slice(name.end, open).replace(/\s+/g, '');
    if (!/^(#[1-9])*$/.test(params)) return null;
    const nargs = params.length / 2;
    for (let k = 0; k < nargs; k++) if (params[2 * k + 1] !== String(k + 1)) return null;
    const body = readGroup(s, open);
    return body ? { name: name.name, def: { body: body.content, nargs }, end: body.end } : null;
}

/** Definitions made by `\newcommand`, `\renewcommand`, `\providecommand`, `\def` (and kin), `\DeclareMathOperator` in `src`; later ones win. */
export function parseDefinitions(src: string): MacroTable {
    const table: MacroTable = {};
    for (let i = 0; i < src.length;) {
        const t = tokenAt(src, i);
        if (t.kind === 'cs' && DEFINERS.has(t.name)) {
            const d = readDefinition(src, t);
            if (d) {
                table[d.name] = d.def;
                i = d.end;
                continue;
            }
        }
        i = t.end;
    }
    return table;
}

const VALID_NAME = /^(?:[A-Za-z]+|[^A-Za-z\s])$/;

/** A MathJax `tex.macros` config table: values are `body` or `[body, nargs, default?]`. Junk is skipped. */
export function fromMathJaxConfig(raw: unknown): MacroTable {
    const table: MacroTable = {};
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return table;
    for (const [name, value] of Object.entries(raw)) {
        if (!VALID_NAME.test(name)) continue;
        if (typeof value === 'string') {
            table[name] = { body: value, nargs: 0 };
            continue;
        }
        if (!Array.isArray(value) || typeof value[0] !== 'string') continue;
        const nargs = value.length > 1 ? value[1] : 0;
        if (!Number.isInteger(nargs) || nargs < 0 || nargs > 9) continue;
        const def: Def = { body: value[0], nargs };
        if (typeof value[2] === 'string' && nargs > 0) def.defaultArg = value[2];
        table[name] = def;
    }
    return table;
}

/** True when `out` ends in a control word (`\name`), so a following letter would merge into it. */
function endsWithControlWord(out: string): boolean {
    let i = out.length - 1;
    if (!isLetter(out[i])) return false;
    while (i >= 0 && isLetter(out[i])) i--;
    if (out[i] !== '\\') return false;
    let slashes = 0;
    for (let k = i; k >= 0 && out[k] === '\\'; k--) slashes++;
    return slashes % 2 === 1;
}

/** Concatenates keeping token boundaries: `\mathbf` + `x` → `\mathbf x`. */
function glue(out: string, piece: string): string {
    return isLetter(piece[0]) && endsWithControlWord(out) ? `${out} ${piece}` : out + piece;
}

/**
 * Appends tokens to a string, keeping TeX token boundaries where an inserted
 * piece (an argument or an expansion) meets its neighbours: `\mathbf` + `x`
 * → `\mathbf x`. Adjacent source tokens are already separated as written,
 * so only insertion boundaries are checked (no quadratic rescans).
 */
class TokenWriter {
    out = '';
    private checkNext = false;

    /** A token copied as written. */
    token(piece: string): void {
        this.out = this.checkNext ? glue(this.out, piece) : this.out + piece;
        this.checkNext = false;
    }

    /** An inserted piece: checked against both neighbours. */
    insert(piece: string): void {
        this.out = glue(this.out, piece);
        this.checkNext = true;
    }
}

/** `body` with `#n` replaced by `args[n-1]` and `##` by `#`. */
function substitute(body: string, args: string[]): string {
    const w = new TokenWriter();
    for (let i = 0; i < body.length;) {
        if (body[i] === '#') {
            const next = body[i + 1];
            if (next !== undefined && next >= '1' && next <= '9') {
                w.insert(args[Number(next) - 1] ?? '');
                i += 2;
                continue;
            }
            if (next === '#') {
                w.token('#');
                i += 2;
                continue;
            }
        }
        const t = tokenAt(body, i);
        w.token(body.slice(t.start, t.end));
        i = t.end;
    }
    return w.out;
}

/** Shared across one expandMacros call's recursion: the work budget and whether it ran out. */
type ExpandState = { capped: boolean; expansions: number; size: number };

/**
 * Standard commands whose undelimited arguments a bare token can fill, and
 * how many (an optional `[...]` / `*` is skipped where noted below). A
 * macro token in such a slot is the whole argument in TeX, so its
 * expansion must be braced there: `\frac\N\N` → `\frac{\mathbb N}{\mathbb N}`.
 */
const ARG_COUNTS: Record<string, number> = {
    frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2,
    overset: 2, underset: 2, stackrel: 2, textcolor: 2, colorbox: 2, fcolorbox: 3,
    sqrt: 1, // optional [index] skipped
    operatorname: 1, // optional * skipped
    mathbb: 1, mathbf: 1, mathrm: 1, mathcal: 1, mathfrak: 1, mathscr: 1, mathsf: 1, mathtt: 1,
    mathit: 1, mathnormal: 1, mathbfit: 1, boldsymbol: 1, bm: 1, pmb: 1,
    vec: 1, hat: 1, widehat: 1, bar: 1, overline: 1, underline: 1, underbar: 1, tilde: 1, widetilde: 1,
    utilde: 1, dot: 1, ddot: 1, dddot: 1, ddddot: 1, acute: 1, grave: 1, breve: 1, check: 1,
    widecheck: 1, mathring: 1, overbrace: 1, underbrace: 1, overrightarrow: 1, overleftarrow: 1,
    overleftrightarrow: 1, underrightarrow: 1, underleftarrow: 1, underleftrightarrow: 1,
    text: 1, textrm: 1, textbf: 1, textit: 1, textsf: 1, texttt: 1, textnormal: 1, textup: 1,
    textmd: 1, textsl: 1, textsc: 1, emph: 1, mbox: 1, hbox: 1, fbox: 1,
    boxed: 1, cancel: 1, bcancel: 1, xcancel: 1, phantom: 1, hphantom: 1, vphantom: 1, smash: 1,
    mathop: 1, mathbin: 1, mathrel: 1, mathord: 1, mathopen: 1, mathclose: 1, mathpunct: 1, mathinner: 1,
    mathllap: 1, mathrlap: 1, mathclap: 1, llap: 1, rlap: 1, clap: 1,
};

/** Slot state of one brace level. */
type SlotLevel = { pending: number; optionalOk: boolean; starOk: boolean; inOptional: boolean };

const newLevel = (): SlotLevel => ({ pending: 0, optionalOk: false, starOk: false, inOptional: false });

/**
 * Follows a token stream and says whether each token fills an argument
 * slot: the script of `^`/`_`, or a pending argument of an ARG_COUNTS
 * command. A brace group fills one slot as a whole. State is kept per brace
 * level (a stack), so commands inside a group never disturb the enclosing
 * command's remaining arguments: in `\frac{x^2}\N`, `^` acts inside the
 * group and `\N` is still `\frac`'s second argument.
 */
class ArgSlots {
    private readonly levels: SlotLevel[] = [newLevel()];

    private get top(): SlotLevel {
        return this.levels[this.levels.length - 1];
    }

    /** Feeds token `t` (`isMacro`: it is about to be expanded); true when it fills a slot. */
    see(t: Token, isMacro: boolean): boolean {
        if (t.kind === 'comment' || (t.kind === 'char' && isSpace(t.ch))) return false;
        const level = this.top;
        if (t.kind === 'char') {
            if (t.ch === '{') {
                if (!level.inOptional && level.pending > 0) level.pending--;
                level.optionalOk = level.starOk = false;
                this.levels.push(newLevel());
                return false;
            }
            if (t.ch === '}') {
                if (this.levels.length > 1) this.levels.pop();
                return false;
            }
            if (level.inOptional) {
                if (t.ch === ']') level.inOptional = false;
                return false;
            }
            if (t.ch === '[' && level.optionalOk) {
                level.inOptional = true;
                level.optionalOk = false;
                return false;
            }
            if (t.ch === '*' && level.starOk) {
                level.starOk = false;
                return false;
            }
        } else if (level.inOptional) {
            return false;
        }
        const inSlot = level.pending > 0;
        if (inSlot) level.pending--;
        level.optionalOk = level.starOk = false;
        if (t.kind === 'char' && (t.ch === '^' || t.ch === '_')) {
            level.pending = 1;
        } else if (t.kind === 'cs' && !isMacro && hasOwn(ARG_COUNTS, t.name)) {
            level.pending = ARG_COUNTS[t.name];
            level.optionalOk = t.name === 'sqrt';
            level.starOk = t.name === 'operatorname';
        }
        return inSlot;
    }
}

/** `text` braced unless it already is a single token or a single brace group. */
function asArgument(text: string): string {
    let count = 0;
    for (let i = 0; i < text.length && count < 2;) {
        if (isSpace(text[i])) {
            i++;
            continue;
        }
        const g = text[i] === '{' ? readGroup(text, i) : null;
        i = g ? g.end : tokenAt(text, i).end;
        count++;
    }
    return count === 1 ? text.trim() : `{${text}}`;
}

function expand(s: string, defs: MacroTable, depth: number, maxDepth: number, st: ExpandState): string {
    const w = new TokenWriter();
    const slots = new ArgSlots();
    for (let i = 0; i < s.length;) {
        const t = tokenAt(s, i);
        if (t.kind === 'cs' && DEFINERS.has(t.name)) {
            const d = readDefinition(s, t);
            if (d) {
                w.token(s.slice(i, d.end)); // definitions stay as written
                i = d.end;
                continue;
            }
        }
        const isMacro = t.kind === 'cs' && hasOwn(defs, t.name);
        const inSlot = slots.see(t, isMacro);
        if (t.kind === 'cs' && isMacro) {
            if (depth >= maxDepth || st.expansions >= MAX_EXPANSIONS || st.size > MAX_LENGTH) {
                st.capped = true;
                w.token(s.slice(t.start, t.end));
                i = t.end;
                continue;
            }
            const def = defs[t.name];
            const args: string[] = [];
            let j = t.end;
            let remaining = def.nargs;
            if (def.defaultArg !== undefined && remaining > 0) {
                const opt = readOptional(s, j);
                args.push(opt ? opt.content : def.defaultArg);
                if (opt) j = opt.end;
                remaining--;
            }
            for (; remaining > 0; remaining--) {
                const a = readArg(s, j);
                args.push(a.content);
                j = a.end;
            }
            const body = substitute(def.body, args);
            st.expansions++;
            st.size += body.length;
            const expanded = expand(body, defs, depth + 1, maxDepth, st);
            w.insert(inSlot ? asArgument(expanded) : expanded);
            i = j;
            continue;
        }
        w.token(s.slice(t.start, t.end));
        i = t.end;
    }
    return w.out;
}

/**
 * `latex` with every macro in `defs` expanded, recursively. `capped` when the
 * depth cap (or the total-work budget) stopped expansion; the remaining
 * macros are then left as written.
 */
export function expandMacros(latex: string, defs: MacroTable, maxDepth = 32): { latex: string; capped: boolean } {
    const st: ExpandState = { capped: false, expansions: 0, size: 0 };
    const out = expand(latex, defs, 0, maxDepth, st);
    return { latex: out, capped: st.capped };
}

/**
 * Commands in `latex` that are neither standard nor in `defs`, as `\name`,
 * de-duplicated, in order of appearance. Definitions (`\newcommand…`) are
 * skipped whole; comments are ignored.
 */
export function unknownCommands(latex: string, defs: MacroTable): string[] {
    const found = new Set<string>();
    for (let i = 0; i < latex.length;) {
        const t = tokenAt(latex, i);
        if (t.kind === 'cs') {
            const d = DEFINERS.has(t.name) ? readDefinition(latex, t) : null;
            if (d) {
                i = d.end;
                continue;
            }
            if (!STANDARD_COMMANDS.has(t.name) && !hasOwn(defs, t.name)) found.add(`\\${t.name}`);
        }
        i = t.end;
    }
    return Array.from(found);
}

/**
 * `src` without its TeX comments: each unescaped `%` through the end of its
 * line, plus the next line's leading spaces/tabs (TeX skips those too).
 * `\%` is an escaped percent sign and stays; `\\%` is a line break followed
 * by a comment. Returns `src` itself when it has no comment.
 */
export function stripComments(src: string): string {
    if (!src.includes('%')) return src;
    let out = '';
    for (let i = 0; i < src.length;) {
        const t = tokenAt(src, i);
        if (t.kind === 'comment') {
            i = t.end;
            if (src[t.end - 1] === '\n') while (src[i] === ' ' || src[i] === '\t') i++;
            continue;
        }
        out += src.slice(t.start, t.end);
        i = t.end;
    }
    return out;
}

/** True when `src` consists solely of macro definitions, whitespace and comments (at least one definition). */
export function isDefinitionOnly(src: string): boolean {
    let defined = false;
    for (let i = 0; i < src.length;) {
        const t = tokenAt(src, i);
        if (t.kind === 'comment' || (t.kind === 'char' && isSpace(t.ch))) {
            i = t.end;
            continue;
        }
        const d = t.kind === 'cs' && DEFINERS.has(t.name) ? readDefinition(src, t) : null;
        if (!d) return false;
        defined = true;
        i = d.end;
    }
    return defined;
}

/** True when `name`'s definition expands fully, within the caps, to standard commands only. */
function expandsPortably(name: string, table: MacroTable): boolean {
    const { latex, capped } = expandMacros(table[name].body, table);
    return !capped && unknownCommands(latex, table).length === 0;
}

/**
 * `defs` minus every macro that shadows a standard command non-portably
 * (ruling R24): a site redefinition of a standard command is kept only when
 * its full expansion uses standard commands alone (ProofWiki `\Re` →
 * `\mathfrak {Re}` is kept; `\Sigma` → `\unicode{x3a3}` is dropped, so
 * `\Sigma` stays as written). Decided per command from the table alone —
 * never from the equation being copied — and repeated until stable, since
 * dropping one shadow can make another portable.
 */
export function portableMacros(defs: MacroTable): MacroTable {
    const table: MacroTable = { ...defs };
    for (let changed = true; changed;) {
        changed = false;
        for (const name of Object.keys(table)) {
            if (STANDARD_COMMANDS.has(name) && !expandsPortably(name, table)) {
                delete table[name];
                changed = true;
            }
        }
    }
    return table;
}
