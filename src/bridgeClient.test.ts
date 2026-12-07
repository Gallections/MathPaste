import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { queryTex, queryMacros } from './bridgeClient';

// jsdom has a single world, so the MAIN-world bridge and the isolated-world
// client share `window` here; in Chrome they share only the DOM, which is
// all the protocol relies on (string event detail + a transient attribute).

type FakeItem = { typesetRoot: Element; math: string; display: boolean; inputJax: { name: string } };

function container(): Element {
    const el = document.createElement('mjx-container');
    document.body.appendChild(el);
    return el;
}

function installMathJax(items: FakeItem[], macros?: Record<string, unknown>) {
    (window as unknown as { MathJax: unknown }).MathJax = {
        startup: { document: { math: items } },
        ...(macros ? { config: { tex: { macros } } } : { config: {} }),
    };
}

beforeAll(async () => {
    await import('./mathjaxBridge');
});

beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-mathpaste-macros');
});

afterEach(() => {
    delete (window as unknown as { MathJax?: unknown }).MathJax;
});

describe('queryTex', () => {
    it('returns the TeX source and display flag of the matching MathItem, and removes the attribute', () => {
        const a = container();
        const b = container();
        installMathJax([
            { typesetRoot: a, math: 'a^2', display: false, inputJax: { name: 'TeX' } },
            { typesetRoot: b, math: '\\int_0^1 x\\,dx', display: true, inputJax: { name: 'TeX' } },
        ]);
        expect(queryTex(a)).toEqual({ tex: 'a^2', display: false });
        expect(a.hasAttribute('data-mathpaste-tex')).toBe(false);
        expect(queryTex(b)).toEqual({ tex: '\\int_0^1 x\\,dx', display: true });
        expect(b.hasAttribute('data-mathpaste-tex')).toBe(false);
    });

    it('works with an iterable (MathJax 3 LinkedList-like) math list', () => {
        const a = container();
        const items = [{ typesetRoot: a, math: 'x', display: false, inputJax: { name: 'TeX' } }];
        installMathJax([]);
        (window as unknown as { MathJax: { startup: { document: { math: unknown } } } }).MathJax.startup.document.math = {
            *[Symbol.iterator]() { yield* items; },
        };
        expect(queryTex(a)).toEqual({ tex: 'x', display: false });
    });

    it('MathML-input item → null', () => {
        const a = container();
        installMathJax([{ typesetRoot: a, math: '<math><mi>x</mi></math>', display: false, inputJax: { name: 'MathML' } }]);
        expect(queryTex(a)).toBeNull();
        expect(a.hasAttribute('data-mathpaste-tex')).toBe(false);
    });

    it('no MathJax on the page → null', () => {
        expect(queryTex(container())).toBeNull();
    });

    it('MathJax without startup.document → null', () => {
        (window as unknown as { MathJax: unknown }).MathJax = { config: {} };
        expect(queryTex(container())).toBeNull();
    });

    it('container not typeset by MathJax → null', () => {
        installMathJax([{ typesetRoot: container(), math: 'a', display: false, inputJax: { name: 'TeX' } }]);
        expect(queryTex(container())).toBeNull();
    });

    it('a planted attribute is removed before the query and never read', () => {
        const a = container();
        a.setAttribute('data-mathpaste-tex', JSON.stringify({ tex: 'planted', display: true }));
        expect(queryTex(a)).toBeNull();
        expect(a.hasAttribute('data-mathpaste-tex')).toBe(false);
    });

    it('a detached element (cloned selection) → null', () => {
        const a = document.createElement('mjx-container');
        installMathJax([{ typesetRoot: a, math: 'a', display: false, inputJax: { name: 'TeX' } }]);
        expect(queryTex(a)).toBeNull();
    });

    it('a broken MathJax object never throws into the caller', () => {
        const a = container();
        (window as unknown as { MathJax: unknown }).MathJax = {
            startup: { document: { get math() { throw new Error('boom'); } } },
        };
        expect(queryTex(a)).toBeNull();
    });

    it('malformed / mistyped answers parse to null', () => {
        const a = container();
        const answers = ['not json', 'null', '[]', '{"tex":5,"display":false}', '{"display":true}'];
        for (const answer of answers) {
            const spoof = (e: Event) => { if (e.target === a) a.setAttribute('data-mathpaste-tex', answer); };
            document.addEventListener('mathpaste:query', spoof, true);
            try {
                expect(queryTex(a)).toBeNull();
                expect(a.hasAttribute('data-mathpaste-tex')).toBe(false);
            } finally {
                document.removeEventListener('mathpaste:query', spoof, true);
            }
        }
    });

    it('a non-boolean display is treated as inline', () => {
        const a = container();
        const spoof = () => a.setAttribute('data-mathpaste-tex', '{"tex":"y","display":"yes"}');
        document.addEventListener('mathpaste:query', spoof, true);
        try {
            expect(queryTex(a)).toEqual({ tex: 'y', display: false });
        } finally {
            document.removeEventListener('mathpaste:query', spoof, true);
        }
    });

    it('the query event does not bubble to page listeners on the target\'s ancestors', () => {
        const a = container();
        const onBody = vi.fn();
        document.body.addEventListener('mathpaste:query', onBody);
        try {
            queryTex(a);
            expect(onBody).not.toHaveBeenCalled();
        } finally {
            document.body.removeEventListener('mathpaste:query', onBody);
        }
    });
});

