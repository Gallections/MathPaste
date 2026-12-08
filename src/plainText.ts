/**
 * The text/plain flavour of a converted selection. `textContent` glues block
 * elements together ("…(K/m).1D heat transfer…" across two list items, seen
 * on Google AI Mode 2026-12-07), so this approximates `innerText` on a
 * detached clone, where no layout exists: block elements and <br> break
 * lines, <p>/<h*> leave a blank line, table cells are tab-separated, and
 * source-formatting whitespace at those breaks is dropped. Whitespace inside
 * text is otherwise kept verbatim, so a formula's own line breaks survive.
 */

const BLOCKS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET',
    'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'PRE', 'SECTION',
    'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL',
]);
const PARAGRAPHS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);

type Piece = { text: string; verbatim: boolean } | { lines: number };

/** Lines an element's edges require: 0 inline, 1 block, 2 paragraph. An inline `display` style wins. */
function linesAround(el: Element): number {
    const display = /(?:^|;)\s*display\s*:\s*([\w-]+)/i.exec(el.getAttribute('style') ?? '')?.[1]?.toLowerCase();
    if (display?.startsWith('inline')) return 0;
    if (PARAGRAPHS.has(el.tagName)) return 2;
    return BLOCKS.has(el.tagName) || display === 'block' || display === 'flex' || display === 'grid' ? 1 : 0;
}

function collect(node: Node, out: Piece[], verbatim: boolean): void {
    if (node.nodeType === Node.TEXT_NODE) {
        out.push({ text: node.nodeValue ?? '', verbatim });
        return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (SKIP.has(el.tagName)) return;
    if (el.tagName === 'BR') {
        out.push({ text: '\n', verbatim: true });
        return;
    }
    if ((el.tagName === 'TD' || el.tagName === 'TH') && el.previousElementSibling) out.push({ text: '\t', verbatim: true });
    const lines = linesAround(el);
    if (lines) out.push({ lines });
    const pre = verbatim || el.tagName === 'PRE';
    for (const child of Array.from(el.childNodes)) collect(child, out, pre);
    if (lines) out.push({ lines });
}

export function plainTextOf(root: Node): string {
    const pieces: Piece[] = [];
    for (const child of Array.from(root.childNodes)) collect(child, pieces, false);
    let out = '';
    let pending = 0; // line breaks owed before the next text
    for (const p of pieces) {
        if ('lines' in p) {
            pending = Math.max(pending, p.lines);
            continue;
        }
        let text = p.text;
        if (pending && !p.verbatim) text = text.replace(/^[ \t\r\n]+/, '');
        if (!text) continue;
        if (pending) {
            out = out.replace(/[ \t\r\n]+$/, '');
            if (out) out += '\n'.repeat(pending);
            pending = 0;
        }
        out += text;
    }
    return pending ? out.replace(/[ \t\r\n]+$/, '') : out;
}
