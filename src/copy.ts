import { htmlToMarkdown } from './markdownUtils';
import { latexToMathMLReport } from './latexToMathML';
import { latexToAsciiMath } from './latexToAsciiMath';
import { latexToTypst } from './latexToTypst';
import { trimLatex } from './trimLatex';
import { plainTextOf } from './plainText';
import { applyLayout, cloneWithLayout } from './layout';
import { buildCopyReport, dispatchCopyReport, WORD_FORMAT_ID } from './copyReport';
import {
    findRoots, intersectingRoots, extractHit, pairClonedRoots, createHitFinalizer, DEFINITION_ONLY,
    type HitFinalizer,
} from './renderers/resolve';
import { ADAPTERS } from './renderers/registry';
import type { FormatFn, FormatOutput, MathHit, ReportEntry, ReportedHit, RootMatch } from './renderers/types';
import { getStoredFormat, getStoredFunctionalityEnabled, getStoredGeneration, onFormatChange, onFunctionalityEnabledChange } from './state';

// Use window to persist state across repeated content-script injections.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const win = window as any;

// Registering the "copy" listener in the CAPTURE phase (top-down, document
// first) instead of the default bubble phase means it always runs before
// any listener the host page itself registered on a descendant element —
// e.g. ChatGPT very likely has its own "copy" listener powering its "Ask
// ChatGPT / Share highlighted" selection toolbar. A bubble-phase listener
// on an inner element fires *before* one on document, and if that
// listener also calls clipboardData.setData() (common — sites append a
// "Read more at ..." attribution on copy this way), it can silently
// clobber whatever we already wrote. Capture phase avoids the ordering
// question entirely: we see the event first.
const CAPTURE_OPTS = { capture: true };

// Re-initializes whenever the extension's generation changes (see state.ts:
// a fresh install, update, chrome update, or dev reload) — not merely on
// this script's first-ever injection into the page. A plain one-time flag
// can't tell those apart, since `window` survives an update even though the
// old script's extension context doesn't; without this, a tab that already
// had MathPaste running before an update would keep listening via a stale
// reference and never pick up anything again until manually refreshed.
initForCurrentGeneration();

async function initForCurrentGeneration() {
    const generation = await getStoredGeneration();
    if (win.__mathpasteGeneration === generation) return;
    win.__mathpasteGeneration = generation;

    // Format functions are forward-declared — safe because content scripts compile as IIFE (hoisted).
    win.__mathpasteOptionToFunction = {
        "math_paste_Obsidian":  wrappedFormat,
        "math_paste_LaTex":     latexFormat,
        "math_paste_MathJax":   mathjaxFormat,
        "math_paste_Typst":     typstFormat,
        "math_paste_MediaWiki": mediawikiFormat,
        "math_paste_AsciiMath": asciimathFormat,
        "math_paste_None":      null,
    };

    // Drop whatever listener the previous generation registered, if any —
    // that reference is still valid to remove even though the extension
    // context it closed over is now invalidated. Try both capture and
    // bubble phase since an older script version may have registered
    // without CAPTURE_OPTS (removeEventListener silently no-ops on a
    // capture-flag mismatch, so this covers either case).
    if (typeof win.__mathpasteListener === "function") {
        document.removeEventListener("copy", win.__mathpasteListener, CAPTURE_OPTS);
        document.removeEventListener("copy", win.__mathpasteListener);
    }

    win.__mathpasteCurrentFormat = await getStoredFormat();
    win.__mathpasteIsActive = await getStoredFunctionalityEnabled();
    // A single stable listener that always reads the current format from
    // win.__mathpasteCurrentFormat — no need to recreate it on every change.
    win.__mathpasteListener = (event: ClipboardEvent) => setUpMathPaste(event, win.__mathpasteCurrentFormat);
    if (win.__mathpasteIsActive) {
        document.addEventListener("copy", win.__mathpasteListener, CAPTURE_OPTS);
    }

    // Cross-tab state (see state.ts) — the selected format and the
    // functionality toggle are shared via chrome.storage.local, so every tab
    // converges on the same behaviour instead of only the tab that was
    // active when changed.
    onFormatChange((formatId) => { win.__mathpasteCurrentFormat = formatId; });
    onFunctionalityEnabledChange((enabled) => {
        win.__mathpasteIsActive = enabled;
        document.removeEventListener("copy", win.__mathpasteListener, CAPTURE_OPTS);
        if (enabled) document.addEventListener("copy", win.__mathpasteListener, CAPTURE_OPTS);
    });
}

