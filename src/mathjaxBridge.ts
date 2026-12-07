// MAIN-world half of the synchronous MathJax bridge (see bridgeClient.ts for
// the isolated-world half). Runs in the page's own JavaScript world so it can
// read `window.MathJax`, which content scripts cannot see.
//
// Protocol: the isolated script dispatches `CustomEvent('mathpaste:query')`
// with a STRING detail ('tex' on an mjx-container, 'macros' on <html>) —
// detail objects don't cross worlds reliably, strings do. dispatchEvent runs
// this listener synchronously, and the answer goes back through a transient
// DOM attribute (the DOM is the one thing both worlds share). The client
// removes any existing attribute BEFORE dispatching, so it never reads a
// stale or page-planted value, and reads (then removes) it right AFTER the
// synchronous dispatch returns — inside the same copy handler.
//
// Accepted side effects, all within the page's own control:
// - Anyone can dispatch `mathpaste:query`: a page-triggered query gets the
//   attribute written and nobody removes it. The page controls its own DOM,
//   so this exposes nothing it couldn't read from window.MathJax itself.
// - MutationObservers on the page see the transient set/remove pair.
// - A page can also write the attributes itself (spoof an answer); the client
//   type-checks whatever it parses.
// Nothing here may throw into the page or change it beyond those attributes.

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

// Per-copy lookup: typesetRoot → MathItem, so a copy over N containers walks
// MathJax's list once instead of once per container. Rebuilt when the list
// object changes (new MathJax document) or on a miss — but a miss rebuilds
// only if the map wasn't already built in this tick, so containers MathJax never typeset (or MathML-only pages full
// of strangers) can't bring back a walk per query. Equations typeset later
// are picked up by the first miss of the next copy (a later task). A cached
// item is re-checked (`typesetRoot === target`) and read fresh, so a
// re-rendered item answers its current source.
let cache: { list: Iterable<MathItem>; byRoot: WeakMap<object, MathItem> } | undefined;
let builtThisTick = false;

function rebuild(list: Iterable<MathItem>): void {
    const byRoot = new WeakMap<object, MathItem>();
    for (const item of list) {
        const root = item?.typesetRoot;
        if (root && typeof root === 'object' && !byRoot.has(root)) byRoot.set(root, item);
    }
    cache = { list, byRoot };
    if (!builtThisTick) {
        builtThisTick = true;
        queueMicrotask(() => { builtThisTick = false; });
    }
}

function lookup(list: Iterable<MathItem>, target: Element): MathItem | undefined {
    const cached = (): MathItem | undefined => {
        const item = cache?.byRoot.get(target);
        return item?.typesetRoot === target ? item : undefined;
    };
    if (cache?.list !== list) {
        rebuild(list);
        return cached();
    }
    const hit = cached();
    if (hit || builtThisTick) return hit;
    rebuild(list);
    return cached();
}

function answerTex(mj: MathJaxGlobal, target: Element): void {
    const list = mj.startup?.document?.math;
    if (!list || typeof list[Symbol.iterator] !== 'function') return;
    const item = lookup(list, target);
    if (item && item.inputJax?.name === 'TeX' && typeof item.math === 'string') {
        target.setAttribute(TEX_ATTR, JSON.stringify({ tex: item.math, display: item.display === true }));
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
