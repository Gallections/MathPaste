import { describe, it, expect, beforeEach, vi } from 'vitest';
import { findRoots, intersectingRoots, extractHit, pairClonedRoots, rangeIntersectsNode } from './resolve';
import { ADAPTERS, combinedSelector } from './registry';
import { katexAdapter } from './adapters/katex';
import { mathjax2Adapter } from './adapters/mathjax2';
import { wikipediaAdapter } from './adapters/wikipedia';
import { googleXpmAdapter } from './adapters/googleXpm';
import type { MathHit, RendererAdapter, RootMatch } from './types';
import { processFromLiveDOM } from '../domUtils';
import { katexHtmlToLatex } from '../katexHtmlToLatex';
import {
    makeKatexDisplay, makeKatexInline, makeChatGptStyleBlock, makeMjxDisplay,
    KATEX_HTML_ONLY_FRAC, htmlToElement,
} from '../testHelpers/katexFixtures';

function fakeAdapter(overrides: Partial<RendererAdapter>): RendererAdapter {
    return {
        id: 'fake',
        priority: 99,
        selector: '.fake',
        rootOf: (el) => el,
        extract: (root) => ({
            root, companions: [], latex: 'fake', isBlock: false,
            fidelity: 'exact', adapter: 'fake', notes: [],
        }),
        ...overrides,
    };
}