// ─── Format functions ───────────────────────────────────────────────────────
// Each returns the formatted text plus anything its output conversion had to
// drop or degrade (see FormatOutput) — that equation is then reported approx.

function exactText(text: string): FormatOutput {
    return { text, degraded: [] };
}

function wrappedFormat(latex: string, isBlock: boolean): FormatOutput {
    return exactText(isBlock ? `$$${latex}$$` : `$${latex}$`);
}

// LaTeX and AsciiMath ignore display mode, so they take only the source
// (still a FormatFn: a function may declare fewer parameters).
function latexFormat(latex: string): FormatOutput {
    return exactText(latex);
}

function mathjaxFormat(latex: string, isBlock: boolean): FormatOutput {
    return exactText(isBlock ? `\\[${latex}\\]` : `\\(${latex}\\)`);
}

function typstFormat(latex: string, isBlock: boolean): FormatOutput {
    const { text, degraded } = latexToTypst(latex);
    // Typst display math requires surrounding spaces: $ expr $
    return { text: isBlock ? `$ ${text} $` : `$${text}$`, degraded };
}

function mediawikiFormat(latex: string, isBlock: boolean): FormatOutput {
    return exactText(isBlock
        ? `<math display="block">${latex}</math>`
        : `<math>${latex}</math>`);
}

function asciimathFormat(latex: string): FormatOutput {
    return latexToAsciiMath(latex);
}

function markdownFormat(latex: string, isBlock: boolean): FormatOutput {
    return exactText(isBlock ? `\n\n$$${latex}$$\n\n` : `$${latex}$`);
}

// ─── Shared equation helpers ────────────────────────────────────────────────

/** Replaces `hit.root` with `replacement` and removes its companion nodes. */
/**
 * Removes what the page itself marks as excluded from copying. Google AI Mode
 * tags a hidden duplicate of each citation chip `data-ignore-copy="true"`;
 * its own copy handler drops it, ours used to paste the chip twice (live,
 * 2026-12-08). Only ever called on the private clone.
 */
function dropIgnoredForCopy(clone: HTMLElement) {
    for (const el of Array.from(clone.querySelectorAll('[data-ignore-copy="true"]'))) el.remove();
}

function replaceHit(hit: MathHit, replacement: Node) {
    hit.root.parentNode?.replaceChild(replacement, hit.root);
    removeCompanions(hit);
}

function removeCompanions(hit: MathHit) {
    for (const c of hit.companions) c.parentNode?.removeChild(c);
}

/**
 * An equation root nothing could convert, inside a private clone: drop its
 * companions and the adapter's hidden duplicate nodes (`duplicateSelector`)
 * so the native text isn't doubled, and keep the rest as shown. Only ever
 * called on cloned nodes, never the live page.
 */
function stripUnconverted(m: RootMatch) {
    for (const c of m.companions) c.parentNode?.removeChild(c);
    const dup = m.adapter.duplicateSelector;
    if (!dup) return;
    for (const el of Array.from(m.root.querySelectorAll(dup))) el.parentNode?.removeChild(el);
}

/**
 * A definition-only equation (e.g. LibreTexts' hidden `\newcommand` block),
 * inside a private clone: removed with its companions, so it appears in
 * neither the output nor the report.
 */
