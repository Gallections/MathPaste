import type { FormatOutput } from './renderers/types';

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

    // 4. Operators and symbols
    s = s.replace(/\\infty/g, 'oo');
    s = s.replace(/\\partial/g, 'del');
    s = s.replace(/\\nabla/g, 'grad');
    s = s.replace(/\\pm/g, '+-');
    s = s.replace(/\\mp/g, '-+');
    s = s.replace(/\\times/g, 'xx');
    s = s.replace(/\\div/g, '-:');
    s = s.replace(/\\cdot/g, '*');
    s = s.replace(/\\cdots/g, '...');
    s = s.replace(/\\ldots/g, '...');
    s = s.replace(/\\leq|\\le(?![a-z])/g, '<=');
    s = s.replace(/\\geq|\\ge(?![a-z])/g, '>=');
    s = s.replace(/\\neq|\\ne(?![a-z])/g, '!=');
    s = s.replace(/\\approx/g, '~~');
    s = s.replace(/\\sim(?![a-z])/g, '~');
    s = s.replace(/\\equiv/g, '-=');
    s = s.replace(/\\propto/g, 'prop');
    s = s.replace(/\\in(?![a-z])/g, 'in');
    s = s.replace(/\\notin/g, '!in');
    s = s.replace(/\\subset/g, 'sub');
    s = s.replace(/\\supset/g, 'sup');
    s = s.replace(/\\subseteq/g, 'sube');
    s = s.replace(/\\supseteq/g, 'supe');
    s = s.replace(/\\cup/g, 'uu');
    s = s.replace(/\\cap/g, 'nn');
    s = s.replace(/\\setminus/g, '\\');
    s = s.replace(/\\emptyset/g, 'O/');
    s = s.replace(/\\wedge|\\land/g, '^^');
    s = s.replace(/\\vee|\\lor/g, 'vv');
    s = s.replace(/\\neg|\\lnot/g, 'not ');
    s = s.replace(/\\forall/g, 'AA');
    s = s.replace(/\\exists/g, 'EE');
    s = s.replace(/\\to|\\rightarrow/g, '->');
    s = s.replace(/\\leftarrow/g, '<-');
    s = s.replace(/\\Rightarrow|\\implies/g, '=>');
    s = s.replace(/\\Leftarrow/g, '<=');
    s = s.replace(/\\Leftrightarrow|\\iff/g, '<=>');
    s = s.replace(/\\sum/g, 'sum');
    s = s.replace(/\\prod/g, 'prod');
    s = s.replace(/\\int/g, 'int');
    s = s.replace(/\\oint/g, 'oint');
    s = s.replace(/\\lim/g, 'lim');
    s = s.replace(/\\max/g, 'max');
    s = s.replace(/\\min/g, 'min');
    s = s.replace(/\\sup/g, 'sup');
    s = s.replace(/\\inf/g, 'inf');
    s = s.replace(/\\det/g, 'det');
    s = s.replace(/\\log/g, 'log');
    s = s.replace(/\\ln/g, 'ln');
    s = s.replace(/\\sin/g, 'sin');
    s = s.replace(/\\cos/g, 'cos');
    s = s.replace(/\\tan/g, 'tan');
    s = s.replace(/\\cot/g, 'cot');
    s = s.replace(/\\sec/g, 'sec');
    s = s.replace(/\\csc/g, 'csc');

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