function rangeOver(node: Node): Range {
    const r = document.createRange();
    r.selectNodeContents(node);
    return r;
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('registry', () => {
    it('lists adapters sorted by priority, highest first', () => {
        const priorities = ADAPTERS.map(a => a.priority);
        expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
        expect(ADAPTERS).toContain(katexAdapter);
    });

    it('combinedSelector joins every adapter selector', () => {
        expect(combinedSelector()).toBe(`${wikipediaAdapter.selector}, ${googleXpmAdapter.selector}, ${mathjax2Adapter.selector}, .katex-display, .katex, mjx-container, img, math`);
        expect(combinedSelector([katexAdapter, fakeAdapter({})])).toBe('.katex-display, .katex, .fake');
        expect(combinedSelector([])).toBe('');
    });
});

describe('findRoots', () => {
    it('returns the .katex-display (not the nested .katex) as the single root', () => {
        const el = makeKatexDisplay('x^2');
        document.body.appendChild(el);
        const roots = findRoots(document);
        expect(roots).toHaveLength(1);
        expect(roots[0].root).toBe(el);
        expect(roots[0].adapter.id).toBe('katex');
        expect(roots[0].companions).toEqual([]);
    });

    it('returns two equations in document order', () => {
        const a = makeKatexInline('a');
        const b = makeKatexDisplay('b');
        const p = document.createElement('p');
        p.append('text ', a, ' more');
        document.body.append(p, b);
        expect(findRoots(document).map(m => m.root)).toEqual([a, b]);
    });

    it('works on a detached clone scope', () => {
        const div = document.createElement('div');
        div.append(makeKatexInline('a'), makeChatGptStyleBlock('b'), makeMjxDisplay('c'));
        expect(findRoots(div).map(m => m.root)).toEqual(Array.from(div.children));
    });

    it('works on a DocumentFragment scope', () => {
        const frag = document.createDocumentFragment();
        const el = makeKatexDisplay('a');
        frag.appendChild(el);
        expect(findRoots(frag).map(m => m.root)).toEqual([el]);
    });

    it('returns [] when there is no math', () => {
        document.body.innerHTML = '<p>hello</p>';
        expect(findRoots(document)).toEqual([]);
        expect(findRoots(document, [])).toEqual([]);
    });

    it('a higher-priority adapter returning the same root element claims it', () => {
        const el = makeKatexDisplay('x');
        document.body.appendChild(el);
        const fake = fakeAdapter({ selector: '.katex', rootOf: (e) => e.closest('.katex-display') });
        const roots = findRoots(document, [fake, katexAdapter]);
        expect(roots).toHaveLength(1);
        expect(roots[0].root).toBe(el);
        expect(roots[0].adapter).toBe(fake);
    });

    it('same-root claim does not depend on adapter list order', () => {
        const el = makeKatexDisplay('x');
        document.body.appendChild(el);
        const fake = fakeAdapter({ selector: '.katex', rootOf: (e) => e.closest('.katex-display') });
        expect(findRoots(document, [katexAdapter, fake])[0].adapter).toBe(fake);
    });

    it('a lower-priority adapter on the same root does not take it', () => {
        const el = makeKatexDisplay('x');
        document.body.appendChild(el);
        const low = fakeAdapter({ priority: 10, selector: '.katex-display' });
        expect(findRoots(document, [katexAdapter, low])[0].adapter).toBe(katexAdapter);
    });

    it('outermost root wins even when it belongs to a lower-priority adapter', () => {
        const wrap = document.createElement('div');
        wrap.className = 'wrap';
        wrap.appendChild(makeKatexInline('x'));
        document.body.appendChild(wrap);
        const low = fakeAdapter({ priority: 10, selector: '.wrap' });
        const roots = findRoots(document, [katexAdapter, low]);
        expect(roots).toHaveLength(1);
        expect(roots[0].root).toBe(wrap);
        expect(roots[0].adapter).toBe(low);
    });

    it('a higher-priority root nested inside another root is dropped (outermost wins)', () => {
        const el = makeKatexDisplay('x');
        document.body.appendChild(el);
        const inner = fakeAdapter({ selector: '.katex-mathml' });
        const roots = findRoots(document, [inner, katexAdapter]);
        expect(roots.map(m => m.root)).toEqual([el]);
        expect(roots[0].adapter).toBe(katexAdapter);
    });

    it('roots are returned in document order even when an adapter claims an earlier sibling', () => {
        const before = document.createElement('span');
        before.className = 'preview';
        const marker = document.createElement('span');
        marker.className = 'fake';
        const k = makeKatexInline('k');
        document.body.append(k, before, marker);
        const sibling = fakeAdapter({ rootOf: (e) => e.previousElementSibling });
        expect(findRoots(document, [sibling, katexAdapter]).map(m => m.root)).toEqual([k, before]);
    });

    it('ignores matches whose rootOf returns null', () => {
        document.body.innerHTML = '<span class="fake"></span>';
        expect(findRoots(document, [fakeAdapter({ rootOf: () => null })])).toEqual([]);
    });

    it('fills companions from companionsOf', () => {
        document.body.innerHTML = '<span class="fake"></span><script type="math/tex">x</script>';
        const script = document.querySelector('script')!;
        const withCompanion = fakeAdapter({ companionsOf: (root) => [root.nextElementSibling!] });
        const roots = findRoots(document, [withCompanion]);
        expect(roots).toHaveLength(1);
        expect(roots[0].companions).toEqual([script]);
    });

    it('a root that is a higher-priority match\'s companion is claimed by that match', () => {
        const owner = document.createElement('span');
        owner.className = 'fake';
        const k = makeKatexInline('x');
        document.body.append(owner, k);
        const claimer = fakeAdapter({ companionsOf: (root) => [root.nextElementSibling!] });
        const roots = findRoots(document, [claimer, katexAdapter]);
        expect(roots).toHaveLength(1);
        expect(roots[0].root).toBe(owner);
        expect(roots[0].companions).toEqual([k]);
    });

    // Pins for the linear overlap sweep (final review): same verdicts as the
    // old all-pairs comparison.
    it('three nested roots: only the outermost survives, and later siblings are kept', () => {
        document.body.innerHTML =
            '<div class="o"><div class="m"><span class="i"></span></div></div><span class="i"></span><div class="o"></div>';
        const a = (selector: string, priority: number) => fakeAdapter({ id: selector, selector, priority });
        const roots = findRoots(document, [a('.i', 90), a('.m', 50), a('.o', 10)]);
        const all = Array.from(document.body.querySelectorAll('*'));
        expect(roots.map(m => all.indexOf(m.root))).toEqual([0, 3, 4]);
    });

    it('a root claimed by a companion still drops the roots nested inside it', () => {
        document.body.innerHTML = '<span class="owner"></span><div class="mid"><span class="inner"></span></div>';
        const owner = fakeAdapter({ id: 'owner', selector: '.owner', priority: 90, companionsOf: r => [r.nextElementSibling!] });
        const mid = fakeAdapter({ id: 'mid', selector: '.mid', priority: 50 });
        const inner = fakeAdapter({ id: 'inner', selector: '.inner', priority: 95 });
        const roots = findRoots(document, [owner, mid, inner]);
        expect(roots.map(m => m.adapter.id)).toEqual(['owner']);
    });

    it('a root inside (not only on) a higher-priority companion is claimed; a lower-priority companion claims nothing', () => {
        document.body.innerHTML = '<span class="hi"></span><div><span class="mid"></span></div><span class="lo"></span><div><span class="mid"></span></div>';
        const hi = fakeAdapter({ id: 'hi', selector: '.hi', priority: 90, companionsOf: r => [r.nextElementSibling!] });
        const mid = fakeAdapter({ id: 'mid', selector: '.mid', priority: 50 });
        const lo = fakeAdapter({ id: 'lo', selector: '.lo', priority: 10, companionsOf: r => [r.nextElementSibling!] });
        const roots = findRoots(document, [hi, mid, lo]);
        expect(roots.map(m => m.adapter.id)).toEqual(['hi', 'lo', 'mid']);
    });

    it('skips an adapter whose selector is invalid in this browser instead of throwing', () => {
        const el = makeKatexInline('x');
        document.body.appendChild(el);
        const bad = fakeAdapter({ selector: ':not-a-real-pseudo(' });
        expect(findRoots(document, [bad, katexAdapter]).map(m => m.root)).toEqual([el]);
    });
});

describe('intersectingRoots', () => {
    it('returns [] for no ranges', () => {
        document.body.appendChild(makeKatexDisplay('x'));
        expect(intersectingRoots([])).toEqual([]);
    });

    it('returns only roots that intersect a range', () => {
        const a = makeKatexInline('a');
        const p = document.createElement('p');
        p.textContent = 'gap';
        const b = makeKatexDisplay('b');
        document.body.append(a, p, b);
        expect(intersectingRoots([rangeOver(b)]).map(m => m.root)).toEqual([b]);
        expect(intersectingRoots([rangeOver(p)])).toEqual([]);
    });

    it('a range inside a nested .katex yields the outer .katex-display root', () => {
        const el = makeKatexDisplay('x');
        document.body.appendChild(el);
        const roots = intersectingRoots([rangeOver(el.querySelector('.katex')!)]);
        expect(roots.map(m => m.root)).toEqual([el]);
    });

    it('unions multiple ranges without duplicates', () => {
        const a = makeKatexInline('a');
        const b = makeKatexInline('b');
        document.body.append(a, b);
        expect(intersectingRoots([rangeOver(a), rangeOver(b), rangeOver(document.body)]).map(m => m.root)).toEqual([a, b]);
    });

    it('includes a root when only its companion intersects the range', () => {
        document.body.innerHTML = '<span class="fake">R</span><p>gap</p><span class="comp">C</span>';
        const root = document.querySelector('.fake')!;
        const comp = document.querySelector('.comp')!;
        const adapter = fakeAdapter({ companionsOf: () => [comp] });
        const roots = intersectingRoots([rangeOver(comp)], [adapter]);
        expect(roots).toHaveLength(1);
        expect(roots[0].root).toBe(root);
    });

    it('skips nodes whose intersectsNode throws', () => {
        document.body.appendChild(makeKatexInline('a'));
        const throwing = { intersectsNode: () => { throw new Error('cross-origin'); } } as unknown as Range;
        expect(intersectingRoots([throwing])).toEqual([]);
    });

    it('matches pre-refactor processFromLiveDOM output for the same selection', () => {
        const a = makeKatexInline('a^2');
        const b = makeKatexDisplay('b');
        const c = makeChatGptStyleBlock('c');
        const html = htmlToElement(`<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`);
        document.body.append(a, b, c, html);
        const fmt = (latex: string, isBlock: boolean) => isBlock ? `$$${latex}$$` : `$${latex}$`;
        const ranges = [rangeOver(document.body)];
        // Literal captured from the pre-refactor processFromLiveDOM (which had
        // its own selector/annotation logic) for this exact selection.
        const expected = '$a^2$\n$$b$$\n$$c$$\n$$\\frac{d}{dx}$$';
        const actual = intersectingRoots(ranges)
            .map(extractHit)
            .filter((h): h is MathHit => h !== null)
            .map(h => fmt(h.latex, h.isBlock))
            .join('\n');
        expect(actual).toBe(expected);
        expect(processFromLiveDOM(ranges, fmt)).toBe(expected);
    });
});

describe('extractHit', () => {
    it('delegates to the adapter', () => {
        const el = makeKatexInline('E=mc^2');
        document.body.appendChild(el);
        const hit = extractHit(findRoots(document)[0]);
        expect(hit).toMatchObject({ root: el, latex: 'E=mc^2', fidelity: 'exact', adapter: 'katex', companions: [] });
    });

    it('carries the match\'s companions onto the hit', () => {
        document.body.innerHTML = '<span class="fake"></span><i></i>';
        const i = document.querySelector('i')!;
        const [m] = findRoots(document, [fakeAdapter({ companionsOf: () => [i] })]);
        expect(extractHit(m)!.companions).toEqual([i]);
    });

    it('returns null when the adapter returns null', () => {
        const root = document.createElement('span');
        const m: RootMatch = { root, adapter: fakeAdapter({ extract: () => null }), companions: [] };
        expect(extractHit(m)).toBeNull();
    });

    it('fails open (null) when the adapter throws', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const root = document.createElement('span');
        const m: RootMatch = { root, adapter: fakeAdapter({ extract: () => { throw new Error('boom'); } }), companions: [] };
        expect(extractHit(m)).toBeNull();
        warn.mockRestore();
    });
});

