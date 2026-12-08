// ─── LaTeX → MathML ──────────────────────────────────────────────────────────
// Best-effort LaTeX → MathML converter, used as a fallback for the Word
// format when no pre-rendered MathML tree is available to reuse (see
// copy.ts's setUpWordPaste — the primary path reuses KaTeX's own MathML
// output directly, since that's more reliable than re-deriving it here).
// MathML embedded in pasted HTML is recognized by Word's clipboard paste
// handler and converted into a real, editable equation object automatically.
//
// Handles the constructs typical of chatbot-rendered math: fractions,
// sub/superscripts (including combined), roots, greek letters, common
// operators and relations, big operators with limits, accents, and \text.
// Anything unrecognized degrades gracefully (inlines a command's argument,
// or drops it) rather than failing outright — same philosophy as the
// LaTeX → AsciiMath converter (latexToAsciiMath.ts). What was degraded is
// reported via latexToMathMLReport.

import { PRESENTATIONAL_NOOPS } from './presentationalCommands';

type TokenType = "cmd" | "lbrace" | "rbrace" | "lbracket" | "rbracket" | "sup" | "sub" | "char";
interface Token { type: TokenType; value: string; }

function tokenize(src: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (c === "\\") {
            const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i));
            if (m) {
                tokens.push({ type: "cmd", value: m[1] });
                i += m[0].length;
                continue;
            }
        }
        if (c === "{") { tokens.push({ type: "lbrace", value: c }); i++; continue; }
        if (c === "}") { tokens.push({ type: "rbrace", value: c }); i++; continue; }
        if (c === "[") { tokens.push({ type: "lbracket", value: c }); i++; continue; }
        if (c === "]") { tokens.push({ type: "rbracket", value: c }); i++; continue; }
        if (c === "^") { tokens.push({ type: "sup", value: c }); i++; continue; }
        if (c === "_") { tokens.push({ type: "sub", value: c }); i++; continue; }
        tokens.push({ type: "char", value: c });
        i++;
    }
    return tokens;
}

