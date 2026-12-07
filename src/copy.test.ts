import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as harness from './testHelpers/copyHarness';
import type { CopyReport } from './renderers/types';

// copy.ts runs module-level side effects on import (reads storage, may
// register a "copy" listener) — same as background.ts/frontend.ts — so
// chrome must be stubbed before import, and each test needs a fresh module
// instance via vi.resetModules().
function mockChrome() {
    return {
        storage: {
            local: {
                get: vi.fn(() => Promise.resolve({})),
                set: vi.fn(() => Promise.resolve()),
            },
            onChanged: { addListener: vi.fn() },
        },
    };
}

async function loadCopy() {
    vi.resetModules();
    vi.stubGlobal('chrome', mockChrome());
    return import('./copy');
}

afterEach(() => {
    vi.unstubAllGlobals();
});

// ─── Fixtures ─────────────────────────────────────────────────────────────
// Mirrors domUtils.test.ts's KaTeX fixture shape: .katex-display > .katex >
// .katex-mathml > math > annotation[encoding="application/x-tex"].

/** A realistic KaTeX block with a pre-rendered MathML tree containing a distinctive marker. */
function makeKatexDisplayWithMathML(latex: string, markerText: string): HTMLElement {
    const display = document.createElement('span');
    display.className = 'katex-display';
    const katex = document.createElement('span');
    katex.className = 'katex';
    const mathmlSpan = document.createElement('span');
    mathmlSpan.className = 'katex-mathml';
    const math = document.createElement('math');
    math.innerHTML =
        `<semantics><mrow><mi>${markerText}</mi></mrow>` +
        `<annotation encoding="application/x-tex">${latex}</annotation></semantics>`;
    mathmlSpan.appendChild(math);
    katex.appendChild(mathmlSpan);
    display.appendChild(katex);
    return display;
}

/** A contrived KaTeX-shaped block with NO <math> wrapper — exercises the synthesis fallback. */
function makeKatexDisplayNoMathTag(latex: string): HTMLElement {
    const display = document.createElement('span');
    display.className = 'katex-display';
    const katex = document.createElement('span');
    katex.className = 'katex';
    const mathmlSpan = document.createElement('span');
    mathmlSpan.className = 'katex-mathml';
    const annotation = document.createElement('annotation');
    annotation.setAttribute('encoding', 'application/x-tex');
    annotation.textContent = latex;
    mathmlSpan.appendChild(annotation);
    katex.appendChild(mathmlSpan);
    display.appendChild(katex);
    return display;
}

describe('processHTMLForWord', () => {
    it('reuses the pre-rendered MathML tree when one is present, not the synthesized fallback', async () => {
        const { processHTMLForWord } = await loadCopy();
        const body = document.createElement('body');
        body.appendChild(document.createTextNode('Before '));
        body.appendChild(makeKatexDisplayWithMathML('x', 'REUSED_MARKER'));
        body.appendChild(document.createTextNode(' after'));

        const { html, replaced } = processHTMLForWord(body);

        expect(replaced).toBe(1);
        expect(html).toContain('REUSED_MARKER');
        expect(html).toContain('<math');
        expect(html).toContain('xmlns="http://www.w3.org/1998/Math/MathML"');
        expect(html).toContain('display="block"');
        expect(html).not.toContain('katex-display'); // the visual container was replaced, not kept
    });

    it('synthesizes MathML from the LaTeX source when no pre-rendered tree is present', async () => {
        const { processHTMLForWord } = await loadCopy();
        const body = document.createElement('body');
        body.appendChild(makeKatexDisplayNoMathTag('x'));

        const { html, replaced } = processHTMLForWord(body);

        expect(replaced).toBe(1);
        expect(html).not.toContain('REUSED_MARKER');
        expect(html).toContain('<mi>x</mi>');
    });

    it('sets isBlock correctly for inline KaTeX (no display attribute)', async () => {
        const { processHTMLForWord } = await loadCopy();
        const body = document.createElement('body');
        const katex = document.createElement('span');
        katex.className = 'katex';
        const mathmlSpan = document.createElement('span');
        mathmlSpan.className = 'katex-mathml';
        const math = document.createElement('math');
        math.innerHTML = '<annotation encoding="application/x-tex">x</annotation>';
        mathmlSpan.appendChild(math);
        katex.appendChild(mathmlSpan);
        body.appendChild(katex);

        const { html } = processHTMLForWord(body);
        expect(html).not.toContain('display="block"');
    });

    it('returns replaced: 0 and leaves the body untouched when there is no math', async () => {
        const { processHTMLForWord } = await loadCopy();
        const body = document.createElement('body');
        body.appendChild(document.createTextNode('just plain text'));

        const { html, text, replaced } = processHTMLForWord(body);
        expect(replaced).toBe(0);
        expect(text).toBe('just plain text');
        expect(html).toBe('just plain text');
    });
});

describe('processPlainTextForWord', () => {
    it('embeds synthesized MathML for an inline $...$ expression, preserving surrounding text', async () => {
        const { processPlainTextForWord } = await loadCopy();
        const { html, text } = processPlainTextForWord('The answer is $x^2$ today.');

        expect(html).toContain('The answer is ');
        expect(html).toContain(' today.');
        expect(html).toContain('<msup><mrow><mi>x</mi></mrow><mrow><mn>2</mn></mrow></msup>');
        expect(html).not.toContain('display="block"');
        expect(text).toContain('The answer is');
    });

    it('marks a $$...$$ block expression as display="block"', async () => {
        const { processPlainTextForWord } = await loadCopy();
        const { html } = processPlainTextForWord('$$x+1$$');
        expect(html).toContain('display="block"');
    });

    it('converts multiple expressions in the same string', async () => {
        const { processPlainTextForWord } = await loadCopy();
        const { html } = processPlainTextForWord('$a$ and $b$');
        expect(html).toContain('<mi>a</mi>');
        expect(html).toContain('<mi>b</mi>');
        expect(html).toContain(' and ');
    });
});