describe('pairClonedRoots', () => {
    function liveHitsFor(...els: HTMLElement[]): MathHit[] {
        document.body.append(...els);
        return intersectingRoots([rangeOver(document.body)]).map(extractHit) as MathHit[];
    }

    it('uses the clone\'s own exact extract when its annotation survived', () => {
        const live = liveHitsFor(makeKatexInline('live'));
        const clone = document.createElement('div');
        const cloned = makeKatexInline('cloned');
        clone.appendChild(cloned);
        const map = pairClonedRoots(clone, live);
        expect(map.get(cloned)).toMatchObject({ latex: 'cloned', fidelity: 'exact', root: cloned });
    });

    it('uses live hit i when the clone lost its annotation', () => {
        const live = liveHitsFor(makeKatexInline('a'), makeKatexDisplay('b'));
        const clone = document.createElement('div');
        const c0 = makeKatexInline('a');
        const c1 = makeKatexDisplay('');
        clone.append(c0, c1);
        const map = pairClonedRoots(clone, live);
        expect(map.get(c0)!.latex).toBe('a');
        const hit = map.get(c1)!;
        expect(hit).toMatchObject({ latex: 'b', isBlock: true, fidelity: 'exact', adapter: 'katex', notes: [] });
        expect(hit.mathml).toBe(live[1].mathml);
        expect(hit.root).toBe(c1);
        expect(hit.companions).toEqual([]);
    });

    it('rebases a borrowed live hit onto the cloned root and companions (never live nodes)', () => {
        document.body.innerHTML = '<span class="fake">L</span><i>live companion</i>';
        const adapter = fakeAdapter({
            companionsOf: (root) => [root.nextElementSibling!],
            extract: (root) => root.textContent === 'L'
                ? { root, companions: [], latex: 'live', isBlock: false, fidelity: 'exact', adapter: 'fake', notes: [] }
                : null,
        });
        const live = intersectingRoots([rangeOver(document.body)], [adapter]).map(extractHit);
        expect(live[0]!.root.isConnected).toBe(true);
        const clone = document.createElement('div');
        clone.innerHTML = '<span class="fake"></span><i>cloned companion</i>';
        const clonedRoot = clone.querySelector('.fake')!;
        const hit = pairClonedRoots(clone, live, [adapter]).get(clonedRoot)!;
        expect(hit.latex).toBe('live');
        expect(hit.root).toBe(clonedRoot);
        expect(hit.companions).toEqual([clone.querySelector('i')]);
        expect([hit.root, ...hit.companions].every(n => clone.contains(n))).toBe(true);
    });

    it('prefers live hit i over the clone\'s approx reconstruction', () => {
        const live = liveHitsFor(makeKatexInline('\\frac{d}{dx}'));
        const clone = document.createElement('div');
        const cloned = htmlToElement(KATEX_HTML_ONLY_FRAC);
        clone.appendChild(cloned);
        const hit = pairClonedRoots(clone, live).get(cloned)!;
        expect(hit).toMatchObject({ latex: '\\frac{d}{dx}', fidelity: 'exact', root: cloned, companions: [] });
    });

    it('falls back to the clone\'s own approx extract when there is no live hit i', () => {
        const clone = document.createElement('div');
        const cloned = htmlToElement(KATEX_HTML_ONLY_FRAC);
        clone.appendChild(cloned);
        const hit = pairClonedRoots(clone, []).get(cloned)!;
        expect(hit.fidelity).toBe('approx');
        expect(hit.latex).toBe(katexHtmlToLatex(cloned).trim());
    });

    it('omits a cloned root with nothing usable and no live hit', () => {
        const clone = document.createElement('div');
        const empty = document.createElement('span');
        empty.className = 'katex';
        clone.appendChild(empty);
        expect(pairClonedRoots(clone, []).has(empty)).toBe(false);
    });

    it('keeps positional alignment when a live entry is null', () => {
        const live = liveHitsFor(makeKatexInline('b'));
        const clone = document.createElement('div');
        const c0 = makeKatexInline('');
        const c1 = makeKatexInline('');
        clone.append(c0, c1);
        const map = pairClonedRoots(clone, [null, live[0]]);
        expect(map.has(c0)).toBe(false);
        expect(map.get(c1)).toMatchObject({ latex: 'b', root: c1 });
    });

    it('does not mutate the clone', () => {
        const clone = document.createElement('div');
        clone.appendChild(makeKatexDisplay(''));
        const before = clone.innerHTML;
        pairClonedRoots(clone, liveHitsFor(makeKatexDisplay('x')));
        expect(clone.innerHTML).toBe(before);
    });
});