describe('queryMacros', () => {
    it('returns MathJax.config.tex.macros and removes the attribute', () => {
        installMathJax([], { R: '\\mathbb{R}' });
        expect(queryMacros()).toEqual({ R: '\\mathbb{R}' });
        expect(document.documentElement.hasAttribute('data-mathpaste-macros')).toBe(false);
    });

    it('keeps array-form macros ([body, nargs])', () => {
        installMathJax([], { vecs: ['\\overset{\\rightharpoonup}{\\mathbf{#1}}', 1] });
        expect(queryMacros()).toEqual({ vecs: ['\\overset{\\rightharpoonup}{\\mathbf{#1}}', 1] });
    });

    it('MathJax without tex macros → {}', () => {
        installMathJax([]);
        expect(queryMacros()).toEqual({});
    });

    it('no MathJax → null', () => {
        expect(queryMacros()).toBeNull();
    });

    it('a planted attribute is removed before the query and never read', () => {
        document.documentElement.setAttribute('data-mathpaste-macros', '{"R":"planted"}');
        expect(queryMacros()).toBeNull();
        expect(document.documentElement.hasAttribute('data-mathpaste-macros')).toBe(false);
    });

    it('unserialisable macros (cycle) → null, no throw', () => {
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        installMathJax([], cyclic);
        expect(queryMacros()).toBeNull();
    });

    it('a non-object answer parses to null', () => {
        for (const answer of ['"str"', '[]', 'null', '{bad']) {
            const spoof = () => document.documentElement.setAttribute('data-mathpaste-macros', answer);
            document.addEventListener('mathpaste:query', spoof, true);
            try {
                expect(queryMacros()).toBeNull();
            } finally {
                document.removeEventListener('mathpaste:query', spoof, true);
            }
        }
    });
});

describe('bridge re-injection', () => {
    it('re-running the bridge module does not stack listeners', async () => {
        vi.resetModules();
        await import('./mathjaxBridge');
        const a = container();
        installMathJax([{ typesetRoot: a, math: 'z', display: false, inputJax: { name: 'TeX' } }]);
        const setAttr = vi.spyOn(a, 'setAttribute');
        expect(queryTex(a)).toEqual({ tex: 'z', display: false });
        expect(setAttr).toHaveBeenCalledTimes(1);
    });
});

describe('bridge lookup cache (R23)', () => {
    /** A stable list object (like MathJax 3's MathList) that counts full walks. */
    function countingList(items: () => FakeItem[]) {
        const list = {
            walks: 0,
            *[Symbol.iterator]() { list.walks++; yield* items(); },
        };
        (window as unknown as { MathJax: unknown }).MathJax = { startup: { document: { math: list } }, config: {} };
        return list;
    }
    const tick = () => new Promise<void>(r => setTimeout(r, 0));

    it('N queries in one copy walk the math list once', () => {
        const roots = Array.from({ length: 50 }, container);
        const list = countingList(() => roots.map((typesetRoot, i) => (
            { typesetRoot, math: `x_{${i}}`, display: false, inputJax: { name: 'TeX' } })));
        roots.forEach((r, i) => expect(queryTex(r)).toEqual({ tex: `x_{${i}}`, display: false }));
        expect(list.walks).toBe(1);
    });

    it('containers MathJax never typeset cost no extra walk in the tick the map was built', () => {
        const a = container();
        const list = countingList(() => [{ typesetRoot: a, math: 'a', display: false, inputJax: { name: 'TeX' } }]);
        const strangers = Array.from({ length: 20 }, container);
        expect(queryTex(a)).not.toBeNull();
        for (const s of strangers) expect(queryTex(s)).toBeNull();
        expect(list.walks).toBe(1);
    });

    it('equations typeset after the cache was built are found on a later copy', async () => {
        const a = container();
        const items: FakeItem[] = [{ typesetRoot: a, math: 'a', display: false, inputJax: { name: 'TeX' } }];
        const list = countingList(() => items);
        expect(queryTex(a)).toEqual({ tex: 'a', display: false });
        await tick();
        const b = container();
        items.push({ typesetRoot: b, math: 'b', display: true, inputJax: { name: 'TeX' } });
        expect(queryTex(b)).toEqual({ tex: 'b', display: true });
        expect(list.walks).toBe(2);
    });

    it('a re-rendered item (same MathItem, new TeX) answers its current source', async () => {
        const a = container();
        const item = { typesetRoot: a, math: 'old', display: false, inputJax: { name: 'TeX' } };
        countingList(() => [item]);
        expect(queryTex(a)!.tex).toBe('old');
        item.math = 'new';
        expect(queryTex(a)!.tex).toBe('new');
    });

    it('an item moved to another container is not answered for its old container', async () => {
        const a = container();
        const b = container();
        const item = { typesetRoot: a as Element, math: 'm', display: false, inputJax: { name: 'TeX' } };
        countingList(() => [item]);
        expect(queryTex(a)).not.toBeNull();
        await tick();
        item.typesetRoot = b;
        expect(queryTex(a)).toBeNull();
        expect(queryTex(b)).toEqual({ tex: 'm', display: false });
    });

    it('a replaced MathJax document (new list object) is re-read at once', () => {
        const a = container();
        countingList(() => [{ typesetRoot: a, math: 'first', display: false, inputJax: { name: 'TeX' } }]);
        expect(queryTex(a)!.tex).toBe('first');
        countingList(() => [{ typesetRoot: a, math: 'second', display: false, inputJax: { name: 'TeX' } }]);
        expect(queryTex(a)!.tex).toBe('second');
    });
});