// Regression coverage for a real bug found via live browser testing:
// browsers frequently omit a KaTeX annotation's content from the
// clipboard's serialized HTML (it's position:absolute; clip:rect(...)
// hidden, screen-reader-only), even though sibling MathML tags survive —
// so processHTMLForWord alone finds nothing, and this live-DOM fallback,
// which reads directly from the actual page instead of the clipboard
// snapshot, is what makes the Word format work in practice.
describe('processFromLiveDOMForWord', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('returns null when there are no ranges', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();
        expect(processFromLiveDOMForWord([])).toBeNull();
    });

    it('finds a KaTeX display block intersecting the selection and reuses its MathML', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();

        const el = makeKatexDisplayWithMathML('x', 'LIVE_DOM_MARKER');
        document.body.appendChild(el);
        const range = document.createRange();
        range.selectNodeContents(document.body);

        const result = processFromLiveDOMForWord([range]);

        expect(result).not.toBeNull();
        expect(result!.html).toContain('LIVE_DOM_MARKER');
        expect(result!.html).toContain('display="block"');
    });

    it('returns null when the selection does not intersect any KaTeX container', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();

        const el = makeKatexDisplayWithMathML('x', 'MARKER');
        document.body.appendChild(el);
        const other = document.createElement('p');
        other.textContent = 'unrelated paragraph';
        document.body.appendChild(other);

        const range = document.createRange();
        range.selectNodeContents(other);

        expect(processFromLiveDOMForWord([range])).toBeNull();
    });

    it('joins multiple matched equations with a separating space', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();

        document.body.appendChild(makeKatexDisplayWithMathML('a', 'FIRST_MARKER'));
        document.body.appendChild(makeKatexDisplayWithMathML('b', 'SECOND_MARKER'));
        const range = document.createRange();
        range.selectNodeContents(document.body);

        const result = processFromLiveDOMForWord([range]);

        expect(result).not.toBeNull();
        expect(result!.html).toContain('FIRST_MARKER');
        expect(result!.html).toContain('SECOND_MARKER');
    });

    it('synthesizes MathML via latexToMathML for an approx (HTML-only) hit with no tree', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();
        const { KATEX_HTML_ONLY_FRAC } = await import('./testHelpers/katexFixtures');

        document.body.innerHTML = `<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`;
        const range = document.createRange();
        range.selectNodeContents(document.body);

        const result = processFromLiveDOMForWord([range])!;
        expect(result.html).toContain('<mfrac>');
        expect(result.html).toContain('display="block"');
    });
});

// The Markdown path pairs each cloned root with its live-page hit via the
// resolver (replaces the old patchMissingAnnotations — see resolve.test.ts).
describe('markdownFromClone', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    function cloneOfBody(): { clone: HTMLElement; ranges: Range[] } {
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const clone = document.createElement('div');
        clone.appendChild(range.cloneContents());
        return { clone, ranges: [range] };
    }

    it('uses the live TeX when the clone lost its annotation content', async () => {
        const { markdownFromClone } = await loadCopy();
        document.body.innerHTML = '<p>Before</p>';
        document.body.appendChild(makeKatexDisplayWithMathML('x^2 + 1', 'LIVE'));
        const { clone, ranges } = cloneOfBody();
        clone.querySelector('annotation')!.textContent = '';

        expect(markdownFromClone(clone, ranges)).toBe('Before\n\n$$x^2 + 1$$');
    });

    it('an equation nothing can convert contributes nothing', async () => {
        const { markdownFromClone } = await loadCopy();
        document.body.innerHTML = '<p>a <span class="katex"><span class="katex-mathml"><math>' +
            '<annotation encoding="application/x-tex"> </annotation></math></span></span> b</p>';
        const { clone, ranges } = cloneOfBody();

        expect(markdownFromClone(clone, ranges)).toBe('a  b');
    });

    it('keeps inline equations inline within surrounding prose', async () => {
        const { markdownFromClone } = await loadCopy();
        document.body.innerHTML = '<p>Let <span class="katex"><span class="katex-mathml"><math>' +
            '<annotation encoding="application/x-tex">n</annotation></math></span></span> be odd.</p>';
        const { clone, ranges } = cloneOfBody();

        expect(markdownFromClone(clone, ranges)).toBe('Let $n$ be odd.');
    });

    // ── Intentional changes vs. the pre-resolver Markdown path (ruling R11) ──
    // Each case below behaved differently before the renderer refactor; the
    // new behaviour follows pairClonedRoots / adapter semantics and is pinned
    // here on purpose.

    it('INTENTIONAL: ChatGPT-style partial selection takes block/inline from the live page ($$…$$, was $…$)', async () => {
        const { markdownFromClone } = await loadCopy();
        document.body.innerHTML = '<p>Intro</p><span class="katex"><math display="block"><semantics><mrow><mi>y</mi></mrow>' +
            '<annotation encoding="application/x-tex">\\sum_i i</annotation></semantics></math>' +
            '<span class="katex-html"><span class="base"><span class="mord">y</span></span></span></span><p>Tail</p>';
        // Range starts in the visible glyphs, after the <math>, so the clone
        // has the .katex root but neither the annotation nor math[display].
        const glyph = document.querySelector('.katex-html .mord')!.firstChild!;
        const range = document.createRange();
        range.setStart(glyph, 0);
        range.setEndAfter(document.body.lastChild!);
        const clone = document.createElement('div');
        clone.appendChild(range.cloneContents());
        expect(clone.querySelector('math')).toBeNull();

        expect(markdownFromClone(clone, [range])).toBe('$$\\sum_i i$$\n\nTail');
    });

    it('INTENTIONAL: a cloned root with no live counterpart becomes its own approx equation (was dropped)', async () => {
        const { markdownFromClone } = await loadCopy();
        const { KATEX_HTML_ONLY_FRAC } = await import('./testHelpers/katexFixtures');
        const clone = document.createElement('div');
        clone.innerHTML = `<p>See</p><span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`;

        expect(markdownFromClone(clone, [])).toBe('See\n\n$$\\frac{d}{dx}$$');
    });

    it('GUARD (R23): clone and live root counts differ → no neighbour borrowing', async () => {
        const { markdownFromClone } = await loadCopy();
        const { KATEX_HTML_ONLY_FRAC } = await import('./testHelpers/katexFixtures');
        // Two live equations, but the clone holds one annotation-less root:
        // positional pairing would hand it live equation 0 ("a"), the wrong one.
        document.body.innerHTML = '';
        document.body.append(makeKatexDisplayWithMathML('a', 'A'), makeKatexDisplayWithMathML('b', 'B'));
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const clone = document.createElement('div');
        clone.innerHTML = `<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`;

        expect(markdownFromClone(clone, [range])).toBe('$$\\frac{d}{dx}$$');
    });

    it('INTENTIONAL: mjx-container without display but containing math[display=block] is block (was inline)', async () => {
        const { markdownFromClone } = await loadCopy();
        document.body.innerHTML = '<mjx-container><math display="block">' +
            '<annotation encoding="application/x-tex">q</annotation></math></mjx-container>';
        const { clone, ranges } = cloneOfBody();

        expect(markdownFromClone(clone, ranges)).toBe('$$q$$');
    });
});