describe('pairClonedRoots — every adapter, lazy, misalignment guard', () => {
    const approxFake = (id: string, extra: Partial<RendererAdapter> = {}) => fakeAdapter({
        id,
        selector: `.${id}`,
        extract: root => ({
            root, companions: [], latex: `own-${id}`, isBlock: false, fidelity: 'approx', adapter: id, notes: ['n'],
        }),
        ...extra,
    });
    const liveHit = (latex: string, adapter: string): MathHit => ({
        root: document.createElement('span'), companions: [], latex, isBlock: true,
        fidelity: 'exact', adapter, notes: [],
    });

    function cloneOf(...classes: string[]): { clone: HTMLElement; roots: HTMLElement[] } {
        const clone = document.createElement('div');
        const roots = classes.map(c => {
            const el = document.createElement('span');
            el.className = c;
            return el;
        });
        clone.append(...roots);
        return { clone, roots };
    }

    it("any adapter's non-exact root borrows its live hit (rebased onto the clone)", () => {
        const one = approxFake('one');
        const two = approxFake('two', { priority: 98 });
        const { clone, roots } = cloneOf('one', 'two');
        const map = pairClonedRoots(clone, () => [liveHit('live0', 'one'), liveHit('live1', 'two')], [one, two]);
        expect(map.get(roots[0])).toMatchObject({ latex: 'live0', fidelity: 'exact', root: roots[0], companions: [] });
        expect(map.get(roots[1])).toMatchObject({ latex: 'live1', fidelity: 'exact', root: roots[1], companions: [] });
    });

    it('an exact own extract is kept, and live hits are never computed', () => {
        const exact = fakeAdapter({ id: 'ex', selector: '.ex' });
        const { clone, roots } = cloneOf('ex');
        const live = vi.fn(() => [liveHit('live', 'ex')]);
        const map = pairClonedRoots(clone, live, [exact]);
        expect(map.get(roots[0])!.latex).toBe('fake');
        expect(live).not.toHaveBeenCalled();
    });

    it('live hits are computed at most once', () => {
        const fake = approxFake('one');
        const { clone } = cloneOf('one', 'one');
        const live = vi.fn(() => [liveHit('a', 'one'), liveHit('b', 'one')]);
        pairClonedRoots(clone, live, [fake]);
        expect(live).toHaveBeenCalledTimes(1);
    });

    it('no live hit at that index → own approx hit; own null and no live → absent', () => {
        const fake = approxFake('one');
        const nothing = fakeAdapter({ id: 'none', selector: '.none', extract: () => null });
        const { clone, roots } = cloneOf('one', 'none');
        const map = pairClonedRoots(clone, () => [null, null], [fake, nothing]);
        expect(map.get(roots[0])).toMatchObject({ latex: 'own-one', fidelity: 'approx' });
        expect(map.has(roots[1])).toBe(false);
    });

    it('GUARD: more live roots than cloned roots → no borrowing (keeps own results)', () => {
        const fake = approxFake('one');
        const nothing = fakeAdapter({ id: 'none', selector: '.none', extract: () => null });
        const { clone, roots } = cloneOf('one', 'none');
        const live = [liveHit('neighbour', 'one'), liveHit('x', 'none'), liveHit('y', 'one')];
        const map = pairClonedRoots(clone, live, [fake, nothing]);
        expect(map.get(roots[0])).toMatchObject({ latex: 'own-one', fidelity: 'approx' });
        expect(map.has(roots[1])).toBe(false);
    });

    it('GUARD: fewer live roots than cloned roots → no borrowing', () => {
        const fake = approxFake('one');
        const { clone, roots } = cloneOf('one', 'one');
        const map = pairClonedRoots(clone, [liveHit('only', 'one')], [fake]);
        expect(roots.map(r => map.get(r)!.latex)).toEqual(['own-one', 'own-one']);
    });

    it('GUARD: a live hit from a different adapter and of a different shape is never borrowed', () => {
        const fake = approxFake('one');
        const { clone, roots } = cloneOf('one');
        const map = pairClonedRoots(clone, [liveHit('other', 'two')], [fake]);
        expect(map.get(roots[0])).toMatchObject({ latex: 'own-one', fidelity: 'approx' });
    });

    it("a different adapter's live hit is borrowed when its root or a companion has the cloned root's shape", () => {
        const fake = approxFake('one');
        const { clone, roots } = cloneOf('one', 'one');
        const shaped = document.createElement('span');
        shaped.className = 'one';
        const viaRoot = { ...liveHit('via-root', 'two'), root: shaped };
        const viaCompanion = { ...liveHit('via-companion', 'two'), companions: [shaped.cloneNode()] };
        const map = pairClonedRoots(clone, [viaRoot, viaCompanion], [fake]);
        expect(roots.map(r => map.get(r)!.latex)).toEqual(['via-root', 'via-companion']);
    });

    it('GUARD: an extra live MathJax 2 root the clone lacks does not shift the pairing onto a neighbour', () => {
        // Live: two MathJax 2 equations; the selection reaches the first one only
        // through its <script> companion, so the live list has 2 roots, the clone 1.
        document.body.innerHTML = '';
        const frame = (tex: string) => `<span class="MathJax" id="MathJax-Element-${tex}-Frame">${tex}</span>`
            + `<script type="math/tex" id="MathJax-Element-${tex}">${tex}</script>`;
        document.body.innerHTML = `<p>${frame('a')}</p><p>${frame('b')}</p>`;
        const live = intersectingRoots([rangeOver(document.body)]).map(extractHit);
        const clone = document.createElement('div');
        clone.innerHTML = '<span class="MathJax" id="MathJax-Element-b-Frame">b</span>';
        const map = pairClonedRoots(clone, live);
        const only = clone.querySelector('.MathJax')!;
        expect(live).toHaveLength(2);
        expect(map.get(only)?.latex).not.toBe('a');
    });
});

