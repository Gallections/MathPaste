import { afterEach, describe, expect, it } from 'vitest';
import { applyLayout, cloneWithLayout } from './layout';
import { copyWith, resetMathpasteGlobals } from './testHelpers/copyHarness';

afterEach(() => resetMathpasteGlobals());

// Google AI Mode's citation chip, reduced (live 2026-12-08): an inline-level
// wrapper styled by class, holding a flex <div> and an empty hidden <div>.
const STYLE = '<style>.chip{display:inline-flex}.thumb{display:flex}.gone{display:none}</style>';
const CHIP = '<span class="chip"><div class="thumb"><img alt=""></div><div class="gone"></div></span>';
const ROOT = '<span data-xpm-copy-root data-xpm-math-type="inline" data-xpm-latex="x"></span>';

function cloneOf(html: string): DocumentFragment {
    document.body.innerHTML = html;
    const range = document.createRange();
    range.selectNodeContents(document.body);
    return cloneWithLayout(range);
}

describe('cloneWithLayout + applyLayout', () => {
    it('renames blocks laid out inline and drops hidden elements', () => {
        const frag = cloneOf(`${STYLE}<ul><li>area (m²)${CHIP}.</li></ul>`);
        applyLayout(frag);
        const p = frag.querySelector('li')!;
        expect(p.querySelector('div')).toBeNull();
        expect(p.querySelector('.gone')).toBeNull();
        expect(p.querySelector('.thumb')!.tagName).toBe('SPAN');
        expect(frag.querySelector('[data-mathpaste-display]')).toBeNull();
    });

    it('leaves real blocks alone', () => {
        const frag = cloneOf('<div><p>a</p><ul><li>b</li></ul></div>');
        applyLayout(frag);
        expect(frag.querySelector('div > p')).not.toBeNull();
        expect(frag.querySelector('li')).not.toBeNull();
    });

    it('keeps exempted subtrees untouched', () => {
        const frag = cloneOf(`${STYLE}<span class="chip"><div id="k"><div class="gone"></div></div></span>`);
        applyLayout(frag, el => el.id === 'k');
        expect(frag.querySelector('#k')!.tagName).toBe('DIV');
        expect(frag.querySelector('.gone')).not.toBeNull();
    });

    it('pairs a partial selection correctly', () => {
        document.body.innerHTML = `${STYLE}<ul><li>one <b>two</b></li><li>three ${CHIP} four</li></ul>`;
        const range = document.createRange();
        range.setStart(document.querySelector('b')!.firstChild!, 1);
        range.setEnd(document.querySelectorAll('li')[1].lastChild!, 3);
        const frag = cloneWithLayout(range);
        applyLayout(frag);
        expect(frag.querySelector('.thumb')!.tagName).toBe('SPAN');
        expect(frag.querySelector('.gone')).toBeNull();
    });
});

describe('copy keeps sentences intact around inline-laid-out blocks', () => {
    const page = `${STYLE}<ul><li>rate ${ROOT}, area (m²)${CHIP}.</li><li>next</li></ul>`;

    it.each(['math_paste_Obsidian', 'math_paste_Word'])('%s HTML has no block inside the sentence', async format => {
        const out = await copyWith(format, page);
        const li = new DOMParser().parseFromString(out.html, 'text/html').querySelector('li')!;
        expect(li.querySelector('div')).toBeNull();
        expect(li.textContent).toContain('(m²).');
    });

    it('plain text keeps the period on its line', async () => {
        const out = await copyWith('math_paste_Obsidian', page);
        expect(out.plain).toBe('rate $x$, area (m²).\nnext');
    });

    it('Markdown keeps the period on its line', async () => {
        const out = await copyWith('math_paste_Markdown', page);
        expect(out.plain).toMatch(/area \(m²\)\.\n/);
        expect(out.plain).not.toMatch(/\)\s*\n\s*\./);
    });
});
