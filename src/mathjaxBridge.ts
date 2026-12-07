// MAIN-world half of the synchronous MathJax bridge (see bridgeClient.ts for
// the isolated-world half). Runs in the page's own JavaScript world so it can
// read `window.MathJax`, which content scripts cannot see.
//
// Protocol: the isolated script dispatches `CustomEvent('mathpaste:query')`
// with a STRING detail ('tex' on an mjx-container, 'macros' on <html>);
// dispatchEvent runs this listener synchronously, and the answer goes back
// through a transient DOM attribute that the client reads and removes at once.
// Nothing here may throw into the page or change it beyond that attribute.

const QUERY_EVENT = 'mathpaste:query';
const TEX_ATTR = 'data-mathpaste-tex';
const MACROS_ATTR = 'data-mathpaste-macros';
// Window slot holding the listener this script registered, so a re-injection
// (background.ts re-runs content scripts on activation/navigation) replaces it
// instead of stacking a second one.
const SLOT = Symbol.for('mathpaste.mathjaxBridge');

type MathItem = { typesetRoot?: unknown; math?: unknown; display?: unknown; inputJax?: { name?: unknown } };
type MathJaxGlobal = {
    startup?: { document?: { math?: Iterable<MathItem> } };
    config?: { tex?: { macros?: unknown } };
};

function mathJax(): MathJaxGlobal | undefined {
    const mj = (window as unknown as { MathJax?: MathJaxGlobal }).MathJax;
    return mj?.startup?.document ? mj : undefined;
}

function answerTex(mj: MathJaxGlobal, target: Element): void {
    const list = mj.startup?.document?.math;
    if (!list || typeof list[Symbol.iterator] !== 'function') return;
    for (const item of list) {
        if (item?.typesetRoot !== target) continue;
        if (item.inputJax?.name === 'TeX' && typeof item.math === 'string') {
            target.setAttribute(TEX_ATTR, JSON.stringify({ tex: item.math, display: item.display === true }));
        }
        return;
    }
}

function answerMacros(mj: MathJaxGlobal): void {
    document.documentElement.setAttribute(MACROS_ATTR, JSON.stringify(mj.config?.tex?.macros ?? {}));
}

function onQuery(event: Event): void {
    try {
        const mj = mathJax();
        if (!mj) return;
        const detail = (event as CustomEvent<unknown>).detail;
        if (detail === 'tex' && event.target instanceof Element) answerTex(mj, event.target);
        else if (detail === 'macros') answerMacros(mj);
    } catch {
        // A broken or exotic MathJax object: no answer, the client falls back.
    }
}

try {
    const slots = window as unknown as Record<symbol, EventListener | undefined>;
    const previous = slots[SLOT];
    if (typeof previous === 'function') document.removeEventListener(QUERY_EVENT, previous, true);
    document.addEventListener(QUERY_EVENT, onQuery, true);
    Object.defineProperty(window, SLOT, { value: onQuery, configurable: true, writable: true, enumerable: false });
} catch {
    // Never throw into the page.
}

// A module (for tests to import); the build bundles it as a classic script.
export {};
