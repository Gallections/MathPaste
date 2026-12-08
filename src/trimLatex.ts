/**
 * Trims surrounding whitespace from LaTeX without breaking a trailing escaped
 * space: `\leadsto \ ` trims to `\leadsto \ `, not the uncompilable
 * `\leadsto \`. A run of an odd number of backslashes at the end is always a
 * control-space that lost its space, so one space is restored. (Found live on
 * ProofWiki, 2026-12-07.)
 */
export function trimLatex(latex: string): string {
    const trimmed = latex.trim();
    const run = /\\+$/.exec(trimmed)?.[0].length ?? 0;
    return run % 2 === 1 ? `${trimmed} ` : trimmed;
}