// Regression coverage for a real bug found via live browser testing against
// actual chatgpt.com: real ChatGPT skips the .katex-display wrapper and puts
// <math display="block"> directly inside .katex instead. Walking up from the
// annotation, findMathContainer correctly detected isBlock=true from that
// <math> tag, but then kept walking, hit the outer .katex span, and
// unconditionally reset isBlock back to false — block equations were wrapped
// as inline ($...$) instead of block ($$...$$).
describe('processHTML — ChatGPT-style block detection', () => {
    const wrappedFormat = (latex: string, isBlock: boolean) =>
        ({ text: isBlock ? `$$${latex}$$` : `$${latex}$`, degraded: [] });

    it('wraps a ChatGPT-style .katex > math[display="block"] equation as block', async () => {
        const { processHTML } = await loadCopy();

        const body = document.createElement('body');
        const katex = document.createElement('span');
        katex.className = 'katex';
        const math = document.createElement('math');
        math.setAttribute('display', 'block');
        const ann = document.createElement('annotation');
        ann.setAttribute('encoding', 'application/x-tex');
        ann.textContent = 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}';
        math.appendChild(ann);
        katex.appendChild(math);
        body.appendChild(katex);

        const { text, replaced } = processHTML(body, wrappedFormat);

        expect(replaced).toBe(1);
        expect(text).toBe('$$x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$$');
    });

    it('still wraps as inline when the ChatGPT-style <math> has no display attribute', async () => {
        const { processHTML } = await loadCopy();

        const body = document.createElement('body');
        const katex = document.createElement('span');
        katex.className = 'katex';
        const math = document.createElement('math');
        const ann = document.createElement('annotation');
        ann.setAttribute('encoding', 'application/x-tex');
        ann.textContent = 'x^2';
        math.appendChild(ann);
        katex.appendChild(math);
        body.appendChild(katex);

        const { text } = processHTML(body, wrappedFormat);

        expect(text).toBe('$x^2$');
    });
});

// Regression: copying a chunk of prose containing an equation was dropping
// everything except the equation — because Strategy 1 (processHTML, which
// replaces math *in place* within the cloned selection HTML, preserving
// surrounding text) only ever looked for <annotation> tags. Real
// annotation-less KaTeX (ChatGPT's HTML-only render — see
// katexHtmlToLatex.ts) always failed to find one, replaced=0 every time, so
// every mixed text+equation copy fell through to the live-DOM-only
// fallback, which by design recovers just the equations and discards
// everything else.
describe('processHTML — mixed prose + annotation-less equation', () => {
    const wrappedFormat = (latex: string, isBlock: boolean) =>
        ({ text: isBlock ? `$$${latex}$$` : `$${latex}$`, degraded: [] });

    it('preserves surrounding text and replaces only the equation, even with no annotation present', async () => {
        const { processHTML } = await loadCopy();

        const body = document.createElement('body');
        const p = document.createElement('p');
        p.appendChild(document.createTextNode('Before the equation, '));

        const katex = document.createElement('span');
        katex.className = 'katex';
        const katexHtml = document.createElement('span');
        katexHtml.className = 'katex-html';
        katexHtml.setAttribute('aria-hidden', 'true');
        const base = document.createElement('span');
        base.className = 'base';
        const mord = document.createElement('span');
        mord.className = 'mord mathnormal';
        mord.textContent = 'x';
        base.appendChild(mord);
        katexHtml.appendChild(base);
        katex.appendChild(katexHtml); // no .katex-mathml/<annotation> at all
        p.appendChild(katex);

        p.appendChild(document.createTextNode(' after the equation.'));
        body.appendChild(p);

        const { text, replaced } = processHTML(body, wrappedFormat);

        expect(replaced).toBe(1);
        expect(text).toBe('Before the equation, $x$ after the equation.');
    });
});