function dropDefinitionOnly(m: RootMatch) {
    for (const node of [m.root, ...m.companions]) node.parentNode?.removeChild(node);
}

const unconverted = (): ReportEntry => ({ hit: null, degraded: [] });

/**
 * Runs one equation's conversion step (finalize, format, MathML build). A
 * throw — e.g. a converter overflowing the stack on pathological nesting —
 * fails that equation only: null, which every caller counts as unconverted
 * (handled and reported like any unconverted equation), never the copy.
 */
function guarded<T>(step: () => T): T | null {
    try {
        return step();
    } catch (err) {
        console.warn('MathPaste: an equation failed to convert', err);
        return null;
    }
}

// Every hit passes through one HitFinalizer per copy before it is formatted
// (site macros expanded, unresolvable commands flagged, definition-only
// equations dropped — see createHitFinalizer). The copy handlers create it
// once and hand it to every strategy they try, so the page's macro table is
// read at most once per copy; the exported helpers default to a fresh one.

/** Plain-text delimiters carry the author's own source: exact, no caveats. */
const PLAIN_TEXT_SOURCE: ReportedHit = { fidelity: 'exact', notes: [] };

/**
 * Live-page hits for every equation root intersecting `ranges`, in document
 * order; null where the adapter extracted nothing (kept, so they can be
 * reported as unconverted and so pairing stays index-aligned).
 */
function liveEntriesFor(ranges: Range[]): (MathHit | null)[] {
    return ranges.length > 0 ? intersectingRoots(ranges).map(extractHit) : [];
}

/**
 * Formats every converted live hit, joined by newline — the fallback when the
 * cloned selection carries no usable math. Surrounding non-math text is not
 * preserved. `text` is null when nothing converted.
 */
function formatLiveEntries(
    entries: (MathHit | null)[], formatFn: FormatFn, finalize: HitFinalizer,
): { text: string | null; results: ReportEntry[] } {
    const texts: string[] = [];
    const results: ReportEntry[] = [];
    for (const raw of entries) {
        const hit = guarded(() => finalize(raw));
        if (hit === DEFINITION_ONLY) continue;
        const out = hit && guarded(() => formatFn(hit.latex, hit.isBlock));
        if (!hit || !out) {
            results.push(unconverted());
            continue;
        }
        texts.push(out.text);
        results.push({ hit, degraded: out.degraded });
    }
    return { text: texts.length > 0 ? texts.join('\n') : null, results };
}

/**
 * Dispatches the copy report for `results` — unless there were no equation
 * roots at all, in which case nothing is reported (no math, no news).
 */
function reportCopy(formatId: string, results: ReportEntry[]) {
    if (results.length === 0) return;
    dispatchCopyReport(buildCopyReport(formatId, results));
}

// ─── Markdown pipeline ──────────────────────────────────────────────────────

const MARKDOWN_FORMAT_ID = 'math_paste_Markdown';