const GREEK: Record<string, string> = {
    // \epsilon/\phi are the straight forms ϵ U+03F5 / ϕ U+03D5, the var- forms the
    // curly ε U+03B5 / φ U+03C6 (KaTeX, MathJax and unicode-math all agree).
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
    lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ",
    varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ",
    varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
    Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

const SYMBOLS: Record<string, string> = {
    infty: "∞", partial: "∂", nabla: "∇", pm: "±", mp: "∓", times: "×",
    div: "÷", cdot: "⋅", cdots: "⋯", ldots: "…", leq: "≤", le: "≤",
    geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", sim: "∼",
    equiv: "≡", propto: "∝", in: "∈", notin: "∉", subset: "⊂", supset: "⊃",
    subseteq: "⊆", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖",
    emptyset: "∅", wedge: "∧", land: "∧", vee: "∨", lor: "∨", neg: "¬",
    lnot: "¬", forall: "∀", exists: "∃", to: "→", rightarrow: "→",
    leftarrow: "←", Rightarrow: "⇒", implies: "⟹", Leftarrow: "⇐",
    Leftrightarrow: "⇔", iff: "⟺", langle: "⟨", rangle: "⟩", "|": "∥", Vert: "∥", vert: "|",
    lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉",
};

const NARY_OPS: Record<string, string> = {
    sum: "∑", prod: "∏", coprod: "∐", int: "∫", oint: "∮", bigcup: "⋃", bigcap: "⋂",
};

const FUNCTION_NAMES = new Set([
    "sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "exp",
    "lim", "det", "max", "min", "sup", "inf", "arg", "gcd", "deg",
]);

const ACCENT_CHAR: Record<string, string> = {
    hat: "^", bar: "‾", overline: "‾", vec: "→", tilde: "~", dot: "˙", ddot: "¨",
};

const SPACING_COMMANDS = new Set(["quad", "qquad", ",", ";", ":", "!"]);

function escapeXml(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface Atom { xml: string; naryChar?: string; }

class Parser {
    private tokens: Token[];
    private pos = 0;
    /** Constructs dropped or degraded, de-duplicated in first-seen order. */
    readonly degraded = new Set<string>();
    /** Open `\begin…\end` nesting; row breaks inside are covered by the environment's own note. */
    private envDepth = 0;

    /**
     * Whether dropping unrecognised command `name` loses meaning worth
     * reporting: not presentational no-ops, not `\ ` spacing, and not `\\`
     * inside an environment (already reported as `\begin{…}`).
     */
    private isReportable(name: string): boolean {
        if (PRESENTATIONAL_NOOPS.has(name) || /^\s$/.test(name)) return false;
        return !(name === "\\" && this.envDepth > 0);
    }

    constructor(tokens: Token[]) {
        this.tokens = tokens;
    }

    /** Open `\left` groups; a `\right` ends the innermost one's sequence. */
    private leftDepth = 0;

    /** The delimiter after `\left`/`\right`/`\middle` as an `<mo>` (empty for `.`). */
    private delimiter(): string {
        this.skipSpace();
        const d = this.next();
        if (!d) return "";
        if (d.type === "cmd" && !(d.value in SYMBOLS) && /^[a-zA-Z]/.test(d.value)) {
            this.degraded.add(`\\${d.value}`); // named delimiter we can't map
        }
        const raw = d.type === "cmd" ? (SYMBOLS[d.value] ?? d.value) : d.value;
        if (raw === ".") return ""; // invisible delimiter
        return `<mo>${escapeXml(raw)}</mo>`;
    }

    private peek(): Token | undefined { return this.tokens[this.pos]; }
    private next(): Token | undefined { return this.tokens[this.pos++]; }

    /**
     * A full sequence of atoms (with their scripts applied), until a closing
     * brace or end of input. Square brackets are ordinary delimiters here —
     * only `\sqrt[…]` reads them as an optional argument (it scans to the `]`
     * itself) — so a `]` must not end the sequence.
     */
    parseSequence(): string {
        const parts: string[] = [];
        while (this.pos < this.tokens.length) {
            const tok = this.peek()!;
            if (tok.type === "rbrace") break;
            if (tok.type === "cmd" && tok.value === "right" && this.leftDepth > 0) break;

            if (tok.type === "char" && /[0-9]/.test(tok.value)) {
                let digits = "";
                while (this.peek() && this.peek()!.type === "char" && /[0-9.]/.test(this.peek()!.value)) {
                    digits += this.next()!.value;
                }
                parts.push(this.applyScripts({ xml: `<mn>${digits}</mn>` }));
                continue;
            }
            if (tok.type === "char" && /\s/.test(tok.value)) {
                this.next(); // LaTeX ignores whitespace in math mode
                continue;
            }
            if (tok.type === "sup" || tok.type === "sub") {
                this.next(); // stray script with no preceding atom — drop to avoid looping
                continue;
            }

            parts.push(this.applyScripts(this.parseAtom()));
        }
        return parts.join("");
    }

    /** Skips math-mode whitespace (insignificant in LaTeX). */
    private skipSpace(): void {
        while (this.peek()?.type === "char" && /\s/.test(this.peek()!.value)) this.next();
    }

    /**
     * `{...}` group (full sequence) or a single atom — used for command
     * arguments. Whitespace before an argument is skipped, as TeX does:
     * `\hat a`, `\frac {a} {b}`, `\sqrt n` (2026-12-07 corpus audit).
     */
    private parseArg(): string {
        this.skipSpace();
        if (this.peek()?.type === "lbrace") {
            this.next();
            const inner = this.parseSequence();
            if (this.peek()?.type === "rbrace") this.next();
            return inner;
        }
        return this.parseAtom().xml;
    }

    /** Consumes one balanced `{...}` group and returns its RAW text (no per-char <mi> wrapping) — for \text. */
    private readRawBraceText(): string {
        if (this.peek()?.type !== "lbrace") return "";
        this.next();
        let raw = "";
        let depth = 1;
        while (this.pos < this.tokens.length && depth > 0) {
            const t = this.next()!;
            if (t.type === "lbrace") { depth++; continue; }
            if (t.type === "rbrace") { depth--; if (depth === 0) break; continue; }
            if (t.type === "cmd") {
                // Escaped specials and spaces are their character; any other text-mode
                // command (\OE, \'{a}, …) can't be rendered here and is reported.
                if (/^[%$&#_{} ,;:!]$/.test(t.value)) raw += /^[,;:!]$/.test(t.value) ? " " : t.value;
                else if (this.isReportable(t.value)) this.degraded.add(`\\${t.value}`);
                // TeX swallows the space after a control word (`\OE 50` → Œ50).
                if (/^[a-zA-Z]/.test(t.value) && this.peek()?.type === "char" && this.peek()!.value === " ") this.next();
                continue;
            }
            raw += t.value;
        }
        return raw;
    }

    private applyScripts(atom: Atom): string {
        let sup: string | null = null;
        let sub: string | null = null;
        // `\limits` / `\nolimits` only choose where the scripts go; skip them
        // so the scripts still attach to the operator before them.
        // Whitespace may sit between an atom and its scripts (`x ^2`); look past it.
        const scriptAhead = () => {
            let i = this.pos;
            while (this.tokens[i]?.type === "char" && /\s/.test(this.tokens[i].value)) i++;
            const t = this.tokens[i];
            return t && (t.type === "sup" || t.type === "sub" || (t.type === "char" && t.value === "'")
                || (t.type === "cmd" && (t.value === "limits" || t.value === "nolimits")));
        };
        let primes = "";
        while (scriptAhead()) {
            this.skipSpace();
            const t = this.next()!;
            if (t.type === "cmd") continue;
            // f' is f with a prime superscript (′), combined with any ^{…} that follows.
            if (t.type === "char") primes += "′";
            else if (t.type === "sup") sup = this.parseArg();
            else sub = this.parseArg();
        }
        if (primes) sup = `<mo>${primes}</mo>${sup ?? ""}`;
        if (sup === null && sub === null) return atom.xml;

        if (atom.naryChar) {
            if (sup !== null && sub !== null) {
                return `<munderover><mo>${atom.naryChar}</mo><mrow>${sub}</mrow><mrow>${sup}</mrow></munderover>`;
            }
            if (sup !== null) return `<mover><mo>${atom.naryChar}</mo><mrow>${sup}</mrow></mover>`;
            return `<munder><mo>${atom.naryChar}</mo><mrow>${sub}</mrow></munder>`;
        }

        if (sup !== null && sub !== null) {
            return `<msubsup><mrow>${atom.xml}</mrow><mrow>${sub}</mrow><mrow>${sup}</mrow></msubsup>`;
        }
        if (sup !== null) return `<msup><mrow>${atom.xml}</mrow><mrow>${sup}</mrow></msup>`;
        return `<msub><mrow>${atom.xml}</mrow><mrow>${sub}</mrow></msub>`;
    }

    private parseAtom(): Atom {
        const tok = this.peek();
        if (!tok) return { xml: "" };

        if (tok.type === "lbrace") {
            this.next();
            const inner = this.parseSequence();
            if (this.peek()?.type === "rbrace") this.next();
            return { xml: inner };
        }

        if (tok.type === "char") {
            this.next();
            const v = tok.value;
            if (/[a-zA-Z]/.test(v)) return { xml: `<mi>${escapeXml(v)}</mi>` };
            if (/[0-9]/.test(v)) return { xml: `<mn>${v}</mn>` };
            if (v === "~") return { xml: `<mtext> </mtext>` }; // TeX's tie: a non-breaking space
            if (v === "'") return { xml: `<mo>′</mo>` };
            if (v === "*") return { xml: `<mo>∗</mo>` }; // TeX's * is the asterisk operator
            return { xml: `<mo>${escapeXml(v)}</mo>` };
        }

        if (tok.type === "lbracket" || tok.type === "rbracket") {
            this.next();
            return { xml: `<mo>${tok.value}</mo>` };
        }

        // tok.type === "cmd"
        this.next();
        return this.parseCommand(tok.value);
    }

    private parseCommand(name: string): Atom {
        if (name === "frac") {
            const num = this.parseArg();
            const den = this.parseArg();
            return { xml: `<mfrac>${num}${den}</mfrac>` };
        }
        if (name === "sqrt") {
            if (this.peek()?.type === "lbracket") {
                this.next();
                let deg = "";
                while (this.pos < this.tokens.length && this.peek()!.type !== "rbracket") {
                    deg += this.parseAtom().xml;
                }
                if (this.peek()?.type === "rbracket") this.next();
                const content = this.parseArg();
                return { xml: `<mroot>${content}<mrow>${deg}</mrow></mroot>` };
            }
            const content = this.parseArg();
            return { xml: `<msqrt>${content}</msqrt>` };
        }
        if (name in GREEK) return { xml: `<mi>${GREEK[name]}</mi>` };
        if (name in SYMBOLS) return { xml: `<mo>${SYMBOLS[name]}</mo>` };
        if (name in NARY_OPS) return { xml: `<mo>${NARY_OPS[name]}</mo>`, naryChar: NARY_OPS[name] };
        if (FUNCTION_NAMES.has(name)) return { xml: `<mi>${escapeXml(name)}</mi>` };

        if (name === "operatorname" || name === "mathrm") {
            // \operatorname* only moves limits; the star is not content.
            if (name === "operatorname" && this.peek()?.type === "char" && this.peek()!.value === "*") this.next();
            // Commands inside (\operatorname{log\Gamma}) must convert, not leak as letters.
            this.skipSpace();
            const start = this.pos;
            const raw = this.readRawBraceText();
            const hasCommand = this.tokens.slice(start, this.pos).some(t => t.type === "cmd");
            if (hasCommand) {
                this.pos = start;
                return { xml: `<mrow>${this.parseArg()}</mrow>` };
            }
            return { xml: `<mtext>${escapeXml(raw)}</mtext>` };
        }
        if (name === "text") {
            this.skipSpace();
            return { xml: `<mtext>${escapeXml(this.readRawBraceText())}</mtext>` };
        }
        // Font-styling commands: best-effort — keep the content, drop the styling.
        if (name === "mathbf" || name === "mathcal" || name === "mathbb" || name === "boldsymbol") {
            this.degraded.add(`\\${name}`);
            return { xml: this.parseArg() };
        }
        if (name in ACCENT_CHAR) {
            const content = this.parseArg();
            return { xml: `<mover accent="true"><mrow>${content}</mrow><mo>${ACCENT_CHAR[name]}</mo></mover>` };
        }
        if (name === "left") {
            // \left … \right is one group, so a following script applies to all of it
            // (`\left(x\right)^2`), as in TeX.
            const open = this.delimiter();
            this.leftDepth++;
            const body = this.parseSequence();
            this.leftDepth--;
            let close = "";
            if (this.peek()?.type === "cmd" && this.peek()!.value === "right") {
                this.next();
                close = this.delimiter();
            }
            return { xml: `<mrow>${open}${body}${close}</mrow>` };
        }
        if (name === "right" || name === "middle") return { xml: this.delimiter() }; // \middle, or an unmatched \right
        if (name === "begin" || name === "end") {
            // Environments (matrices, aligned, ...) aren't supported. Drop just
            // the environment-name argument so it isn't mangled into stray
            // symbols — content between \begin/\end still flows through as a
            // best-effort flat sequence.
            if (this.peek()?.type === "lbrace") {
                this.next();
                let env = "";
                while (this.pos < this.tokens.length && this.peek()!.type !== "rbrace") env += this.next()!.value;
                if (name === "begin") this.degraded.add(`\\begin{${env}}`);
                if (this.peek()?.type === "rbrace") this.next();
            }
            this.envDepth = Math.max(0, this.envDepth + (name === "begin" ? 1 : -1));
            return { xml: "" };
        }
        if (SPACING_COMMANDS.has(name)) return { xml: "" };
        if (name === "{" || name === "}") return { xml: `<mo>${name}</mo>` };

        // Unrecognized command: inline its argument if it has one, else drop it.
        if (this.isReportable(name)) this.degraded.add(`\\${name}`);
        if (this.peek()?.type === "lbrace") return { xml: this.parseArg() };
        return { xml: "" };
    }
}

/**
 * Converts LaTeX source to a MathML `<math>` element (as an XML string).
 * `isBlock` sets `display="block"`, matching LaTeX's own inline/display
 * distinction (`$…$` vs `$$…$$` etc.).
 */
export function latexToMathML(latex: string, isBlock: boolean): string {
    return latexToMathMLReport(latex, isBlock).xml;
}

/**
 * latexToMathML plus what the conversion lost: font styling dropped
 * (`\mathbb`, …), environments flattened (`\begin{name}`), and unrecognised
 * commands (`\cmd`), de-duplicated in first-seen order.
 */
export function latexToMathMLReport(latex: string, isBlock: boolean): { xml: string; degraded: string[] } {
    const parser = new Parser(tokenize(latex.trim()));
    const body = parser.parseSequence();
    const display = isBlock ? ' display="block"' : "";
    return {
        xml: `<math xmlns="http://www.w3.org/1998/Math/MathML"${display}><mrow>${body}</mrow></math>`,
        degraded: Array.from(parser.degraded),
    };
}