// ─── Live copy-event interception (regression) ───────────────────────────────
// Regression for the actual bug reported live: copying via ChatGPT's own
// selection worked in isolated unit tests of the pure formatting functions,
// but real-world copies (both Ctrl+C and right-click ▸ Copy) still pasted
// completely raw, unformatted text. Root cause: the "copy" listener never
// called event.preventDefault() and instead read back the clipboard
// asynchronously via navigator.clipboard.read() after the browser's own
// default copy had already run, then tried to overwrite it via
// navigator.clipboard.write() — a race against that default write (and,
// for a context-menu-triggered copy, against expiring user-activation)
// that the browser's own write could silently win, leaving the native,
// unformatted copy standing. These tests dispatch a real "copy" event
// through the actual document-level listener (not just the pure formatting
// helpers) and assert the interception is synchronous: defaultPrevented is
// true and the override lands on clipboardData before the handler returns,
// with no dependency on the async Clipboard API at all.
//
// jsdom doesn't implement DataTransfer/ClipboardEvent, so a minimal
// same-shape stand-in is used for clipboardData; the "copy" event itself is
// a plain, cancelable Event, which is all copy.ts's listener touches.
describe('copy event — live synchronous interception (regression)', () => {
    class FakeDataTransfer {
        private data = new Map<string, string>();
        setData(type: string, value: string) { this.data.set(type, value); }
        getData(type: string) { return this.data.get(type) ?? ''; }
    }

    function makeCopyEvent(dt: FakeDataTransfer) {
        const event = new Event('copy', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: dt, configurable: true });
        return event as unknown as ClipboardEvent;
    }

    function mockChromeWithFormat(formatId: string) {
        return {
            storage: {
                local: {
                    get: vi.fn((key: string) => {
                        if (key === 'mathpaste_format') return Promise.resolve({ mathpaste_format: formatId });
                        if (key === 'mathpaste_functionality_enabled') return Promise.resolve({ mathpaste_functionality_enabled: true });
                        return Promise.resolve({});
                    }),
                    set: vi.fn(() => Promise.resolve()),
                },
                onChanged: { addListener: vi.fn() },
            },
        };
    }

    // Shared harness reset: also detaches the previous load's listener, so
    // stale listeners don't pile up and double-handle later copy events.
    const resetMathpasteGlobals = harness.resetMathpasteGlobals;

    // Prior tests in this file (and this file's own generic loadCopy()) leave
    // window.__mathpasteGeneration set — initForCurrentGeneration()'s
    // generation-equality guard would then skip re-registering the listener
    // entirely, silently leaving a stale listener (wrong mocked format) from
    // an earlier test attached instead.
    beforeEach(resetMathpasteGlobals);
    afterEach(resetMathpasteGlobals);

    async function loadCopyAndWaitForListener(formatId: string) {
        const addSpy = vi.spyOn(document, 'addEventListener');
        vi.resetModules();
        vi.stubGlobal('chrome', mockChromeWithFormat(formatId));
        const mod = await import('./copy');
        // initForCurrentGeneration() is fire-and-forget at module load —
        // wait for it to actually register the listener (a few
        // chrome.storage.local.get round-trips deep).
        for (let i = 0; i < 50 && !addSpy.mock.calls.some(c => c[0] === 'copy'); i++) {
            await new Promise(r => setTimeout(r, 0));
        }
        addSpy.mockRestore();
        return mod;
    }

    it('claims a real dispatched copy event synchronously via the live-DOM fallback for a realistic leaf-to-leaf selection', async () => {
        await loadCopyAndWaitForListener('math_paste_Obsidian');

        const el = makeKatexDisplayWithMathML('x^2', 'marker');
        document.body.appendChild(el);

        // A real mouse drag starts/ends inside rendered TEXT — here, the
        // visible "marker" glyph inside <mi> — never inside the sibling
        // <annotation>, which is always visually hidden (clip-rect'd for
        // screen readers) and so is never part of what a user drags over.
        // Range.cloneContents() on a range like this reliably does NOT
        // include that hidden sibling (verified directly: cloning it in
        // isolation yields no .katex/.katex-display wrapper and no
        // <annotation> at all) — this is what real partial (and even
        // full-looking) selections of rendered KaTeX produce, and is
        // exactly the shape of the live bug report this regression guards.
        const mi = el.querySelector('mi')!;
        const textNode = mi.firstChild as Text;
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, textNode.length);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);

        const dt = new FakeDataTransfer();
        const event = makeCopyEvent(dt);

        document.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(dt.getData('text/plain')).toBe('$$x^2$$');
    });

    it('wins over a bubble-phase host-page "copy" listener that also tries to overwrite clipboardData (e.g. a site-added attribution)', async () => {
        // Regression for a live report: our own debug trace confirmed a
        // correct write with event.defaultPrevented === true, yet the
        // actual paste was still raw/unformatted. ChatGPT (like many sites)
        // very plausibly has its own "copy" listener — e.g. powering its
        // "Ask ChatGPT / Share highlighted" toolbar, or appending a "Read
        // more at ..." attribution the way many sites do on copy. A
        // bubble-phase listener on a descendant element fires *before* one
        // on document, so if it also calls clipboardData.setData(), it can
        // silently clobber our write even though preventDefault() was
        // already called. Registering in the capture phase (see
        // CAPTURE_OPTS in copy.ts) means we always see the event first.
        await loadCopyAndWaitForListener('math_paste_Obsidian');

        const el = makeKatexDisplayWithMathML('x^2', 'marker');
        document.body.appendChild(el);
        const mi = el.querySelector('mi')!;
        const textNode = mi.firstChild as Text;
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, textNode.length);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);

        // A host-page listener registered on a descendant element, in the
        // default bubble phase — exactly the shape a real site's own copy
        // customization would take.
        el.addEventListener('copy', (e) => {
            (e as ClipboardEvent).clipboardData?.setData('text/plain', 'raw unformatted text + some site attribution');
        });

        const dt = new FakeDataTransfer();
        const event = makeCopyEvent(dt);
        el.dispatchEvent(event);

        expect(dt.getData('text/plain')).toBe('$$x^2$$');
    });

    it('recovers math via the katexHtmlToLatex last resort when the live DOM has no annotation at all', async () => {
        // Reproduces the actual live bug: KaTeX rendered with output:'html'
        // only (confirmed via a real captured DOM dump — .katex contains
        // only .katex-html, no .katex-mathml/<annotation> sibling at all).
        // Neither Strategy 1 nor the annotation-based half of Strategy 1.5
        // has anything to find; only reconstructing from the visual HTML
        // (katexHtmlToLatex) can recover it.
        await loadCopyAndWaitForListener('math_paste_Obsidian');

        const display = document.createElement('span');
        display.className = 'katex-display';
        const katexEl = document.createElement('span');
        katexEl.className = 'katex';
        const katexHtml = document.createElement('span');
        katexHtml.className = 'katex-html';
        katexHtml.setAttribute('aria-hidden', 'true');
        const base = document.createElement('span');
        base.className = 'base';
        const mord = document.createElement('span');
        mord.className = 'mord mathnormal';
        mord.textContent = 'x';
        base.appendChild(mord);
        katexHtml.appendChild(base);
        katexEl.appendChild(katexHtml); // no .katex-mathml sibling — the whole point
        display.appendChild(katexEl);
        document.body.appendChild(display);

        const range = document.createRange();
        range.setStart(mord.firstChild as Text, 0);
        range.setEnd(mord.firstChild as Text, 1);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);

        const dt = new FakeDataTransfer();
        const event = makeCopyEvent(dt);
        document.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(dt.getData('text/plain')).toBe('$$x$$');
    });

    it('leaves the copy event unmodified (defaultPrevented stays false) when nothing matches', async () => {
        await loadCopyAndWaitForListener('math_paste_Obsidian');

        document.body.appendChild(document.createElement('p'));

        const dt = new FakeDataTransfer();
        dt.setData('text/html', '<p>plain text, no math here</p>');
        const event = makeCopyEvent(dt);

        document.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
    });
});