function setUpMarkdownPaste(event: ClipboardEvent) {
    // Snapshot selection synchronously — the live ranges are needed again to
    // pair cloned equations with their live-page counterparts.
    const sel = window.getSelection();
    const selRanges = sel
        ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange())
        : [];

    // See the comment in setUpMathPaste: ClipboardEvent.clipboardData starts
    // empty on a "copy" event, so the selection HTML has to be built
    // ourselves from the live Range(s) rather than read back from the event.
    const container = document.createElement('div');
    for (const range of selRanges) container.appendChild(cloneWithLayout(range));

    // A tight (or even a full-looking) selection of rendered math commonly
    // clones NO equation root at all — its wrapper never gets included, only
    // the raw visible glyph text (see the comment in setUpMathPaste on why).
    // Pairing can only fill in a root that's actually present in the clone,
    // so when there isn't one, fall back to pure live-DOM equation
    // extraction — surrounding non-math text isn't preserved in this path,
    // same tradeoff the other formats already accept in their own live-DOM
    // fallback.
    const finalize = createHitFinalizer();
    const roots = findRoots(container);
    if (roots.length === 0 && selRanges.length > 0) {
        const live = formatLiveEntries(liveEntriesFor(selRanges), markdownFormat, finalize);
        if (live.text !== null) {
            if (setClipboardText(event, live.text.trim().replace(/\n{3,}/g, '\n\n'))) {
                reportCopy(MARKDOWN_FORMAT_ID, live.results);
            }
            return;
        }
        if (live.results.length > 0) {
            // Glyph-only clone and no live equation converted: there is no
            // structure to convert, so fail open, but say so.
            reportCopy(MARKDOWN_FORMAT_ID, live.results);
            return;
        }
    }

    if (!container.innerHTML) return;

    // Markdown is also a prose conversion, so it is written even when no
    // equation in the clone converted: unconverted roots keep their visible
    // content (stripUnconverted) and are reported (ruling R14). With no roots
    // at all the prose is still converted, with no report (ruling R12).
    const md = markdownFromCloneWithReport(container, selRanges, finalize, roots);
    if (setClipboardText(event, md.text)) reportCopy(MARKDOWN_FORMAT_ID, md.results);
}

/**
 * Markdown for a cloned selection. A clone frequently loses an equation's
 * source (see the KaTeX adapter), so each cloned root is paired positionally
 * with the live-page hit for the same equation (pairClonedRoots). Companions
 * of converted roots are dropped so they aren't emitted as text; a root that
 * yields nothing keeps its visible content, minus the adapter's hidden
 * duplicates. Mutates `container` (a private clone).
 */
export function markdownFromClone(container: HTMLElement, ranges: Range[], finalize?: HitFinalizer): string {
    return markdownFromCloneWithReport(container, ranges, finalize).text;
}

/**
 * markdownFromClone plus one report entry per cloned root, in document order.
 * `roots` may pass `findRoots(container)` when the caller already has it.
 */
export function markdownFromCloneWithReport(
    container: HTMLElement, ranges: Range[], finalize: HitFinalizer = createHitFinalizer(),
    roots: readonly RootMatch[] = findRoots(container),
): { text: string; results: ReportEntry[] } {
    // Unfiltered (nulls kept) — pairClonedRoots pairs by index.
    const paired = pairClonedRoots(container, () => liveEntriesFor(ranges), ADAPTERS, roots);
    const final = new Map<Element, MathHit>();

    const results: ReportEntry[] = [];
    for (const m of roots) {
        const hit = guarded(() => finalize(paired.get(m.root) ?? null));
        if (hit === DEFINITION_ONLY) {
            dropDefinitionOnly(m);
            continue;
        }
        if (!hit) {
            stripUnconverted(m);
            results.push(unconverted());
            continue;
        }
        final.set(m.root, hit);
        removeCompanions(hit);
        results.push({ hit, degraded: [] });
    }

    applyLayout(container, el => final.has(el));
    const text = htmlToMarkdown(container, el => final.get(el)).trim().replace(/\n{3,}/g, '\n\n');
    return { text, results };
}

// ─── Word pipeline ──────────────────────────────────────────────────────────
// Unlike every other format, Word needs real MathML *elements* embedded in
// the HTML clipboard payload — not an escaped text string — since Word's
// paste handler recognizes embedded MathML and converts it into a native,
// editable equation object automatically. When a renderer ships its own
// semantic MathML tree (an adapter's `hit.mathml`), reusing that directly is
// more reliable than re-deriving math structure from the LaTeX source
// ourselves, so it's the primary path; latexToMathML.ts is the fallback for
// equations with no trustworthy tree and for plain-text sources (e.g.
// Copilot).
//
// Strategy 1.5 (live DOM) turns out to matter *far* more here than for the
// other formats: browsers frequently drop an equation's hidden source from
// the clone of the selection even though the surrounding markup survives.
// Reading straight from the live DOM sidesteps that entirely, so it isn't an
// edge-case fallback here; verified live that it's the path that actually
// fires for real KaTeX output.


