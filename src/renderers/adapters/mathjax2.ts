import type { MathHit, RendererAdapter } from '../types';

// One frame/display class per MathJax 2 output processor: HTML-CSS, SVG,
// CommonHTML, PreviewHTML, NativeMML.
const FRAME = '.MathJax, .MathJax_SVG, .MathJax_CHTML, .MathJax_PHTML, .MathJax_MathML';
const DISPLAY = '.MathJax_Display, .MathJax_SVG_Display, .MathJax_CHTML_Display, .MathJax_PHTML_Display, .MathJax_MathML_Display';
const SELECTOR = `${FRAME}, ${DISPLAY}, .MathJax_Preview, script[type^="math/tex"]`;
const PREVIEW = '.MathJax_Preview';
const FRAME_SUFFIX = '-Frame';

/** An attribute selector matching `id` exactly (no CSS identifier rules apply). */
function idSelector(id: string): string {
    return `[id="${id.replace(/["\\]/g, '\\$&')}"]`;
}

/**
 * The equation element with `id` anywhere in `el`'s tree (works inside
 * detached clones). A document, fragment or shadow root answers through its
 * id lookup; only a detached element tree falls back to a selector scan.
 */
function byId(el: Element, id: string): Element | null {
    if (!id) return null;
    const top = el.getRootNode() as Node & Partial<NonElementParentNode> & Partial<ParentNode>;
    if (typeof top.getElementById === 'function') return top.getElementById(id);
    return top.querySelector?.(idSelector(id)) ?? null;
}

/**
 * `el` when it has `id`, else — when `el` is a display block — its
 * descendant with `id` (the frame it wraps). Any other element is not
 * searched, so an unrelated large sibling never costs a subtree scan.
 */
function selfOrDescendantWithId(el: Element | null, id: string): Element | null {
    if (!el) return null;
    if (el.id === id) return el;
    return el.matches(DISPLAY) ? el.querySelector(idSelector(id)) : null;
}

/** The frame a script renders into: MathJax puts it (or its display block) right before the script. */
function frameOfScript(script: Element): Element | null {
    const id = `${script.id}${FRAME_SUFFIX}`;
    return selfOrDescendantWithId(script.previousElementSibling, id) ?? byId(script, id);
}

function isScript(el: Element): boolean {
    return el.localName === 'script';
}

/** Outermost `.MathJax` frame ancestor-or-self of `el`. */
function outerFrame(el: Element): Element | null {
    let frame = el.closest(FRAME);
    if (!frame) return null;
    for (let up = frame.parentElement?.closest(FRAME); up; up = up.parentElement?.closest(FRAME)) frame = up;
    return frame;
}

/** The frame `.MathJax` an equation root contains (or is). */
function frameOf(root: Element): Element | null {
    const isFrame = root.matches(FRAME) || root.id.endsWith(FRAME_SUFFIX);
    return isFrame ? root : root.querySelector(`${FRAME}, [id$="${FRAME_SUFFIX}"]`);
}

/** The frame that follows a preview: its next sibling, or (after the HTML parser split a `<p>`) the next sibling of its parent. */
function frameAfterPreview(preview: Element): Element | null {
    let node: Element | null = preview;
    for (let depth = 0; node && depth < 2; depth++, node = node.parentElement) {
        const next = node.nextElementSibling;
        if (next?.matches(`${FRAME}, ${DISPLAY}`)) return next;
        if (next) return null;
    }
    return null;
}

function rootOf(el: Element): Element | null {
    // MathJax 3 also puts `class="MathJax"` on its <mjx-container>; that is not ours.
    if (el.closest('mjx-container')) return null;
    if (el.matches(PREVIEW)) return frameAfterPreview(el) ? rootOf(frameAfterPreview(el)!) : null;
    if (isScript(el)) {
        const frame = frameOfScript(el);
        // The id pairing is authoritative, whatever class the output processor gave the frame.
        return frame ? (frame.closest(DISPLAY) ?? outerFrame(frame) ?? frame) : el;
    }
    if (el.closest(PREVIEW) && !el.matches(PREVIEW)) return null; // PreviewHTML renders inside the preview
    const display = el.closest(DISPLAY);
    if (display) return display;
    return outerFrame(el);
}

/** The `<script type="math/tex">` paired with `root`'s frame by id (`X-Frame` → `X`). */
function scriptOf(root: Element): Element | null {
    if (isScript(root)) return root;
    const frame = frameOf(root);
    const id = frame?.id;
    if (!id || !id.endsWith(FRAME_SUFFIX)) return null;
    const scriptId = id.slice(0, -FRAME_SUFFIX.length);
    // MathJax puts the script right after the root; look there before searching the tree.
    const next = root.nextElementSibling;
    const script = next?.id === scriptId ? next : byId(root, scriptId);
    return script && isScript(script) ? script : null;
}

/** The preview placed right before `root`, directly or just outside a `<p>` the parser closed around it. */
function previewOf(root: Element): Element | null {
    const prev = root.previousElementSibling;
    if (prev?.matches(PREVIEW)) return prev;
    const last = prev?.lastElementChild;
    if (last?.matches(PREVIEW) && prev && prev.children.length === 1) return last;
    return null;
}

function companionsOf(root: Element): Node[] {
    if (isScript(root)) return [];
    const out: Node[] = [];
    const script = scriptOf(root);
    if (script) out.push(script);
    const preview = previewOf(root);
    if (preview) out.push(preview);
    return out;
}

function extract(root: Element): MathHit | null {
    const script = scriptOf(root);
    let latex = script?.textContent?.trim() ?? '';
    // Zhihu keeps the source on an ancestor when the script is absent.
    if (!latex) latex = root.closest('span[data-tex]')?.getAttribute('data-tex')?.trim() ?? '';
    if (!latex) return null;
    const isBlock = script
        ? (script.getAttribute('type') ?? '').includes('mode=display')
        : root.matches(DISPLAY) || root.closest(DISPLAY) !== null;
    return { root, companions: [], latex, isBlock, fidelity: 'exact', adapter: 'mathjax2', notes: [] };
}

export const mathjax2Adapter: RendererAdapter = {
    id: 'mathjax2',
    priority: 80,
    selector: SELECTOR,
    duplicateSelector: '.MJX_Assistive_MathML',
    rootOf,
    companionsOf,
    extract,
};