// ─── Copy report (mathpaste:copy-report) ────────────────────────────────────
// Every copy that finds math dispatches a CopyReport on window after the
// clipboard is written (or after deciding to fail open). No math at all, or
// format "None", dispatches nothing.
describe('copy report', () => {
    let reports: CopyReport[] = [];
    const onReport = (e: Event) => reports.push((e as CustomEvent<CopyReport>).detail);

    beforeEach(() => {
        reports = [];
        window.addEventListener('mathpaste:copy-report', onReport);
    });
    afterEach(() => {
        window.removeEventListener('mathpaste:copy-report', onReport);
        vi.restoreAllMocks();
        harness.resetMathpasteGlobals();
    });

    const ann = (tex: string, display?: string) =>
        `<span class="katex-mathml"><math${display ? ` display="${display}"` : ''}><semantics><mrow><mi>HIDDEN</mi></mrow>` +
        `<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>`;
    const katexInline = (tex: string) =>
        `<span class="katex">${ann(tex)}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord">v</span></span></span></span>`;
    /** A KaTeX root nothing can convert: empty annotation, empty visual layer. */
    const unconvertible = `<span class="katex">${ann('')}<span class="katex-html" aria-hidden="true"></span></span>`;

    /** Loads copy.ts, puts `html` in the body, optionally fails extraction for roots matching `failSelector`, copies all. */
    async function copy(formatId: string, html: string, failSelector?: string) {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener(formatId);
        if (failSelector) {
            const { katexAdapter } = await import('./renderers/adapters/katex');
            const real = katexAdapter.extract;
            vi.spyOn(katexAdapter, 'extract').mockImplementation(root =>
                root.matches(failSelector) ? null : real(root));
        }
        document.body.innerHTML = html;
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        const dt = new harness.FakeDataTransfer();
        const event = harness.makeCopyEvent(dt);
        document.dispatchEvent(event);
        sel.removeAllRanges();
        return { plain: dt.getData('text/plain'), html: dt.getData('text/html'), prevented: event.defaultPrevented };
    }

    it('no math at all: native copy stands and no report is dispatched', async () => {
        const out = await copy('math_paste_LaTex', '<p>just prose</p>');
        expect(out.prevented).toBe(false);
        expect(reports).toEqual([]);
    });

    it('no math at all (Word): native copy stands and no report is dispatched', async () => {
        const out = await copy('math_paste_Word', '<p>just prose</p>');
        expect(out.prevented).toBe(false);
        expect(reports).toEqual([]);
    });

    // Ruling R12: Markdown still converts prose-only selections (existing
    // feature) but, with no math, dispatches no report.
    it('no math at all (Markdown): prose is still converted, no report is dispatched', async () => {
        const out = await copy('math_paste_Markdown', '<p>just <strong>bold</strong> prose</p>');
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('just **bold** prose');
        expect(reports).toEqual([]);
    });

    it('the only root cannot be extracted: fails open, reports it unconverted', async () => {
        const out = await copy('math_paste_LaTex', `<p>a ${unconvertible} b</p>`);
        expect(out.prevented).toBe(false);
        expect(out.plain).toBe('');
        expect(reports).toEqual([
            { formatId: 'math_paste_LaTex', total: 1, exact: 0, approx: 0, unconverted: 1, notes: [] },
        ]);
    });

    for (const formatId of ['math_paste_Word', 'math_paste_AsciiMath']) {
        it(`the only root cannot be extracted (${formatId}): fails open, reports it unconverted`, async () => {
            const out = await copy(formatId, `<p>a ${unconvertible} b</p>`);
            expect(out.prevented).toBe(false);
            expect(reports).toEqual([
                { formatId, total: 1, exact: 0, approx: 0, unconverted: 1, notes: [] },
            ]);
        });
    }

    // Ruling R14: Markdown is also a prose conversion — when the clone holds
    // roots and none convert, it still writes the (R10-stripped) prose
    // Markdown and reports them unconverted.
    it('Markdown, clone has roots but none convert: writes stripped prose Markdown and reports', async () => {
        const bad = `<span class="katex fail">${ann('b')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord">SHOWN</span></span></span></span>`;
        const out = await copy('math_paste_Markdown', `<p>a <strong>b</strong> ${bad} c</p>`, '.fail');
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('a **b** SHOWN c');
        expect(reports).toEqual([
            { formatId: 'math_paste_Markdown', total: 1, exact: 0, approx: 0, unconverted: 1, notes: [] },
        ]);
    });

    it('Markdown, glyph-only clone and no live root converts: fails open and reports', async () => {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_Markdown');
        const { katexAdapter } = await import('./renderers/adapters/katex');
        vi.spyOn(katexAdapter, 'extract').mockReturnValue(null);
        document.body.innerHTML = katexInline('x');
        // Range inside the visible glyph: the clone holds text only, no root.
        const glyph = document.querySelector('.katex-html .mord')!.firstChild as Text;
        const range = document.createRange();
        range.setStart(glyph, 0);
        range.setEnd(glyph, 1);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        const dt = new harness.FakeDataTransfer();
        const event = harness.makeCopyEvent(dt);
        document.dispatchEvent(event);
        sel.removeAllRanges();

        expect(event.defaultPrevented).toBe(false);
        expect(reports).toEqual([
            { formatId: 'math_paste_Markdown', total: 1, exact: 0, approx: 0, unconverted: 1, notes: [] },
        ]);
    });

    it('one exact KaTeX equation as LaTeX reports {total:1, exact:1}', async () => {
        const out = await copy('math_paste_LaTex', katexInline('x^2'));
        expect(out.prevented).toBe(true);
        expect(out.plain).toBe('x^2');
        expect(reports).toEqual([
            { formatId: 'math_paste_LaTex', total: 1, exact: 1, approx: 0, unconverted: 0, notes: [] },
        ]);
    });

    it('dispatches exactly once, after the clipboard is written', async () => {
        let plainAtDispatch: string | null = null;
        const dtSpy = vi.spyOn(harness.FakeDataTransfer.prototype, 'setData');
        window.addEventListener('mathpaste:copy-report', () => {
            plainAtDispatch = dtSpy.mock.calls.filter(c => c[0] === 'text/plain').map(c => c[1]).join('|');
        }, { once: true });
        await copy('math_paste_Obsidian', katexInline('y'));
        expect(reports).toHaveLength(1);
        expect(plainAtDispatch).toBe('$y$');
    });

    it('Typst copies of exact KaTeX equations convert and are reported exact', async () => {
        const out = await copy('math_paste_Typst', katexInline('\\frac{a}{b}') + katexInline('\\alpha'));
        expect(out.plain).toBe('$frac(a, b)$$alpha$');
        expect(reports).toEqual([{
            formatId: 'math_paste_Typst', total: 2, exact: 2, approx: 0, unconverted: 0, notes: [],
        }]);
    });

    it('Typst reports what its converter could not express', async () => {
        const out = await copy('math_paste_Typst', katexInline('\\tag{1} x'));
        expect(out.plain).toBe('$x$');
        expect(reports).toEqual([{
            formatId: 'math_paste_Typst', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['uses unsupported `\\tag`'],
        }]);
    });

    // A standard command AsciiMath has no rendering for (Task 15: a
    // non-standard one like `\foo` is also flagged site-specific, below).
    it('AsciiMath reports commands its converter drops', async () => {
        const out = await copy('math_paste_AsciiMath', katexInline('\\mathfrak{x}+1'));
        expect(out.plain).toBe('(x)+1');
        expect(reports).toEqual([{
            formatId: 'math_paste_AsciiMath', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['uses unsupported `\\mathfrak`'],
        }]);
    });

    it('a non-standard command is reported site-specific as well as dropped', async () => {
        const out = await copy('math_paste_AsciiMath', katexInline('\\foo{x}+1'));
        expect(out.plain).toBe('(x)+1');
        expect(reports).toEqual([{
            formatId: 'math_paste_AsciiMath', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['uses site-specific `\\foo`', 'uses unsupported `\\foo`'],
        }]);
    });

    it('an HTML-only (reconstructed) equation is reported approx with its adapter note', async () => {
        const { KATEX_HTML_ONLY_FRAC } = await import('./testHelpers/katexFixtures');
        await copy('math_paste_LaTex', `<span class="katex-display">${KATEX_HTML_ONLY_FRAC}</span>`);
        expect(reports).toEqual([{
            formatId: 'math_paste_LaTex', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['reconstructed from rendered layout'],
        }]);
    });

    it('Word with the page MathML tree is exact', async () => {
        await copy('math_paste_Word', katexInline('\\mathbb{R}'));
        expect(reports).toEqual([
            { formatId: 'math_paste_Word', total: 1, exact: 1, approx: 0, unconverted: 0, notes: [] },
        ]);
    });

    it('Word synthesizing MathML reports what latexToMathML degraded', async () => {
        await copy('math_paste_Word',
            '<span class="katex"><span class="katex-mathml"><annotation encoding="application/x-tex">\\mathbb{R}</annotation></span></span>');
        expect(reports).toEqual([{
            formatId: 'math_paste_Word', total: 1, exact: 0, approx: 1, unconverted: 0,
            notes: ['uses unsupported `\\mathbb`'],
        }]);
    });

    it('plain-text LaTeX delimiters are reported (no rendered math)', async () => {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_MathJax');
        const textNode = document.createTextNode('Area $\\pi r^2$ and $$E$$');
        document.body.appendChild(textNode);
        const range = document.createRange();
        range.selectNodeContents(textNode);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        // Strategy 2 only runs when the cloned HTML is empty — model a text
        // selection whose clone serializes to nothing.
        vi.spyOn(Range.prototype, 'cloneContents').mockReturnValue(document.createDocumentFragment());
        const dt = new harness.FakeDataTransfer();
        document.dispatchEvent(harness.makeCopyEvent(dt));
        sel.removeAllRanges();

        expect(dt.getData('text/plain')).toBe('Area \\(\\pi r^2\\) and \\[E\\]');
        expect(reports).toEqual([
            { formatId: 'math_paste_MathJax', total: 2, exact: 2, approx: 0, unconverted: 0, notes: [] },
        ]);
    });

    it('format "None" dispatches nothing', async () => {
        const out = await copy('math_paste_None', katexInline('x'));
        expect(out.prevented).toBe(false);
        expect(reports).toEqual([]);
    });

    it('conversion off dispatches nothing', async () => {
        harness.resetMathpasteGlobals();
        vi.resetModules();
        const chromeMock = harness.mockChromeWithFormat('math_paste_LaTex');
        chromeMock.storage.local.get = vi.fn((key: string) => Promise.resolve(
            key === 'mathpaste_format' ? { mathpaste_format: 'math_paste_LaTex' }
                : key === 'mathpaste_functionality_enabled' ? { mathpaste_functionality_enabled: false } : {}));
        vi.stubGlobal('chrome', chromeMock);
        await import('./copy');
        for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));

        document.body.innerHTML = katexInline('x');
        const range = document.createRange();
        range.selectNodeContents(document.body);
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(range);
        const event = harness.makeCopyEvent(new harness.FakeDataTransfer());
        document.dispatchEvent(event);
        window.getSelection()!.removeAllRanges();

        expect(event.defaultPrevented).toBe(false);
        expect(reports).toEqual([]);
    });

    // Mixed selection (ruling R10): an unconverted root keeps its visible
    // clone content but loses the adapter's hidden duplicate nodes
    // (`.katex-mathml` for KaTeX), and is counted unconverted.
    describe('mixed selection with an unconverted root', () => {
        const mixed = `<p>A ${katexInline('a')} B ` +
            `<span class="katex fail">${ann('b')}<span class="katex-html" aria-hidden="true"><span class="base"><span class="mord">SHOWN</span></span></span></span> C</p>`;

        it('LaTeX: converts the good root, keeps the bad root as shown, reports both', async () => {
            const out = await copy('math_paste_LaTex', mixed, '.fail');
            expect(out.prevented).toBe(true);
            expect(out.plain).toBe('A a B SHOWN C');
            expect(out.html).not.toContain('HIDDEN');
            expect(reports).toEqual([
                { formatId: 'math_paste_LaTex', total: 2, exact: 1, approx: 0, unconverted: 1, notes: [] },
            ]);
        });

        it('Markdown: same rule', async () => {
            const out = await copy('math_paste_Markdown', mixed, '.fail');
            expect(out.prevented).toBe(true);
            expect(out.plain).toBe('A $a$ B SHOWN C');
            expect(reports).toEqual([
                { formatId: 'math_paste_Markdown', total: 2, exact: 1, approx: 0, unconverted: 1, notes: [] },
            ]);
        });

        it('Word: same rule', async () => {
            const out = await copy('math_paste_Word', mixed, '.fail');
            expect(out.prevented).toBe(true);
            expect(out.plain).toContain('SHOWN');
            expect(out.plain).not.toContain('HIDDENSHOWN');
            expect(reports).toEqual([
                { formatId: 'math_paste_Word', total: 2, exact: 1, approx: 0, unconverted: 1, notes: [] },
            ]);
        });

        it('never touches the live page', async () => {
            await copy('math_paste_LaTex', mixed, '.fail');
            expect(document.querySelectorAll('.katex-mathml')).toHaveLength(2);
        });
    });

    it('live-DOM fallback reports unconverted live roots alongside converted ones', async () => {
        // Selection starts inside the visible glyphs, so the clone holds no
        // converted root; the live fallback finds one good and one bad root.
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_LaTex');
        const { katexAdapter } = await import('./renderers/adapters/katex');
        const real = katexAdapter.extract;
        vi.spyOn(katexAdapter, 'extract').mockImplementation(root => root.matches('.fail') ? null : real(root));
        document.body.innerHTML = katexInline('g') + `<span class="katex fail">${ann('b')}</span>`;
        const glyph = document.querySelector('.katex-html .mord')!.firstChild as Text;
        const range = document.createRange();
        range.setStart(glyph, 0);
        range.setEnd(glyph, 1);
        // Extend over the second root via a second range on the live page.
        const range2 = document.createRange();
        range2.selectNode(document.querySelector('.fail')!);
        // jsdom keeps one range per selection, so emulate a 2-range selection.
        vi.spyOn(window, 'getSelection').mockReturnValue({
            rangeCount: 2,
            getRangeAt: (i: number) => [range, range2][i],
            toString: () => '',
        } as unknown as Selection);
        vi.spyOn(Range.prototype, 'cloneContents').mockImplementation(() => {
            const frag = document.createDocumentFragment();
            frag.appendChild(document.createTextNode('v'));
            return frag;
        });
        const dt = new harness.FakeDataTransfer();
        const event = harness.makeCopyEvent(dt);
        document.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(dt.getData('text/plain')).toBe('g');
        expect(reports).toEqual([
            { formatId: 'math_paste_LaTex', total: 2, exact: 1, approx: 0, unconverted: 1, notes: [] },
        ]);
    });

    function copyPlainText(text: string) {
        document.body.appendChild(document.createTextNode(text));
        const range = document.createRange();
        range.selectNodeContents(document.body);
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(range);
        vi.spyOn(Range.prototype, 'cloneContents').mockReturnValue(document.createDocumentFragment());
        const dt = new harness.FakeDataTransfer();
        document.dispatchEvent(harness.makeCopyEvent(dt));
        window.getSelection()!.removeAllRanges();
        return dt.getData('text/plain');
    }

    // Carried bug from Task 5: the inline pass used to re-match the block
    // output (`$$x$$` → `$ x $` → `$x$`). All delimiters now convert in one pass.
    it('plain-text Typst block stays a block and counts once', async () => {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_Typst');
        expect(copyPlainText('$$x$$')).toBe('$ x $');
        expect(reports).toEqual([{
            formatId: 'math_paste_Typst', total: 1, exact: 1, approx: 0, unconverted: 0, notes: [],
        }]);
    });

    it('plain-text Typst: mixed block and inline delimiters convert in one pass', async () => {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_Typst');
        const plain = copyPlainText('Let $a_1$ and $$\\frac{a}{b}$$ then \\(\\alpha\\) or \\[x^{ab}\\] and \\(\\foo\\).');
        expect(plain).toBe('Let $a_1$ and $ frac(a, b) $ then $alpha$ or $ x^(a b) $ and $"foo"$.');
        expect(reports).toEqual([{
            formatId: 'math_paste_Typst', total: 5, exact: 4, approx: 1, unconverted: 0,
            notes: ['uses unsupported `\\foo`'],
        }]);
    });

    it('plain-text MathJax output is not re-scanned either', async () => {
        harness.resetMathpasteGlobals();
        await harness.loadCopyAndWaitForListener('math_paste_MathJax');
        expect(copyPlainText('$$a$$ $b$ \\[c\\] \\(d\\)')).toBe('\\[a\\] \\(b\\) \\[c\\] \\(d\\)');
        expect(reports).toEqual([
            { formatId: 'math_paste_MathJax', total: 4, exact: 4, approx: 0, unconverted: 0, notes: [] },
        ]);
    });
});