function setUpWordPaste(event: ClipboardEvent) {
    // Snapshot selection synchronously — before any DOM changes.
    const sel = window.getSelection();
    const selRanges = sel
        ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange())
        : [];

    // See the comment in setUpMathPaste: ClipboardEvent.clipboardData starts
    // empty on a "copy" event, so the selection HTML has to be built
    // ourselves from the live Range(s) rather than read back from the event.
    const container = document.createElement('div');
    for (const range of selRanges) container.appendChild(cloneWithLayout(range));
    const htmlText = container.innerHTML;
    const finalize = createHitFinalizer();

    // ── Strategy 1: cloned HTML with rendered math ──
    if (htmlText) {
        const cloned = processHTMLForWord(container, selRanges, finalize);
        if (cloned.replaced > 0) {
            if (setClipboardData(event, cloned.html, cloned.text)) reportCopy(WORD_FORMAT_ID, cloned.results);
            return;
        }

        // ── Strategy 1.5: HTML present but no usable math in it — fall back to live DOM ──
        const live = wordFromLiveEntries(liveEntriesFor(selRanges), finalize);
        if (live.html !== null) {
            if (setClipboardData(event, live.html, live.text)) reportCopy(WORD_FORMAT_ID, live.results);
            return;
        }

        // No math converted — native copy stands; report any roots that were found.
        reportCopy(WORD_FORMAT_ID, live.results.length > 0 ? live.results : cloned.results);
        return; // skip plain-text strategy
    }

    // ── Strategy 2: Plain text containing LaTeX delimiters ──
    const plain = sel?.toString() ?? "";
    if (plain && hasLatexDelimiters(plain)) {
        const { html, text, results } = processPlainTextForWord(plain);
        // Nothing converted (every equation failed) → native copy stands; report it.
        if (!results.some(r => r.hit) || setClipboardData(event, html, text)) reportCopy(WORD_FORMAT_ID, results);
    }
}

/**
 * Word's counterpart to the live-DOM fallback: resolves the live page's
 * equations intersecting the given selection ranges and builds an HTML
 * fragment of their MathML back to back. Like the plain-text fallback the
 * other formats use in this same situation, surrounding non-math text isn't
 * preserved here — only the equations are recovered. Null when nothing
 * converted.
 */
export function processFromLiveDOMForWord(
    ranges: Range[], finalize: HitFinalizer = createHitFinalizer(),
): { html: string; text: string; results: ReportEntry[] } | null {
    const live = wordFromLiveEntries(liveEntriesFor(ranges), finalize);
    return live.html === null ? null : { html: live.html, text: live.text, results: live.results };
}

function wordFromLiveEntries(
    entries: (MathHit | null)[], finalize: HitFinalizer,
): { html: string | null; text: string; results: ReportEntry[] } {
    const container = document.createElement("div");
    let converted = 0;
    const results: ReportEntry[] = [];
    for (const raw of entries) {
        const hit = guarded(() => finalize(raw));
        if (hit === DEFINITION_ONLY) continue;
        const built = hit && guarded(() => buildMathMLElement(hit));
        if (!hit || !built) {
            results.push(unconverted());
            continue;
        }
        if (converted++ > 0) container.appendChild(document.createTextNode(' '));
        container.appendChild(built.el);
        results.push({ hit, degraded: built.degraded });
    }
    if (converted === 0) return { html: null, text: '', results };
    return { html: container.innerHTML, text: container.textContent ?? '', results };
}

/**
 * Like processHTML, but splices in a real <math> MathML element in place of
 * each equation instead of a formatted text string — see the section
 * comment above for why that distinction matters for Word specifically.
 */
