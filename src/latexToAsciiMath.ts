import type { FormatOutput } from './renderers/types';
import { PRESENTATIONAL_NOOPS } from './presentationalCommands';

/** Whole-name LaTeX command → AsciiMath, applied in a single boundary-anchored pass. */
const SYMBOLS: Record<string, string> = {
    infty: 'oo', partial: 'del', nabla: 'grad', pm: '+-', mp: '-+', times: 'xx', div: '-:',
    cdot: '*', cdots: 'cdots', ldots: '...',
    leq: '<=', le: '<=', geq: '>=', ge: '>=', neq: '!=', ne: '!=',
    approx: '~~', sim: '~', equiv: '-=', propto: 'prop',
    in: 'in', notin: '!in', subset: 'sub', supset: 'sup', subseteq: 'sube', supseteq: 'supe',
    cup: 'uu', cap: 'nn', setminus: '\\', emptyset: 'O/',
    wedge: '^^', land: '^^', vee: 'vv', lor: 'vv', neg: 'not ', lnot: 'not ',
    forall: 'AA', exists: 'EE', top: 'TT',
    to: '->', rightarrow: '->', leftarrow: '<-', Rightarrow: '=>', implies: '=>',
    Leftarrow: '<=', Leftrightarrow: '<=>', iff: '<=>',
    sum: 'sum', prod: 'prod', int: 'int', oint: 'oint',
    lim: 'lim', liminf: 'liminf', limsup: 'limsup', max: 'max', min: 'min', sup: 'sup', inf: 'inf',
    det: 'det', log: 'log', ln: 'ln',
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
    sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', coth: 'coth', sech: 'sech', csch: 'csch',
};

/**
 * Best-effort LaTeX → AsciiMath converter.
 * Handles the most common academic math constructs via ordered regex passes.
 * Deeply nested braces degrade gracefully (converted to parentheses).
 *
 * `degraded` lists, de-duplicated in first-seen order, each environment
 * collapsed to `...` (as `\begin{name}`) and each unrecognised command the
 * final strip pass removed (as `\cmd`).
 */
export function latexToAsciiMath(latex: string): FormatOutput {
    const degraded = new Set<string>();
    let s = latex.trim();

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
        s = s.replace(/\\text\{([^{}]*)\}/g, '"$1"');
        s = s.replace(/\\hat\{([^{}]*)\}/g, 'hat($1)');
        s = s.replace(/\\bar\{([^{}]*)\}/g, 'bar($1)');
        s = s.replace(/\\vec\{([^{}]*)\}/g, 'vec($1)');
        s = s.replace(/\\tilde\{([^{}]*)\}/g, 'tilde($1)');
        s = s.replace(/\\dot\{([^{}]*)\}/g, 'dot($1)');
        s = s.replace(/\\ddot\{([^{}]*)\}/g, 'ddot($1)');
        s = s.replace(/\\overline\{([^{}]*)\}/g, 'overline($1)');
        s = s.replace(/\\underbrace\{([^{}]*)\}(?:_\{[^{}]*\})?/g, '$1');
        s = s.replace(/\\overbrace\{([^{}]*)\}(?:\^\{[^{}]*\})?/g, '$1');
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

    // 6. Delimiters
    s = s.replace(/\\left\\\|/g, '||');
    s = s.replace(/\\right\\\|/g, '||');
    s = s.replace(/\\left\|/g, '|');
    s = s.replace(/\\right\|/g, '|');
    s = s.replace(/\\left\(/g, '(');
    s = s.replace(/\\right\)/g, ')');
    s = s.replace(/\\left\[/g, '[');
    s = s.replace(/\\right\]/g, ']');
    s = s.replace(/\\left\\{/g, '{');
    s = s.replace(/\\right\\}/g, '}');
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
    s = s.replace(/\\{/g, '{');
    s = s.replace(/\\}/g, '}');

    // 7. Spacing commands — collapse to single space or remove
    s = s.replace(/\\(?:quad|qquad|,|;|:|!)/g, ' ');
    s = s.replace(/\\hspace\{[^}]*\}/g, ' ');

    // 8. Strip remaining unrecognised \commands
    s = s.replace(/\\[a-zA-Z]+\*?/g, cmd => {
        degraded.add(cmd);
        return '';
    });

    // 9. Bare braces → parentheses
    s = s.replace(/\{/g, '(').replace(/\}/g, ')');

    // 10. Collapse multiple spaces
    s = s.replace(/ {2,}/g, ' ').trim();

    return { text: s, degraded: Array.from(degraded) };
}
