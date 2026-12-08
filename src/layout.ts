/**
 * Carries the page's rendered layout into a cloned selection.
 *
 * A clone has no stylesheet, so the HTML we put on the clipboard (and the
 * plain text derived from it) is laid out by tag name alone: every <div> is
 * a block. Pages that build inline content out of divs styled to sit
 * inline (Google AI Mode's citation chips and their hidden placeholders,
 * seen live 2026-12-07/08) then paste with paragraph breaks mid-sentence,
 * e.g. Obsidian put the "." after "(m²)" on its own line. A browser's own
 * copy avoids this by serializing computed styles; we do the equivalent:
 *
 *  1. annotateLayout (at clone time) records the live computed `display` of
 *     each cloned element that is hidden or inline-level;
 *  2. applyLayout (after the equations are replaced, so no adapter ever sees
 *     a changed tree) drops hidden elements and renames block-level tags
 *     laid out inline (the element itself or anything inside an inline
 *     ancestor) to <span>.
 */

export const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET',
    'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'PRE', 'SECTION',
    'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL',
]);
export const PARAGRAPH_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

const ATTR = 'data-mathpaste-display';

/** Whether a computed `display` value lays the box out inline. */
function isInlineLevel(display: string): boolean {
    return display.startsWith('inline') || display === 'ruby';
}

/**
 * Clones `range` like Range.cloneContents, recording the live layout on the
 * cloned elements. cloneContents copies exactly the elements the range
 * intersects, in document order, so the two lists pair index by index; on
 * any mismatch the clone is returned unannotated (today's behaviour). Never
 * throws: annotation only refines a copy, it must not break one.
 */
export function cloneWithLayout(range: Range): DocumentFragment {
    const fragment = range.cloneContents();
    try {
        annotate(range, fragment);
    } catch (err) {
        console.warn('MathPaste: layout annotation skipped', err);
        for (const el of Array.from(fragment.querySelectorAll(`[${ATTR}]`))) el.removeAttribute(ATTR);
    }
    return fragment;
}

function annotate(range: Range, fragment: DocumentFragment): void {
    const root = range.commonAncestorContainer;
    const view = root.ownerDocument?.defaultView ?? (root as Document).defaultView;
    if (!view) return;
    const live: Element[] = [];
    const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
        acceptNode: n => (range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    while (walker.nextNode()) live.push(walker.currentNode as Element);
    const cloned = Array.from(fragment.querySelectorAll('*'));
    if (cloned.length !== live.length || cloned.some((el, i) => el.tagName !== live[i].tagName)) return;
    cloned.forEach((el, i) => {
        let display: string;
        try {
            display = view.getComputedStyle(live[i]).display;
        } catch {
            return; // unknown layout (seen in jsdom on foreign elements): keep the tag's default
        }
        if (display === 'none' || isInlineLevel(display)) el.setAttribute(ATTR, display);
    });
}

function renameToSpan(el: Element): Element {
    const span = el.ownerDocument.createElement('span');
    for (const attr of Array.from(el.attributes)) span.setAttribute(attr.name, attr.value);
    span.append(...Array.from(el.childNodes));
    el.replaceWith(span);
    return span;
}

/**
 * Applies the recorded layout to `root` and removes the annotations.
 * `keep(el)` exempts an element and its subtree from changes (e.g. equation
 * roots a later step still looks up by identity).
 */
export function applyLayout(root: ParentNode, keep: (el: Element) => boolean = () => false): void {
    const kept = (el: Element) => {
        for (let e: Element | null = el; e; e = e.parentElement) if (keep(e)) return true;
        return false;
    };
    for (const el of Array.from(root.querySelectorAll(`[${ATTR}="none"]`))) {
        if (el.parentNode && !kept(el)) el.remove();
    }
    const walk = (el: Element, inInline: boolean) => {
        let node = el;
        const display = el.getAttribute(ATTR);
        const inline = inInline || (display !== null && isInlineLevel(display));
        if (inline && (BLOCK_TAGS.has(el.tagName) || PARAGRAPH_TAGS.has(el.tagName)) && !kept(el)) node = renameToSpan(el);
        node.removeAttribute(ATTR);
        if (keep(node)) {
            for (const d of Array.from(node.querySelectorAll(`[${ATTR}]`))) d.removeAttribute(ATTR);
            return;
        }
        for (const child of Array.from(node.children)) walk(child, inline);
    };
    for (const child of Array.from((root as Element | DocumentFragment).children)) walk(child, false);
}
