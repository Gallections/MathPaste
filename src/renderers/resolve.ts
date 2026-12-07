import type { MathHit, RendererAdapter, RootMatch } from './types';
import { ADAPTERS } from './registry';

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
    const matches = collectCandidates(scope, adapters).map(withCompanions);
    return matches.filter(m => !isClaimedByOther(m, matches)).sort(documentOrder);
}

function intersects(range: Range, node: Node): boolean {
    try {
        return range.intersectsNode(node);
    } catch {
        return false; // cross-origin frame or detached node — skip silently
    }
}

/** Live-document roots whose root or any companion intersects any of `ranges`. */
export function intersectingRoots(ranges: Range[], adapters: readonly RendererAdapter[] = ADAPTERS): RootMatch[] {
    if (ranges.length === 0) return [];
    return findRoots(document, adapters).filter(m =>
        [m.root, ...m.companions].some(node => ranges.some(r => intersects(r, node))));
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
 * Pairs each root in a cloned selection with a hit, positionally (both lists
 * reflect the same selection in document order). Cloned root i uses its own
 * extract when exact, else live hit i when present, else its own approx hit.
 * `liveHits` must be index-aligned with the live roots; a null entry keeps
 * the alignment for a live root that yielded nothing. Does not mutate `clone`.
 */
export function pairClonedRoots(
    clone: ParentNode,
    liveHits: ReadonlyArray<MathHit | null>,
    adapters: readonly RendererAdapter[] = ADAPTERS,
): Map<Element, MathHit> {
    const paired = new Map<Element, MathHit>();
    findRoots(clone, adapters).forEach((m, i) => {
        const own = extractHit(m);
        const chosen = own?.fidelity === 'exact' ? own : (liveHits[i] ?? own);
        if (chosen) paired.set(m.root, chosen);
    });
    return paired;
}
