import type { MathHit, RendererAdapter, RootMatch } from './types';
import { ADAPTERS } from './registry';
import {
    expandMacros, fromMathJaxConfig, isDefinitionOnly, parseDefinitions, portableMacros, unknownCommands, type MacroTable,
} from '../macros';
import { queryMacros } from '../bridgeClient';

type Candidate = { root: Element; adapter: RendererAdapter };

function queryAll(scope: ParentNode, selector: string): Element[] {
    try {
        return Array.from(scope.querySelectorAll(selector));
    } catch {
        return []; // selector unsupported in this browser — adapter finds nothing
    }
}

/** Every adapter's roots in `scope`; when two adapters claim one element, the higher priority keeps it. */
function collectCandidates(scope: ParentNode, adapters: readonly RendererAdapter[]): Candidate[] {
    const byRoot = new Map<Element, Candidate>();
    for (const adapter of adapters) {
        for (const el of queryAll(scope, adapter.selector)) {
            const root = adapter.rootOf(el);
            if (!root) continue;
            const existing = byRoot.get(root);
            if (!existing || adapter.priority > existing.adapter.priority) byRoot.set(root, { root, adapter });
        }
    }
    return Array.from(byRoot.values());
}

function withCompanions(c: Candidate): RootMatch {
    return { root: c.root, adapter: c.adapter, companions: c.adapter.companionsOf?.(c.root) ?? [] };
}

/** True if `m` sits strictly inside another root, or inside a higher-priority match's companion. */
function isClaimedByOther(m: RootMatch, all: RootMatch[]): boolean {
    return all.some(other => other !== m && (
        (other.root !== m.root && other.root.contains(m.root))
        || (other.adapter.priority > m.adapter.priority && other.companions.some(c => c.contains(m.root)))
    ));
}