// Migrated from copy.test.ts's patchMissingAnnotations suite (same fixtures and
// assertions): the Markdown path now pairs cloned roots with live hits via
// pairClonedRoots instead of patching annotations into the clone.
describe('pairClonedRoots — clipboard clone lost its TeX (ex patchMissingAnnotations)', () => {
    /** Simulates a cloned selection where the browser stripped the annotation's content. */
    function makeClonedKatexWithEmptyAnnotation(): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.innerHTML =
            '<span class="katex-display"><span class="katex"><span class="katex-mathml">' +
            '<math><semantics><mrow><mi>x</mi></mrow>' +
            '<annotation encoding="application/x-tex"></annotation>' +
            '</semantics></math></span></span></span>';
        return wrapper;
    }

    function makeKatexDisplayWithMathML(latex: string, markerText: string): HTMLElement {
        return htmlToElement(
            '<span class="katex-display"><span class="katex"><span class="katex-mathml">' +
            `<math><semantics><mrow><mi>${markerText}</mi></mrow>` +
            `<annotation encoding="application/x-tex">${latex}</annotation></semantics></math></span></span></span>`,
        );
    }

    const liveHits = (ranges: Range[]) => intersectingRoots(ranges).map(extractHit);

    it('takes the TeX of the live element intersecting the selection for an empty cloned annotation', () => {
        document.body.appendChild(makeKatexDisplayWithMathML('x^2 + 1', 'LIVE_MARKER'));
        const clonedBody = makeClonedKatexWithEmptyAnnotation();
        const root = clonedBody.firstElementChild!;

        const hit = pairClonedRoots(clonedBody, liveHits([rangeOver(document.body)])).get(root)!;
        expect(hit.latex).toBe('x^2 + 1');
        expect(hit.root).toBe(root);
    });

    it('keeps an already-present cloned annotation', () => {
        document.body.appendChild(makeKatexDisplayWithMathML('should-not-be-used', 'LIVE'));
        const wrapper = document.createElement('div');
        const root = makeKatexDisplayWithMathML('already-here', 'CLONE_MARKER');
        wrapper.appendChild(root);

        expect(pairClonedRoots(wrapper, liveHits([rangeOver(document.body)])).get(root)!.latex).toBe('already-here');
    });

    it('borrows nothing when there are no ranges', () => {
        document.body.appendChild(makeKatexDisplayWithMathML('x^2 + 1', 'LIVE'));
        const clonedBody = makeClonedKatexWithEmptyAnnotation();
        const root = clonedBody.firstElementChild!;

        // No live hit to borrow, so the clone's own approx reconstruction of
        // its visible MathML (`<mi>x</mi>`) is used — never the live TeX.
        const hit = pairClonedRoots(clonedBody, liveHits([])).get(root);
        expect(hit).toMatchObject({ latex: 'x', fidelity: 'approx', isBlock: true, root });
    });

    it('pairs multiple math elements positionally', () => {
        document.body.appendChild(makeKatexDisplayWithMathML('a', 'A'));
        document.body.appendChild(makeKatexDisplayWithMathML('b', 'B'));
        const wrapper = document.createElement('div');
        wrapper.appendChild(makeClonedKatexWithEmptyAnnotation());
        wrapper.appendChild(makeClonedKatexWithEmptyAnnotation());
        const [r0, r1] = Array.from(wrapper.querySelectorAll(':scope > div > span'));

        const map = pairClonedRoots(wrapper, liveHits([rangeOver(document.body)]));
        expect(map.get(r0)!.latex).toBe('a');
        expect(map.get(r1)!.latex).toBe('b');
    });
});

