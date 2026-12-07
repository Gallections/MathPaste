import type { MathHit, RendererAdapter } from '../types';

const SERVICE_SRC = /(wp\.com\/latex\.php|latex\.codecogs\.com|quicklatex\.com)/;
const WP_SRC = /wp\.com\/latex\.php/;
const CODECOGS_SRC = /latex\.codecogs\.com/;
// Codecogs render options that sit in the query ahead of the LaTeX; they are not part of the source.
const CODECOGS_OPTIONS = /\\(?:dpi|bg|fg)(?:\{[^}]*\}|_\w+)|\\inline(?![A-Za-z])/g;

function queryOf(src: string): string {
    const i = src.indexOf('?');
    return i < 0 ? '' : src.slice(i + 1);
}

/** The `latex=` param of a WordPress.com image (URLSearchParams turns `+` into spaces and decodes %-escapes). */
function fromWordPressSrc(src: string): string {
    return new URLSearchParams(queryOf(src)).get('latex')?.trim() ?? '';
}

/** Codecogs puts the LaTeX itself after `?` (percent-encoded; a literal `+` stays a plus). */
function fromCodecogsSrc(src: string): string {
    try {
        return decodeURIComponent(queryOf(src)).replace(CODECOGS_OPTIONS, '').trim();
    } catch {
        return ''; // malformed escape: ambiguous, so no source
    }
}

/** The image's LaTeX, or '' when it cannot be recovered reliably. */
function sourceOf(img: Element): string {
    const src = img.getAttribute('src') ?? '';
    const alt = img.getAttribute('alt')?.trim() ?? '';
    // The wp.com server rendered what is in the URL, so it wins over a (possibly edited) alt.
    if (WP_SRC.test(src)) return fromWordPressSrc(src) || alt;
    if (SERVICE_SRC.test(src)) return alt || (CODECOGS_SRC.test(src) ? fromCodecogsSrc(src) : '');
    // Any other host: only images that call themselves LaTeX, with the source in alt.
    return /latex/i.test(img.getAttribute('class') ?? '') ? alt : '';
}

function rootOf(el: Element): Element | null {
    return el.localName === 'img' && sourceOf(el) ? el : null;
}

/**
 * LaTeX rendered to a bitmap by WordPress.com, Codecogs, QuickLaTeX and similar
 * services, where the source survives in `alt` (and, for wp.com, the URL).
 * Images whose alt is not LaTeX (e.g. Wolfram MathWorld) never match.
 */
function extract(el: Element): MathHit | null {
    if (!rootOf(el)) return null;
    const latex = sourceOf(el);
    return {
        root: el,
        companions: [],
        latex,
        isBlock: latex.startsWith('\\displaystyle'),
        fidelity: 'exact',
        adapter: 'latex-image',
        notes: [],
    };
}

export const latexImageAdapter: RendererAdapter = {
    id: 'latex-image',
    priority: 50,
    selector: 'img',
    rootOf,
    extract,
};
