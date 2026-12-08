// Round-trip oracle for the visual reconstruction converters: render TeX with
// real KaTeX, reconstruct, re-render, and compare the two renders glyph by
// glyph (character, font/size classes, vertical baseline shifts). Equal
// signatures mean the pasted LaTeX looks like the original.
import katex19 from 'katex';
import katex16 from 'katex16';

export type KatexVersion = '16' | '19';
const ENGINES = { '16': katex16, '19': katex19 } as const;

const FONT = /^(math\w+|text\w+|boldsymbol|amsrm|delimsizing|size\d|mult|op-symbol|small-op|large-op|accent-body|mtight|reset-size\d+|sizing|katex-sizing|fbox|overline-line|underline-line|brace-left|halfarrow-left|halfarrow-right)$/;

/** Renders TeX to a detached KaTeX root, or null when KaTeX rejects it. */
export function render(tex: string, display: boolean, output: 'html' | 'mathml', version: KatexVersion = '19'): Element | null {
    let html: string;
    try {
        html = ENGINES[version].renderToString(tex, { output, displayMode: display, throwOnError: true, strict: 'ignore', trust: true });
    } catch {
        return null;
    }
    const host = document.createElement('div');
    host.innerHTML = html;
    return host.firstElementChild;
}

function pstrut(entry: Element): number {
    const s = Array.from(entry.children).find(c => c.classList.contains('pstrut')) as HTMLElement | undefined;
    return parseFloat(s?.style.height ?? '') || 0;
}

/** One token per visible glyph or drawn line/frame, with its font classes and vertical shifts. */
export function signature(root: Element): string[] {
    const out: string[] = [];
    const walk = (el: Element, shifts: string[], fonts: string[]) => {
        if (el.classList.contains('katex-mathml')) return;
        let s = shifts;
        const top = (el as HTMLElement).style?.top;
        if (top && el.parentElement?.classList.contains('vlist')) {
            const shift = (parseFloat(top) + pstrut(el)).toFixed(1);
            if (shift !== '0.0' && shift !== '-0.0') s = [...shifts, shift];
        }
        if (el.localName === 'svg') {
            const svg = el as SVGElement;
            out.push(`svg:${svg.getAttribute('viewBox')}:${svg.getAttribute('preserveAspectRatio')}@${s.join(',')}`);
            return;
        }
        const f = [...fonts, ...Array.from(el.classList).filter(c => FONT.test(c)).map(c => c.replace(/^katex-/, ''))];
        if (/(^| )(fbox|overline-line|underline-line|frac-line)( |$)/.test(el.className)) out.push(`${el.className}@${s.join(',')}`);
        for (const n of Array.from(el.childNodes)) {
            if (n.nodeType === 3) {
                for (const ch of (n.textContent ?? '').replace(/\s|​/g, '')) out.push(`${ch}@${s.join(',')}|${[...new Set(f)].sort().join('.')}`);
            } else if (n.nodeType === 1) walk(n as Element, s, f);
        }
    };
    walk(root.querySelector('.katex-html') ?? root, [], []);
    return out;
}

export function firstDiff(a: string[], b: string[]): string {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `#${i}: ${a[i] ?? '∅'}  vs  ${b[i] ?? '∅'}`;
    return '';
}

export interface RoundTrip { ok: boolean; rec: string; diff: string }

/** Renders `tex`, reconstructs it with `convert`, re-renders, and compares. Null when KaTeX rejects `tex`. */
export function roundTrip(
    tex: string,
    display: boolean,
    version: KatexVersion,
    convert: (original: Element) => string,
): RoundTrip | null {
    const original = render(tex, display, 'html', version);
    if (!original) return null;
    const want = signature(original);
    const rec = convert(original);
    const back = render(rec, display, 'html', version);
    const got = back ? signature(back) : ['<KaTeX parse error>'];
    const diff = firstDiff(want, got);
    return { ok: diff === '', rec, diff };
}