describe('report entries from the pipeline helpers', () => {
    const fmt = (latex: string, isBlock: boolean) => ({ text: isBlock ? `[${latex}]` : latex, degraded: latex === 'bad' ? ['\\bad'] : [] });

    it('processHTML returns one entry per root with the format degradation', async () => {
        const { processHTML } = await loadCopy();
        const { makeKatexInline } = await import('./testHelpers/katexFixtures');
        const body = document.createElement('div');
        body.append(makeKatexInline('ok'), ' ', makeKatexInline('bad'));
        const { text, results } = processHTML(body, fmt);
        expect(text).toBe('ok bad');
        expect(results.map(r => [r.hit?.fidelity, r.degraded])).toEqual([['exact', []], ['exact', ['\\bad']]]);
    });

    it('processHTML strips the hidden duplicate of an unconverted root but keeps its visible content', async () => {
        const { processHTML } = await loadCopy();
        const body = document.createElement('div');
        body.innerHTML = '<span class="katex"><span class="katex-mathml"><math><mi>HIDDEN</mi>' +
            '<annotation encoding="application/x-tex"></annotation></math></span><span class="katex-html"></span></span>' +
            '<span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">y</annotation></math></span></span>';
        const before = body.innerHTML;
        const { text, replaced, results } = processHTML(body, fmt);
        expect(replaced).toBe(1);
        expect(text).toBe('y');
        expect(results.map(r => r.hit === null)).toEqual([true, false]);
        expect(body.innerHTML).toBe(before); // input untouched (works on a clone)
    });

    it('processPlainTextForWord reports latexToMathML degradation per equation', async () => {
        const { processPlainTextForWord } = await loadCopy();
        const { results } = processPlainTextForWord('$\\mathbb{R}$ and $x$');
        expect(results).toEqual([
            { hit: { fidelity: 'exact', notes: [] }, degraded: ['\\mathbb'] },
            { hit: { fidelity: 'exact', notes: [] }, degraded: [] },
        ]);
    });

    it('processFromLiveDOMForWord reports a page MathML tree as nothing degraded', async () => {
        const { processFromLiveDOMForWord } = await loadCopy();
        document.body.innerHTML = '';
        document.body.appendChild(makeKatexDisplayWithMathML('\\mathbb{R}', 'M'));
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const result = processFromLiveDOMForWord([range])!;
        expect(result.results).toHaveLength(1);
        expect(result.results[0].hit?.mathml).toBeDefined();
        expect(result.results[0].degraded).toEqual([]);
    });
});
