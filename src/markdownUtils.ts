import type { MathHit } from './renderers/types';

/** Looks up the equation hit whose root is `el`, if any. */
export type HitLookup = (el: Element) => MathHit | undefined;

/**
 * Converts an HTML node tree to Markdown. Equations are recognised only via
 * `hitFor` (no renderer class names here): an element with a hit becomes
 * `$…$` / `$$…$$` and its subtree is not walked. A root with no hit isn't
 * recognised as math at all, so callers should drop unconvertible roots
 * beforehand if the math should contribute nothing. MathML `<annotation>`
 * source text is always suppressed.
 *
 * Top-level entry point: htmlToMarkdown(document.body, hitFor)
 * Returned string may have leading/trailing whitespace — callers should .trim()
 * and collapse runs of 3+ newlines to 2.
 */
export function htmlToMarkdown(node: Node, hitFor?: HitLookup): string {
    if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent ?? '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    // ── Math — intercept before recursing into children ──────────────────────
    // Checked before the script/style skip: a cloned MathJax 2 equation can be
    // its `<script type="math/tex">` alone, and that root's hit must render.
    const hit = hitFor?.(el);
    if (hit) return hit.isBlock ? `\n\n$$${hit.latex}$$\n\n` : `$${hit.latex}$`;

    if (tag === 'style' || tag === 'script' || tag === 'head') return '';
    // Never leak raw MathML source annotations as text.
    if (tag === 'annotation') return '';

    const walk = (n: Node) => htmlToMarkdown(n, hitFor);
    const children = () => Array.from(el.childNodes).map(walk).join('');

    switch (tag) {
        case 'h1': return `\n# ${children().trim()}\n\n`;
        case 'h2': return `\n## ${children().trim()}\n\n`;
        case 'h3': return `\n### ${children().trim()}\n\n`;
        case 'h4': return `\n#### ${children().trim()}\n\n`;
        case 'h5': return `\n##### ${children().trim()}\n\n`;
        case 'h6': return `\n###### ${children().trim()}\n\n`;
        case 'p':  return `${children().trim()}\n\n`;
        case 'br': return '\n';
        case 'hr': return '\n---\n\n';

        case 'strong':
        case 'b':  return `**${children()}**`;
        case 'em':
        case 'i':  return `*${children()}*`;
        case 'del':
        case 's':  return `~~${children()}~~`;

        case 'code':
            if (el.parentElement?.tagName.toLowerCase() === 'pre') return children();
            return `\`${children()}\``;
        case 'pre': {
            const codeEl = el.querySelector('code');
            const lang = codeEl?.className?.match(/language-(\w+)/)?.[1] ?? '';
            const content = (codeEl?.textContent ?? children()).trim();
            return `\n\`\`\`${lang}\n${content}\n\`\`\`\n\n`;
        }

        case 'a': {
            const href = el.getAttribute('href') ?? '';
            const text = children().trim();
            if (!href || href.startsWith('#')) return text;
            return `[${text}](${href})`;
        }

        case 'ul': return convertList(el, false, walk) + '\n';
        case 'ol': return convertList(el, true, walk) + '\n';
        case 'li': return children(); // handled by ul/ol

        case 'blockquote':
            return children().trim().split('\n').map(l => `> ${l}`).join('\n') + '\n\n';

        case 'table': return convertMarkdownTable(el, walk) + '\n\n';
        // thead/tbody/tr/th/td are walked by convertMarkdownTable directly
        case 'thead': case 'tbody': case 'tfoot':
        case 'tr': case 'th': case 'td': return children();

        default: return children();
    }
}

function convertList(el: Element, ordered: boolean, walk: (n: Node) => string): string {
    const items = Array.from(el.children).filter(
        c => c.tagName.toLowerCase() === 'li'
    );
    return items.map((li, i) => {
        const prefix = ordered ? `${i + 1}. ` : '- ';
        const content = Array.from(li.childNodes).map(walk).join('').trim();
        return prefix + content.replace(/\n(?=[^\n])/g, '\n  ');
    }).join('\n');
}

function convertMarkdownTable(table: Element, walk: (n: Node) => string): string {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (!rows.length) return '';

    const cellText = (cell: Element) =>
        Array.from(cell.childNodes).map(walk).join('').trim().replace(/\|/g, '\\|');

    const toRow = (tr: Element) =>
        '| ' + Array.from(tr.querySelectorAll('th, td')).map(cellText).join(' | ') + ' |';

    const firstRow = rows[0];
    const colCount = firstRow.querySelectorAll('th, td').length;
    const separator = '| ' + Array(colCount).fill('---').join(' | ') + ' |';
    const isHeaderRow = firstRow.querySelector('th') !== null;

    if (isHeaderRow) {
        return [toRow(firstRow), separator, ...rows.slice(1).map(toRow)].join('\n');
    }
    return [toRow(firstRow), separator, ...rows.slice(1).map(toRow)].join('\n');
}