export function processHTMLForWord(
    htmlBody: HTMLElement,
    ranges: Range[] = [],
    finalize: HitFinalizer = createHitFinalizer(),
): { html: string; text: string; replaced: number; results: ReportEntry[] } {
    const clone = htmlBody.cloneNode(true) as HTMLElement;
    dropIgnoredForCopy(clone);
    const roots = findRoots(clone);
    const paired = pairClonedRoots(clone, () => liveEntriesFor(ranges), ADAPTERS, roots);
    let replaced = 0;

    const results: ReportEntry[] = [];
    for (const m of roots) {
        const hit = guarded(() => finalize(paired.get(m.root) ?? null));
        if (hit === DEFINITION_ONLY) {
            dropDefinitionOnly(m);
            continue;
        }
        const built = hit && guarded(() => buildMathMLElement(hit));
        if (!hit || !built) {
            stripUnconverted(m);
            results.push(unconverted());
            continue;
        }
        replaceHit(hit, built.el);
        replaced++;
        results.push({ hit, degraded: built.degraded });
    }

    applyLayout(clone);
    return { html: clone.innerHTML, text: plainTextOf(clone), replaced, results };
}

/**
 * Prefers the renderer's own pre-rendered MathML tree (`hit.mathml`) — it's
 * the renderer's own, presumably-correct conversion, used verbatim (nothing
 * degraded). Falls back to synthesizing one from the LaTeX source via
 * latexToMathML when the adapter supplied no such tree.
 */
function buildMathMLElement(hit: MathHit): { el: Element; degraded: string[] } {
    if (hit.mathml) {
        const el = hit.mathml.cloneNode(true) as Element;
        el.setAttribute("xmlns", "http://www.w3.org/1998/Math/MathML");
        if (hit.isBlock) el.setAttribute("display", "block");
        return { el, degraded: [] };
    }
    return synthesizeMathMLElement(hit.latex, hit.isBlock);
}

/** Builds a fresh <math> element from a LaTeX string — no pre-rendered tree to reuse. */
function synthesizeMathMLElement(latex: string, isBlock: boolean): { el: Element; degraded: string[] } {
    const { xml, degraded } = latexToMathMLReport(latex, isBlock);
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return { el: document.importNode(parsed.documentElement, true), degraded };
}

/**
 * Plain-text counterpart of processHTMLForWord: builds an HTML fragment by
 * walking the LaTeX-delimited text and alternating plain text nodes with
 * synthesized <math> elements (via a detached container, so serialization
 * via innerHTML never escapes the embedded XML).
 */
