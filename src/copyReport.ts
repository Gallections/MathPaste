import type { CopyReport, ReportEntry } from './renderers/types';

export const COPY_REPORT_EVENT = 'mathpaste:copy-report';

/** Word format id — Word pastes MathML, which changes how fidelity is judged. */
export const WORD_FORMAT_ID = 'math_paste_Word';

/**
 * Turns an output converter's degradation entry into a user-facing note:
 * `\begin{name}` → "uses unsupported environment `name`", `\cmd` →
 * "uses unsupported `\cmd`"; anything else is already a sentence.
 */
function degradationNote(d: string): string {
    const env = /^\\begin\{([^}]*)\}$/.exec(d);
    if (env) return `uses unsupported environment \`${env[1]}\``;
    if (d.startsWith('\\')) return `uses unsupported \`${d}\``;
    return d;
}

/**
 * Summarises one copy. Fidelity is per equation, per output format: an
 * equation is approx when its source is approx or the output converter
 * degraded it. Word pastes the page's own MathML (`hit.mathml`) verbatim, so
 * such a hit is exact for Word whatever its LaTeX fidelity (ruling R4).
 * Notes are de-duplicated, in first-seen order.
 */
export function buildCopyReport(formatId: string, results: ReportEntry[]): CopyReport {
    const report: CopyReport = { formatId, total: results.length, exact: 0, approx: 0, unconverted: 0, notes: [] };
    const notes = new Set<string>();

    for (const { hit, degraded } of results) {
        if (!hit) {
            report.unconverted++;
            continue;
        }
        if (formatId === WORD_FORMAT_ID && hit.mathml) {
            report.exact++;
            continue;
        }
        if (hit.fidelity === 'approx' || degraded.length > 0) report.approx++;
        else report.exact++;
        for (const n of hit.notes) notes.add(n);
        for (const d of degraded) notes.add(degradationNote(d));
    }

    report.notes = Array.from(notes);
    return report;
}

/** Announces a copy's report to the isolated world (the pill UI listens on `window`). */
export function dispatchCopyReport(r: CopyReport): void {
    window.dispatchEvent(new CustomEvent(COPY_REPORT_EVENT, { detail: r }));
}
