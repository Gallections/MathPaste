/** How faithfully a hit's LaTeX reflects the author's source. */
export type Fidelity = 'exact' | 'approx';

/** One equation found on the page and what an adapter extracted from it. */
export interface MathHit {
    /** Outermost element of the equation (what gets replaced). */
    root: Element;
    /** Sibling nodes belonging to the same equation, removed alongside `root`. Always an array. */
    companions: Node[];
    latex: string;
    isBlock: boolean;
    fidelity: Fidelity;
    /** Adapter id, for tracing and the copy report. */
    adapter: string;
    /** The renderer's own MathML tree, when trustworthy (Word path). Not a clone. */
    mathml?: Element;
    /** Human-readable caveats, e.g. `'reconstructed from rendered layout'`. */
    notes: string[];
}

/** Knows how to find and read one math renderer's output. */
export interface RendererAdapter {
    id: string;
    /** Higher wins when two adapters claim the same root. */
    priority: number;
    /** Discovery selector; contributes to the registry's combined selector. */
    selector: string;
    /** Canonical equation root for an element matched by `selector`, or null. */
    rootOf(el: Element): Element | null;
    /** Sibling nodes that belong to `root`'s equation but live outside it. */
    companionsOf?(root: Element): Node[];
    /** Removed from an unconverted root's clone (hidden duplicate content). */
    duplicateSelector?: string;
    /**
     * The exact source may be reachable only from the live page (e.g. through
     * the MAIN-world MathJax bridge), never from a cloned selection: a cloned
     * root whose own extract isn't exact then borrows its live counterpart's hit.
     */
    liveSource?: boolean;
    /**
     * Synchronous extraction. Must work on any element it is handed, without
     * relying on its own `rootOf` having been applied first.
     */
    extract(root: Element): MathHit | null;
}

/** A discovered equation root, before extraction. */
export interface RootMatch {
    root: Element;
    adapter: RendererAdapter;
    /** Always an array (empty when the adapter has no companions). */
    companions: Node[];
}

/** A format function's output plus what it had to drop or degrade (e.g. `\foo`, `\begin{cases}`). */
export interface FormatOutput {
    text: string;
    degraded: string[];
}

/** Formats one equation's LaTeX for the clipboard. */
export type FormatFn = (latex: string, isBlock: boolean) => FormatOutput;

/**
 * The part of a hit the copy report reads. A full `MathHit` satisfies it;
 * plain-text delimiter matches (no rendered root) pass `{ fidelity, notes }`.
 */
export type ReportedHit = Pick<MathHit, 'fidelity' | 'notes' | 'mathml'>;

/** One equation's outcome in a copy: `hit === null` means it was not converted. */
export interface ReportEntry {
    hit: ReportedHit | null;
    degraded: string[];
}

/** Summary of one copy, dispatched as `mathpaste:copy-report` on `window`. */
export interface CopyReport {
    formatId: string;
    total: number;
    exact: number;
    approx: number;
    unconverted: number;
    notes: string[];
}
