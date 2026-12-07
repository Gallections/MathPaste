import type { FormatOutput } from './renderers/types';
import { PRESENTATIONAL_NOOPS } from './presentationalCommands';

// Stand-ins for escaped (set) braces, so the bare-brace pass (step 9) can't
// turn them into parentheses; restored as AsciiMath `{` `}` at the end.
const LBRACE = '';
const RBRACE = '';

/**
 * Whole-name LaTeX command → AsciiMath, applied in a single boundary-anchored
 * pass. Every output is checked against ASCIIMathML.js's symbol table: e.g.
 * AsciiMath `<=` is ≤ and `<-` is not a symbol, so left arrows use their
 * names; AsciiMath `sup` is ⊃ and `inf` reads as `in` + `f`, so those
 * operators are text.
 */
const SYMBOLS: Record<string, string> = {
    infty: 'oo', partial: 'del', nabla: 'grad', pm: '+-', mp: '-+', times: 'xx', div: '-:',
    cdot: '*', cdots: 'cdots', ldots: '...',
    leq: '<=', le: '<=', geq: '>=', ge: '>=', neq: '!=', ne: '!=',
    approx: '~~', sim: '~', equiv: '-=', propto: 'prop',
    in: 'in', notin: '!in', subset: 'sub', supset: 'sup', subseteq: 'sube', supseteq: 'supe',
    cup: 'uu', cap: 'nn', setminus: 'setminus', emptyset: 'O/',
    wedge: '^^', land: '^^', vee: 'vv', lor: 'vv', neg: 'not ', lnot: 'not ',
    forall: 'AA', exists: 'EE', top: 'TT',
    to: '->', rightarrow: '->', leftarrow: 'larr', gets: 'larr', leftrightarrow: 'harr',
    Rightarrow: '=>', implies: '=>', Leftarrow: 'lArr', Leftrightarrow: '<=>', iff: '<=>',
    sum: 'sum', prod: 'prod', int: 'int', oint: 'oint',
    lim: 'lim', liminf: '"liminf"', limsup: '"limsup"', max: 'max', min: 'min', sup: '"sup"', inf: '"inf"',
    det: 'det', log: 'log', ln: 'ln',
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
    sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', coth: 'coth', sech: 'sech', csch: 'csch',
    lbrace: LBRACE, rbrace: RBRACE,
};

/** Escaped punctuation whose AsciiMath counterpart means the same thing. */
const ESCAPED: Record<string, string> = {
    '|': '||', '#': '#', '%': '%', '&': '&', '$': '$',
    '_': '"_"', // AsciiMath `_` subscripts; a literal underscore is text
    ' ': ' ',   // control space
};

/**
 * `\text{…}` content as AsciiMath text: `"…"`, or `text(…)` when the content
 * has quotes. Null when it has quotes and unbalanced parentheses too — no
 * AsciiMath form keeps that intact.
 */
function asciiText(content: string): string | null {
    if (!content.includes('"')) return `"${content}"`;
    let depth = 0;
    for (const ch of content) {
        if (ch === '(') depth++;
        else if (ch === ')' && --depth < 0) return null;
    }
    return depth === 0 ? `text(${content})` : null;
}

/**
 * Best-effort LaTeX → AsciiMath converter.
 * Handles the most common academic math constructs via ordered regex passes.
 * Deeply nested braces degrade gracefully (converted to parentheses).
 *
 * `degraded` lists, de-duplicated in first-seen order, each environment
 * collapsed to `...` (as `\begin{name}`), each unrecognised command the
 * final strip pass removed (as `\cmd`), each escaped symbol with no
 * AsciiMath form (as `\@`, `\\`), and `\text` when its content can't be
 * quoted intact.
 */