function documentOrder(a: RootMatch, b: RootMatch): number {
    if (a.root === b.root) return 0;
    return a.root.compareDocumentPosition(b.root) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/**
 * Equation roots in `scope`, in document order: de-duplicated, outermost
 * root wins when roots nest, higher priority wins when adapters return the
 * same root element.
 */
export function findRoots(scope: ParentNode, adapters: readonly RendererAdapter[] = ADAPTERS): RootMatch[] {
    return resolveOverlaps(collectCandidates(scope, adapters).map(withCompanions));
}

function resolveOverlaps(matches: RootMatch[]): RootMatch[] {
    return matches.filter(m => !isClaimedByOther(m, matches)).sort(documentOrder);
}

function intersects(range: Range, node: Node): boolean {
    try {
        return range.intersectsNode(node);
    } catch {
        return false; // cross-origin frame or detached node — skip silently
    }
}

/**
 * Live-document roots whose root or any companion intersects any of `ranges`.
 * Filters before resolving overlaps (cheap on large pages): anything that
 * would claim an intersecting root contains it, so it intersects too.
 */
export function intersectingRoots(ranges: Range[], adapters: readonly RendererAdapter[] = ADAPTERS): RootMatch[] {
    if (ranges.length === 0) return [];
    const hitsRange = (m: RootMatch) =>
        [m.root, ...m.companions].some(node => ranges.some(r => intersects(r, node)));
    return resolveOverlaps(collectCandidates(document, adapters).map(withCompanions).filter(hitsRange));
}

/** Runs the match's adapter; a throwing adapter fails open (null) rather than breaking the copy. */
export function extractHit(m: RootMatch): MathHit | null {
    let hit: MathHit | null;
    try {
        hit = m.adapter.extract(m.root);
    } catch (err) {
        console.warn(`MathPaste: ${m.adapter.id} adapter failed to extract`, err);
        return null;
    }
    if (!hit) return null;
    return m.companions.length > 0 ? { ...hit, companions: m.companions } : hit;
}

/**
 * Cheap same-equation check for positional pairing: the same adapter, or a
 * live root/companion with the cloned root's tag and class (a clone copies
 * both). The second covers a clone whose root a different adapter claims —
 * e.g. Wikipedia's visible mjx-container cloned without its MathML sibling.
 */
function sameEquation(cloned: RootMatch, live: MathHit): boolean {
    if (live.adapter === cloned.adapter.id) return true;
    const { localName, className } = cloned.root;
    return [live.root, ...live.companions].some(n =>
        n instanceof Element && n.localName === localName && n.className === className);
}

/**
 * Pairs each root in a cloned selection with a hit, positionally (both lists
 * reflect the same selection in document order). Cloned root i uses its own
 * extract when exact, else live hit i when present, else its own approx hit.
 * A cloned selection often loses an equation's source (a partial KaTeX
 * selection drops its annotation; a detached MathJax container can't reach
 * the MAIN-world bridge), which the live page still has.
 *
 * A borrowed live hit is rebased onto the clone (`root`/`companions` are the
 * cloned nodes) so callers never touch live page nodes through it.
 * `liveHits` must be index-aligned with the live roots; a null entry keeps
 * the alignment for a live root that yielded nothing. Pass a function to
 * compute them lazily: it is called at most once, and only when a cloned
 * root isn't exact.
 *
 * Misalignment guard: nothing is borrowed when the clone and live root
 * counts differ (the selection reaches a live root the clone lacks, e.g. a
 * MathJax 2 equation through its script companion alone), and live hit i is
 * borrowed only when it plausibly is the same equation (sameEquation). A skipped root keeps
 * its own result, which the copy report already counts as approx or
 * unconverted. Does not mutate `clone`.
 */
export function pairClonedRoots(
    clone: ParentNode,
    liveHits: ReadonlyArray<MathHit | null> | (() => ReadonlyArray<MathHit | null>),
    adapters: readonly RendererAdapter[] = ADAPTERS,
): Map<Element, MathHit> {
    const roots = findRoots(clone, adapters);
    const paired = new Map<Element, MathHit>();
    let live: ReadonlyArray<MathHit | null> | undefined;
    roots.forEach((m, i) => {
        const own = extractHit(m);
        let chosen = own;
        if (own?.fidelity !== 'exact') {
            live ??= typeof liveHits === 'function' ? liveHits() : liveHits;
            const borrowed = live.length === roots.length ? live[i] : null;
            if (borrowed && sameEquation(m, borrowed)) {
                chosen = { ...borrowed, root: m.root, companions: m.companions };
            }
        }
        if (chosen) paired.set(m.root, chosen);
    });
    return paired;
}

// ─── Site macros ────────────────────────────────────────────────────────────

/** Page math sources that may carry `\newcommand`-style definitions. */
const DEFINITION_SOURCES =
    'mjx-math[data-latex], g[data-latex], script[type^="math/tex"], annotation[encoding="application/x-tex"]';
const HAS_DEFINITION = /\\(?:newcommand|renewcommand|providecommand|def|gdef|edef|xdef|DeclareMathOperator)(?![A-Za-z])/;

/**
 * The page's macro table: MathJax's `tex.macros` config (via the MAIN-world
 * bridge), overlaid with every definition found in the page's own math
 * sources — page-defined wins on conflicts. Reads the live document; call
 * it at most once per copy (createHitFinalizer does).
 */
export function pageMacros(): MacroTable {
    const table: MacroTable = fromMathJaxConfig(queryMacros());
    for (const el of queryAll(document, DEFINITION_SOURCES)) {
        const src = el.getAttribute('data-latex') ?? el.textContent ?? '';
        if (HAS_DEFINITION.test(src)) Object.assign(table, parseDefinitions(src));
    }
    return table;
}

/**
 * Expands site macros in an exact hit. Expanded and fully resolved stays
 * exact; a runaway expansion keeps the source as written and turns approx
 * ("macro expansion depth exceeded"); each command that is neither standard
 * nor defined turns it approx with "uses site-specific `\name`". Definitions
 * in the equation itself count too. Approx hits are returned unchanged.
 * `defs` should already be settled by portableMacros (createHitFinalizer does).
 */
export function finalizeHit(hit: MathHit, defs: MacroTable): MathHit {
    if (hit.fidelity !== 'exact') return hit;
    const all = HAS_DEFINITION.test(hit.latex) ? portableMacros({ ...defs, ...parseDefinitions(hit.latex) }) : defs;
    const { latex, capped } = expandMacros(hit.latex, all);
    if (capped) return { ...hit, fidelity: 'approx', notes: [...hit.notes, 'macro expansion depth exceeded'] };
    const unknown = unknownCommands(latex, all);
    if (unknown.length === 0) return latex === hit.latex ? hit : { ...hit, latex };
    return {
        ...hit,
        latex,
        fidelity: 'approx',
        notes: [...hit.notes, ...unknown.map(name => `uses site-specific \`${name}\``)],
    };
}

/** Finalizer verdict for an equation whose source is only macro definitions: drop it from output and report. */
export const DEFINITION_ONLY = 'definition-only';

/** Finalizes one copy's hits; see createHitFinalizer. */
export type HitFinalizer = (hit: MathHit | null) => MathHit | null | typeof DEFINITION_ONLY;

/**
 * One copy's finalisation step, applied to every hit before it is formatted.
 * Exact hits whose source is only definitions become DEFINITION_ONLY; every
 * other exact hit containing a command goes through finalizeHit. The macro
 * table is loaded lazily — only when such a hit appears — and at most once
 * per finalizer, so create one finalizer per copy; its shadows of standard
 * commands are settled then, once, by portableMacros (ruling R24), so a
 * command is treated the same in every hit whatever else the hit contains.
 * Null and approx hits, and hits without any command, pass through untouched.
 */
export function createHitFinalizer(loadMacros: () => MacroTable = pageMacros): HitFinalizer {
    let defs: MacroTable | undefined;
    return hit => {
        if (!hit || hit.fidelity !== 'exact') return hit;
        if (isDefinitionOnly(hit.latex)) return DEFINITION_ONLY;
        if (!hit.latex.includes('\\')) return hit;
        defs ??= portableMacros(loadMacros());
        return finalizeHit(hit, defs);
    };
}
