import type { MathHit } from './renderers/types';
import { intersectingRoots, extractHit } from './renderers/resolve';

/**
 * Hits for every equation in the live page that intersects any of the given
 * selection ranges, in document order. Equations no adapter can extract are
 * skipped.
 */
export function liveHitsFor(ranges: Range[]): MathHit[] {
    return intersectingRoots(ranges)
        .map(extractHit)
        .filter((hit): hit is MathHit => hit !== null);
}

/**
 * Formats every live-page equation intersecting the selection ranges, joined
 * by newline — the fallback when the cloned selection carries no usable math.
 * Surrounding non-math text is not preserved. Returns null if no math is found.
 */
export function processFromLiveDOM(
    ranges: Range[],
    formatFn: (latex: string, isBlock: boolean) => string,
): string | null {
    const results = liveHitsFor(ranges).map(hit => formatFn(hit.latex, hit.isBlock));
    return results.length > 0 ? results.join('\n') : null;
}