export function latexToAsciiMath(latex: string): FormatOutput {
    const degraded = new Set<string>();
    let s = latex.trim();

    // 0. Escaped braces are set braces: protect them (a `\\` line break is not an escape).
    s = s.replace(/\\([\\{}])/g, (m, ch: string) => ch === '{' ? LBRACE : ch === '}' ? RBRACE : m);

    // 1. Strip display-math environments (not representable in AsciiMath)
    s = s.replace(/\\begin\{([^}]+)\}[\s\S]*?\\end\{[^}]+\}/g, (_match, env: string) => {
        degraded.add(`\\begin{${env}}`);
        return '...';
    });

    // 2. Multi-argument commands (handle up to 3 iterative passes for nesting)
    for (let i = 0; i < 3; i++) {
        s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
        s = s.replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, 'root($1)($2)');
        s = s.replace(/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)');
        s = s.replace(/\\mathbf\{([^{}]*)\}/g, 'bb($1)');
        s = s.replace(/\\mathbb\{([^{}]*)\}/g, 'bbb($1)');
        s = s.replace(/\\mathcal\{([^{}]*)\}/g, 'cc($1)');
        s = s.replace(/\\mathrm\{([^{}]*)\}/g, '$1');
        s = s.replace(/\\text\{([^{}]*)\}/g, (_m, content: string) => {
            const text = asciiText(content);
            if (text !== null) return text;
            degraded.add('\\text');
            return `"${content.replace(/"/g, "''")}"`;
        });
        s = s.replace(/\\hat\{([^{}]*)\}/g, 'hat($1)');
        s = s.replace(/\\bar\{([^{}]*)\}/g, 'bar($1)');
        s = s.replace(/\\vec\{([^{}]*)\}/g, 'vec($1)');
        s = s.replace(/\\tilde\{([^{}]*)\}/g, 'tilde($1)');
        s = s.replace(/\\dot\{([^{}]*)\}/g, 'dot($1)');
        s = s.replace(/\\ddot\{([^{}]*)\}/g, 'ddot($1)');
        s = s.replace(/\\overline\{([^{}]*)\}/g, 'overline($1)');
        // The label (`_{…}` / `^{…}`) stays, and converts as the brace's script.
        s = s.replace(/\\underbrace\{([^{}]*)\}/g, 'ubrace($1)');
        s = s.replace(/\\overbrace\{([^{}]*)\}/g, 'obrace($1)');
    }

    // 3. Greek letters (must come before generic \cmd strip)
    const greek: Record<string, string> = {
        alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta',
        epsilon: 'epsilon', varepsilon: 'epsilon', zeta: 'zeta', eta: 'eta',
        theta: 'theta', vartheta: 'theta', iota: 'iota', kappa: 'kappa',
        lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'xi', pi: 'pi',
        varpi: 'pi', rho: 'rho', varrho: 'rho', sigma: 'sigma',
        varsigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'phi',
        varphi: 'phi', chi: 'chi', psi: 'psi', omega: 'omega',
        Gamma: 'Gamma', Delta: 'Delta', Theta: 'Theta', Lambda: 'Lambda',
        Xi: 'Xi', Pi: 'Pi', Sigma: 'Sigma', Upsilon: 'Upsilon',
        Phi: 'Phi', Psi: 'Psi', Omega: 'Omega',
    };
    for (const [cmd, ascii] of Object.entries(greek)) {
        s = s.replace(new RegExp(`\\\\${cmd}(?![a-zA-Z])`, 'g'), ascii);
    }

    // 4. Operators, symbols and presentational no-ops — one pass over whole
    // command names, so a short name never eats the prefix of a longer one
    // (`\cdot` vs `\cdots`, `\subset` vs `\subseteq`, `\to` vs `\top`, …).
    s = s.replace(/\\([a-zA-Z]+)(?![a-zA-Z])/g, (cmd, name: string) => {
        if (PRESENTATIONAL_NOOPS.has(name)) return '';
        return Object.prototype.hasOwnProperty.call(SYMBOLS, name) ? SYMBOLS[name] : cmd;
    });

    // 5. Braced super/subscripts: x^{abc} → x^(abc)
    s = s.replace(/\^\{([^{}]*)\}/g, '^($1)');
    s = s.replace(/_\{([^{}]*)\}/g, '_($1)');

    // 6. Delimiters (`\left\{` / `\right\}` are already protected set braces)
    s = s.replace(/\\left\\\|/g, '||');
    s = s.replace(/\\right\\\|/g, '||');
    s = s.replace(/\\left\|/g, '|');
    s = s.replace(/\\right\|/g, '|');
    s = s.replace(/\\left\(/g, '(');
    s = s.replace(/\\right\)/g, ')');
    s = s.replace(/\\left\[/g, '[');
    s = s.replace(/\\right\]/g, ']');
    s = s.replace(/\\left\./g, '');
    s = s.replace(/\\right\./g, '');
    // Any other \left / \right just sizes the delimiter that follows; the
    // delimiter itself is converted (or reported) on its own.
    s = s.replace(/\\(?:left|right)(?![a-zA-Z])/g, '');
    s = s.replace(/\\langle/g, '<<');
    s = s.replace(/\\rangle/g, '>>');
    s = s.replace(/\\lfloor/g, 'lfloor');
    s = s.replace(/\\rfloor/g, 'rfloor');
    s = s.replace(/\\lceil/g, 'lceil');
    s = s.replace(/\\rceil/g, 'rceil');
    // (`\\` is matched whole so its second backslash never escapes what follows.)
    s = s.replace(/\\(\\|[|#%&$_ ])/g, (m, ch: string) => ESCAPED[ch] ?? m);

    // 7. Spacing commands — collapse to single space or remove
    s = s.replace(/\\(?:quad|qquad|,|;|:|!)/g, ' ');
    s = s.replace(/\\hspace\{[^}]*\}/g, ' ');

    // 8. Strip remaining unrecognised \commands
    s = s.replace(/\\[a-zA-Z]+\*?/g, cmd => {
        degraded.add(cmd);
        return '';
    });

    // 8b. …and any other escaped symbol (`\\` line break, `\@`, …): no AsciiMath form
    s = s.replace(/\\[^a-zA-Z]?/g, cmd => {
        degraded.add(cmd);
        return ' ';
    });

    // 9. Bare braces → parentheses; escaped braces back as set braces
    s = s.replace(/\{/g, '(').replace(/\}/g, ')');
    s = s.split(LBRACE).join('{').split(RBRACE).join('}');

    // 10. Collapse multiple spaces
    s = s.replace(/ {2,}/g, ' ').trim();

    return { text: s, degraded: Array.from(degraded) };
}