export function processPlainTextForWord(text: string): { html: string; text: string; results: ReportEntry[] } {
    const container = document.createElement("div");
    const pattern = new RegExp(PLAIN_TEXT_MATH); // own lastIndex for the exec loop
    const results: ReportEntry[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        const isBlock = match[1] !== undefined || match[2] !== undefined;
        const latex = trimLatex(match[1] ?? match[2] ?? match[3] ?? match[4] ?? '');
        const built = guarded(() => synthesizeMathMLElement(latex, isBlock));
        if (built) {
            container.appendChild(built.el);
            results.push({ hit: PLAIN_TEXT_SOURCE, degraded: built.degraded });
        } else {
            container.appendChild(document.createTextNode(match[0])); // kept as typed
            results.push(unconverted());
        }
        lastIndex = pattern.lastIndex;
    }
    if (lastIndex < text.length) {
        container.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    return { html: container.innerHTML, text: container.textContent ?? text, results };
}

// ─── Core pipeline ──────────────────────────────────────────────────────────

function setUpMathPaste(event: ClipboardEvent, imgId: string | null) {
    if (imgId === MARKDOWN_FORMAT_ID) {
        setUpMarkdownPaste(event);
        return;
    }
    if (imgId === WORD_FORMAT_ID) {
        setUpWordPaste(event);
        return;
    }

    const formatFn: FormatFn | null | undefined = win.__mathpasteOptionToFunction[imgId];
    if (!formatFn) return; // format "None" (or unknown): no conversion, no report

    // Snapshot selection synchronously — before any DOM changes.
    const sel = window.getSelection();
    const selRanges = sel
        ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).cloneRange())
        : [];

    // Build our own HTML serialization of the selected DOM instead of
    // reading it from the ClipboardEvent. ClipboardEvent.clipboardData on a
    // "copy" event starts as an EMPTY DataTransfer — it's an out-tray for a
    // page to write an override into via setData(), never pre-populated
    // with the browser's own default serialization of the selection, so
    // there is nothing to read back from it synchronously (confirmed live:
    // clipboardData.getData() returns "" for both text/html and text/plain
    // on entry, every time, by spec — not a bug). The old async code worked
    // around this by reading the OS clipboard back via
    // navigator.clipboard.read() *after* the browser's real default copy
    // had already written to it — which is why it was async, and also why
    // it raced that same default write. Cloning straight from the live
    // selection Range(s) gets us the same kind of HTML without waiting on
    // (or racing) anything the browser does.
    const container = document.createElement('div');
    for (const range of selRanges) container.appendChild(cloneWithLayout(range));
    const htmlText = container.innerHTML;
    const finalize = createHitFinalizer();

    // ── Strategy 1: cloned HTML with rendered math ──
    if (htmlText) {
        const cloned = processHTML(container, formatFn, selRanges, finalize);
        if (cloned.replaced > 0) {
            if (setClipboardData(event, cloned.html, cloned.text)) reportCopy(imgId, cloned.results);
            return;
        }

        // ── Strategy 1.5: HTML present but no usable math in it — fall back to
        // the live DOM (each adapter applies its own extraction ladder there,
        // including any approximate reconstruction from the rendered layout). ──
        const live = formatLiveEntries(liveEntriesFor(selRanges), formatFn, finalize);
        if (live.text !== null) {
            if (setClipboardText(event, live.text)) reportCopy(imgId, live.results);
            return;
        }

        // No math converted — native copy stands; report any roots that were found.
        reportCopy(imgId, live.results.length > 0 ? live.results : cloned.results);
        return; // skip plain-text strategy
    }

    // ── Strategy 2: Plain text containing LaTeX delimiters ──
    // Covers: platform copy buttons, Copilot (no rendering), markdown sources
    // Read only now: serializing a large selection is not free, and Strategy 1 never needs it.
    const plainText = sel?.toString() ?? "";
    if (plainText && hasLatexDelimiters(plainText)) {
        const { text, results } = processPlainText(plainText, formatFn);
        // Nothing converted (every equation failed) → native copy stands; report it.
        if (!results.some(r => r.hit) || setClipboardText(event, text)) reportCopy(imgId, results);
    }
}

/**
 * Clones the HTML body, resolves every equation root in it through the
 * renderer registry, replaces each root in-place with its formatted LaTeX
 * text, and returns the result together with a count of replacements made
 * and one report entry per root. All surrounding formatting is preserved;
 * roots nothing could convert keep their visible content (stripUnconverted).
 * `ranges` (the live selection) lets a cloned root that isn't exact borrow
 * its live hit (pairClonedRoots) — e.g. a partial KaTeX selection that lost
 * its annotation, or a MathJax container only the MAIN-world bridge can read.
 */
export function processHTML(
    htmlBody: HTMLElement,
    formatFn: FormatFn,
    ranges: Range[] = [],
    finalize: HitFinalizer = createHitFinalizer(),
): { html: string; text: string; replaced: number; results: ReportEntry[] } {
    const clone = htmlBody.cloneNode(true) as HTMLElement;
    dropIgnoredForCopy(clone);
    const roots = findRoots(clone);
    const paired = pairClonedRoots(clone, () => liveEntriesFor(ranges), ADAPTERS, roots);
    let replaced = 0;

    const results: ReportEntry[] = [];
    for (const m of roots) {
        const hit = guarded(() => finalize(paired.get(m.root) ?? null));
        if (hit === DEFINITION_ONLY) {
            dropDefinitionOnly(m);
            continue;
        }
        const out = hit && guarded(() => formatFn(hit.latex, hit.isBlock));
        if (!hit || !out) {
            stripUnconverted(m);
            results.push(unconverted());
            continue;
        }
        replaceHit(hit, document.createTextNode(out.text));
        replaced++;
        results.push({ hit, degraded: out.degraded });
    }

    applyLayout(clone);
    return { html: clone.innerHTML, text: plainTextOf(clone), replaced, results };
}

