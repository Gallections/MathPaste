// Isolated-world half of the synchronous MathJax bridge (see mathjaxBridge.ts,
// which runs in the page's MAIN world). Each query dispatches a
// `mathpaste:query` event; the bridge answers synchronously during dispatch by
// writing a DOM attribute, which is read and removed here in the same tick.
// Only strings cross the world boundary: event `detail` objects do not.
// A page can write these attributes itself — it controls its own content —
// so any pre-existing value is cleared before asking and answers are
// parsed defensively.

const QUERY_EVENT = 'mathpaste:query';
const TEX_ATTR = 'data-mathpaste-tex';
const MACROS_ATTR = 'data-mathpaste-macros';

/** Dispatches the query on `target` and returns (and removes) the answer attribute. */
function ask(target: Element, detail: 'tex' | 'macros', attr: string): unknown {
    try {
        target.removeAttribute(attr);
        target.dispatchEvent(new CustomEvent(QUERY_EVENT, { detail, bubbles: false }));
        const answer = target.getAttribute(attr);
        target.removeAttribute(attr);
        return answer === null ? null : JSON.parse(answer);
    } catch {
        try { target.removeAttribute(attr); } catch { /* nothing more to do */ }
        return null;
    }
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The TeX source MathJax typeset into `container` (an mjx-container), or null. */
export function queryTex(container: Element): { tex: string; display: boolean } | null {
    const answer = ask(container, 'tex', TEX_ATTR);
    if (!isRecord(answer) || typeof answer.tex !== 'string') return null;
    return { tex: answer.tex, display: answer.display === true };
}

/** The page's `MathJax.config.tex.macros` table, or null. */
export function queryMacros(): Record<string, unknown> | null {
    const answer = ask(document.documentElement, 'macros', MACROS_ATTR);
    return isRecord(answer) ? answer : null;
}