describe('rangeIntersectsNode matches Range.intersectsNode', () => {
    it('agrees with the DOM method for every node and many ranges (seeded fuzz)', () => {
        document.body.innerHTML =
            '<div id="a">one <b>two <i>three</i></b> four<p>five <span>six</span></p></div>'
            + '<ul><li>x</li><li>y <em>z</em></li><li></li></ul>tail<section><div><p>deep</p></div></section>';
        const nodes: Node[] = [];
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ALL);
        for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) nodes.push(n);
        const len = (n: Node) => n.nodeType === Node.TEXT_NODE ? (n as Text).length : n.childNodes.length;
        let seed = 12345;
        const rand = (k: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
        let checked = 0;
        for (let i = 0; i < 400; i++) {
            const a = nodes[rand(nodes.length)], b = nodes[rand(nodes.length)];
            const range = document.createRange();
            range.setStart(a, rand(len(a) + 1));
            range.setEnd(b, rand(len(b) + 1)); // collapses to the end when before the start
            for (const n of nodes) {
                expect(rangeIntersectsNode(range, n), `range #${i} vs ${n.nodeName}`).toBe(range.intersectsNode(n));
                checked++;
            }
        }
        expect(checked).toBe(400 * nodes.length);
    });

    it('is false for a node in another tree, true for a parentless node in the range tree', () => {
        document.body.innerHTML = '<p>x</p>';
        const range = document.createRange();
        range.selectNodeContents(document.body);
        expect(rangeIntersectsNode(range, document.createElement('div'))).toBe(false);
        expect(rangeIntersectsNode(range, document)).toBe(true);
    });
});

describe('pairClonedRoots — precomputed roots', () => {
    it('pairs the roots it is handed instead of resolving the clone again', () => {
        const wrapper = document.createElement('div');
        wrapper.append(makeKatexInline('a'), makeKatexInline('b'));
        const roots = findRoots(wrapper);
        expect(pairClonedRoots(wrapper, [], ADAPTERS, roots).size).toBe(2);
        expect(pairClonedRoots(wrapper, [], ADAPTERS, roots.slice(1)).size).toBe(1);
        expect(pairClonedRoots(wrapper, [], ADAPTERS, []).size).toBe(0);
    });
});
