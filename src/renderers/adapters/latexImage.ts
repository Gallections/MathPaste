import type { MathHit, RendererAdapter } from '../types';

// Class tokens real LaTeX-image plugins emit (WordPress.com / Jetpack / WP-LaTeX use `latex`).
const LATEX_CLASSES = new Set(['latex', 'wp-latex']);
// A bare alt is only trusted as LaTeX when it looks like TeX, so logos and captions ("LaTeX", "Equation") never match.
const TEX_LOOKING = /[\\^_{$]/;
// Codecogs render options that sit in the query ahead of the LaTeX; they are not part of the source.
const CODECOGS_OPTIONS = /\\(?:dpi|bg|fg)(?:\{[^}]*\}|_\w+)|\\inline(?![A-Za-z])/g;

type Service = 'wp' | 'codecogs' | 'quicklatex' | null;

function serviceOf(src: string): Service {
    let url: URL;
    try {
        url = new URL(src);
    } catch {
        return null; // relative or malformed: no known host
    }
    const host = url.hostname.toLowerCase();
    if (url.pathname === '/latex.php' && (host === 'wp.com' || host.endsWith('.wp.com') || host === 'wordpress.com' || host.endsWith('.wordpress.com'))) return 'wp';
    if (host === 'latex.codecogs.com') return 'codecogs';
    if (host === 'quicklatex.com' || host.endsWith('.quicklatex.com')) return 'quicklatex';
    return null;
}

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

/**
 * The image's absolute URL (`img.src`, resolved against the page), so
 * protocol-relative and relative srcs match their host; the raw attribute
 * when it can't be resolved (e.g. an element of a base-less document).
 */
function srcOf(img: Element): string {
    const raw = img.getAttribute('src') ?? '';
    const resolved = (img as Partial<HTMLImageElement>).src;
    return typeof resolved === 'string' && resolved ? resolved : raw;
}

/** The image's LaTeX, or '' when it cannot be recovered reliably. */
function sourceOf(img: Element): string {
    const src = srcOf(img);
    const alt = img.getAttribute('alt')?.trim() ?? '';
    const texAlt = TEX_LOOKING.test(alt) ? alt : '';
    switch (serviceOf(src)) {
        // The server rendered what is in the URL, so it wins over a (possibly edited) alt.
        case 'wp': return fromWordPressSrc(src) || alt;
        case 'codecogs': return fromCodecogsSrc(src) || texAlt;
        case 'quicklatex': return texAlt; // opaque hash URL: alt is the only source
        default: {
            // Any other host: only images with a LaTeX class token and TeX-looking alt.
            const classes = (img.getAttribute('class') ?? '').toLowerCase().split(/\s+/);
            return classes.some(c => LATEX_CLASSES.has(c)) ? texAlt : '';
        }
    }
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