/** True if text contains any recognised LaTeX math delimiters. */
function hasLatexDelimiters(text: string): boolean {
    return /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\(.+?\\\)/.test(text);
}

/**
 * Every recognised plain-text math delimiter: groups 1–2 are block
 * ($$…$$, \[…\]), 3–4 inline ($…$, \(…\)). Block alternatives come first so
 * $$ is not taken by the $ rule. Global: callers must not share lastIndex
 * across loops (String.replace / matchAll reset it).
 */
const PLAIN_TEXT_MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(?<!\$)\$([^$\n]+?)\$(?!\$)|\\\((.+?)\\\)/g;

/**
 * Converts LaTeX delimiters in plain text to the target format, with one
 * report entry per equation. All four delimiters are matched in ONE
 * left-to-right pass, so a format's output is never re-scanned — e.g.
 * Typst's block `$ x $` must not be re-read as inline math.
 */
function processPlainText(text: string, formatFn: FormatFn): { text: string; results: ReportEntry[] } {
    const results: ReportEntry[] = [];
    const out = text.replace(PLAIN_TEXT_MATH, (m, b1?: string, b2?: string, i1?: string, i2?: string) => {
        const isBlock = b1 !== undefined || b2 !== undefined;
        const formatted = guarded(() => formatFn(trimLatex(b1 ?? b2 ?? i1 ?? i2 ?? ''), isBlock));
        if (!formatted) {
            results.push(unconverted());
            return m; // kept as typed
        }
        results.push({ hit: PLAIN_TEXT_SOURCE, degraded: formatted.degraded });
        return formatted.text;
    });
    return { text: out, results };
}

// ─── Clipboard helpers ───────────────────────────────────────────────────────

// Claims the copy event synchronously via ClipboardEvent.clipboardData —
// see the comment in setUpMathPaste for why this replaces the old async
// navigator.clipboard.write() approach. Must be called synchronously within
// the "copy" event handler's call stack (no `await` beforehand): clipboardData
// stops accepting writes once the event handler returns to the event loop.
// Returns whether the clipboard was written (callers report only then).
function setClipboardData(event: ClipboardEvent, htmlContent: string, plainText: string): boolean {
    if (!event.clipboardData) {
        console.error("MathPaste: copy event has no clipboardData — cannot override clipboard");
        return false;
    }
    event.preventDefault();
    event.clipboardData.setData('text/html', `<html><body>${htmlContent}</body></html>`);
    event.clipboardData.setData('text/plain', plainText);
    // Host pages commonly attach their own "copy" listener too (ChatGPT
    // clearly does — it powers the "Ask ChatGPT / Share highlighted"
    // selection toolbar). A later-running listener on the same target can
    // still call clipboardData.setData() itself and silently clobber ours —
    // event.preventDefault() only suppresses the browser's own default
    // copy, it does nothing to stop other listeners from running. Claim
    // the event outright once we've written to it, matching how rich-text
    // editors that customize copy (Google Docs, GitHub, etc.) do this.
    event.stopImmediatePropagation();
    return true;
}

function setClipboardText(event: ClipboardEvent, plainText: string): boolean {
    if (!event.clipboardData) {
        console.error("MathPaste: copy event has no clipboardData — cannot override clipboard");
        return false;
    }
    event.preventDefault();
    event.clipboardData.setData('text/plain', plainText);
    event.stopImmediatePropagation(); // see setClipboardData
    return true;
}
