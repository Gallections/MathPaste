import { describe, it, expect, beforeEach } from 'vitest';
import { mathjax2Adapter } from './mathjax2';
import { findRoots, extractHit } from '../resolve';
import { copyWith } from '../../testHelpers/copyHarness';
import { htmlToElement } from '../../testHelpers/katexFixtures';
import fixture from '../__fixtures__/mathjax2.html?raw';

// Captured from https://mathoverflow.net/questions/7584/ (MathJax 2.7.5, the
// same setup Math StackExchange uses; math.stackexchange.com was behind a
// Cloudflare challenge at capture time).
const INLINE_1 = 'f:\\mathbb{R}^m \\rightarrow \\mathbb{R}^n';
const INLINE_2 = 'D_af:\\mathbb{R}^m \\rightarrow \\mathbb{R}^n';
const DISPLAY_1 = '\\lim_{\\lvert x \\rvert \\rightarrow 0}{{\\lvert f(a+x)-f(a)-D_af(x) \\rvert}\\over{\\lvert x \\rvert}} = 0.';

beforeEach(() => {
    document.body.innerHTML = '';
});

function matches(html: string) {
    document.body.innerHTML = html;
    return findRoots(document.body).filter(m => m.adapter === mathjax2Adapter);
}

describe('mathjax2Adapter metadata', () => {
    it('has the agreed id, priority, selector and duplicate selector', () => {
        expect(mathjax2Adapter.id).toBe('mathjax2');
        expect(mathjax2Adapter.priority).toBe(80);
        expect(mathjax2Adapter.selector).toBe('.MathJax, .MathJax_Display, .MathJax_Preview, script[type^="math/tex"]');
        expect(mathjax2Adapter.duplicateSelector).toBe('.MJX_Assistive_MathML');
    });
});

describe('MathJax 2 fixture', () => {
    it('inline and display pairs extract the exact source with the right isBlock', () => {
        const hits = matches(fixture).map(m => extractHit(m)!);
        expect(hits.map(h => h.latex)).toEqual([INLINE_1, INLINE_2, DISPLAY_1]);
        expect(hits.map(h => h.isBlock)).toEqual([false, false, true]);
        expect(hits.every(h => h.fidelity === 'exact' && h.adapter === 'mathjax2' && h.notes.length === 0)).toBe(true);
    });

    it('findRoots count === number of scripts; the assistive <math> never makes a second root', () => {
        const ms = matches(fixture);
        expect(document.querySelectorAll('.MJX_Assistive_MathML math').length).toBe(3);
        expect(ms).toHaveLength(document.querySelectorAll('script[type^="math/tex"]').length);
        expect(findRoots(document.body)).toHaveLength(ms.length);
    });

    it('inline root is the frame; display root is the .MathJax_Display containing it', () => {
        const ms = matches(fixture);
        expect(ms[0].root.classList.contains('MathJax')).toBe(true);
        expect(ms[0].root.id).toBe('MathJax-Element-356-Frame');
        expect(ms[2].root.classList.contains('MathJax_Display')).toBe(true);
    });

    it('companions are the script and the preceding preview', () => {
        const ms = matches(fixture);
        for (const m of ms) {
            expect(m.companions).toHaveLength(2);
            expect((m.companions[0] as Element).localName).toBe('script');
            expect((m.companions[1] as Element).classList.contains('MathJax_Preview')).toBe(true);
        }
        expect((ms[2].companions[0] as Element).id).toBe('MathJax-Element-358');
    });

    it('rootOf maps script, preview, frame and nested assistive nodes to the same root', () => {
        const ms = matches(fixture);
        const [inline] = ms;
        const frame = inline.root;
        expect(mathjax2Adapter.rootOf(frame)).toBe(frame);
        expect(mathjax2Adapter.rootOf(inline.companions[0] as Element)).toBe(frame);
        expect(mathjax2Adapter.rootOf(inline.companions[1] as Element)).toBe(frame);
        expect(mathjax2Adapter.rootOf(frame.querySelector('.MathJax_Preview, nobr')!)).toBe(frame);
        const display = ms[2];
        expect(mathjax2Adapter.rootOf(display.companions[0] as Element)).toBe(display.root);
        expect(mathjax2Adapter.rootOf(display.companions[1] as Element)).toBe(display.root);
        expect(mathjax2Adapter.rootOf(display.root.querySelector('.MathJax')!)).toBe(display.root);
    });

    it('extract works on the root alone (frame or display), without rootOf having run', () => {
        document.body.innerHTML = fixture;
        const frame = document.getElementById('MathJax-Element-357-Frame')!;
        expect(mathjax2Adapter.extract(frame)).toMatchObject({ latex: INLINE_2, isBlock: false, root: frame });
        const display = document.getElementById('MathJax-Element-358-Frame')!.parentElement!;
        expect(mathjax2Adapter.extract(display)).toMatchObject({ latex: DISPLAY_1, isBlock: true, root: display });
        expect(mathjax2Adapter.extract(document.getElementById('MathJax-Element-358-Frame')!)!.isBlock).toBe(true);
    });
});

describe('edge cases', () => {
    it('MathJax 3 <mjx-container class="MathJax"> is not a MathJax 2 root', () => {
        const c = htmlToElement('<mjx-container class="MathJax" display="true"><mjx-math>x</mjx-math></mjx-container>');
        expect(mathjax2Adapter.rootOf(c)).toBeNull();
        expect(mathjax2Adapter.rootOf(c.querySelector('mjx-math')!)).toBeNull();
    });


    it('trims the script text but keeps the source otherwise exact', () => {
        document.body.innerHTML = '<span class="MathJax" id="MathJax-Element-1-Frame"></span>'
            + '<script type="math/tex; mode=display" id="MathJax-Element-1">\n P = NP \n</script>';
        const hit = mathjax2Adapter.extract(document.querySelector('.MathJax')!)!;
        expect(hit).toMatchObject({ latex: 'P = NP', isBlock: true });
    });

    it('a frame whose script is absent and has no data-tex → null', () => {
        const frame = htmlToElement('<span class="MathJax" id="MathJax-Element-9-Frame">x</span>');
        expect(mathjax2Adapter.extract(frame)).toBeNull();
    });

    it('a lone script (no frame) is its own root with no companions', () => {
        document.body.innerHTML = '<p>a<script type="math/tex" id="MathJax-Element-5">x^2</script></p>';
        const ms = matches(document.body.innerHTML);
        expect(ms).toHaveLength(1);
        expect(ms[0].root.localName).toBe('script');
        expect(ms[0].companions).toEqual([]);
        expect(extractHit(ms[0])!.latex).toBe('x^2');
    });

    it('Zhihu: data-tex on an ancestor supplies the source when the script is missing', () => {
        // Synthetic markup (zhuanlan.zhihu.com was unreachable for capture).
        document.body.innerHTML = '<span class="ztext-math" data-tex="a_1^2+b"><span class="MathJax" id="MathJax-Element-3-Frame">a</span></span>';
        const hit = mathjax2Adapter.extract(document.querySelector('.MathJax')!)!;
        expect(hit).toMatchObject({ latex: 'a_1^2+b', isBlock: false, fidelity: 'exact' });
    });

    it('prefers the script over data-tex', () => {
        document.body.innerHTML = '<span data-tex="WRONG"><span class="MathJax" id="MathJax-Element-3-Frame">a</span>'
            + '<script type="math/tex" id="MathJax-Element-3">right</script></span>';
        expect(mathjax2Adapter.extract(document.querySelector('.MathJax')!)!.latex).toBe('right');
    });

    it('an orphan preview (no frame after it) is not a root', () => {
        expect(matches('<span class="MathJax_Preview">[math]</span><i>x</i>')).toEqual([]);
    });
});

describe('copy pipeline', () => {
    const sources = [INLINE_1, INLINE_2, DISPLAY_1];
    const count = (hay: string, needle: string) => hay.split(needle).length - 1;
    // INLINE_2 contains INLINE_1 as a substring, so count INLINE_1 outside INLINE_2.
    const countOf = (hay: string, s: string) => s === INLINE_1 ? count(hay.split(INLINE_2).join(''), s) : count(hay, s);

    it('LaTeX copy of the whole fixture: each source appears exactly once, no script/preview leak', async () => {
        const out = await copyWith('math_paste_LaTex', fixture);
        expect(out.prevented).toBe(true);
        for (const s of sources) expect(countOf(out.plain, s)).toBe(1);
        expect(out.plain).not.toMatch(/MathJax|math\/tex|\[math\]/);
        expect(out.plain).toContain('Derivatives.');
    });

    it('LaTeX copy of a paragraph with an unrelated tail keeps the text around the equations', async () => {
        const out = await copyWith('math_paste_LaTex', `<p>before ${fixture} after</p>`);
        for (const s of sources) expect(countOf(out.plain, s)).toBe(1);
        expect(out.plain).toContain('before');
        expect(out.plain).toContain('after');
    });

    it('Word copy yields OMML for every equation and no leaked source text', async () => {
        const out = await copyWith('math_paste_Word', fixture);
        expect(out.prevented).toBe(true);
        expect(count(out.html, '<math')).toBeGreaterThanOrEqual(3);
        expect(out.html).not.toContain('math/tex');
        expect(out.html).not.toContain('MJX_Assistive_MathML');
        expect(out.html).not.toContain('MathJax');
    });

    it('partial selection: only the frame text selected (script not in the clone) → exact source via live pairing', async () => {
        const { resetMathpasteGlobals, loadCopyAndWaitForListener, FakeDataTransfer, makeCopyEvent }
            = await import('../../testHelpers/copyHarness');
        resetMathpasteGlobals();
        await loadCopyAndWaitForListener('math_paste_LaTex');
        document.body.innerHTML = fixture;
        const nobr = document.querySelector('#MathJax-Element-358-Frame nobr')!;
        const range = document.createRange();
        range.selectNodeContents(nobr);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        expect(range.cloneContents().querySelector('script')).toBeNull();
        const dt = new FakeDataTransfer();
        const event = makeCopyEvent(dt);
        document.dispatchEvent(event);
        sel.removeAllRanges();
        expect(event.defaultPrevented).toBe(true);
        expect(dt.getData('text/plain')).toContain(DISPLAY_1);
    });

    it('selecting only the preview-free inline frame text converts exactly that equation', async () => {
        const { resetMathpasteGlobals, loadCopyAndWaitForListener, FakeDataTransfer, makeCopyEvent }
            = await import('../../testHelpers/copyHarness');
        resetMathpasteGlobals();
        await loadCopyAndWaitForListener('math_paste_LaTex');
        document.body.innerHTML = fixture;
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('#MathJax-Element-357-Frame')!);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        const dt = new FakeDataTransfer();
        document.dispatchEvent(makeCopyEvent(dt));
        sel.removeAllRanges();
        expect(dt.getData('text/plain')).toContain(INLINE_2);
        expect(dt.getData('text/plain').split(INLINE_2).join('')).not.toContain(INLINE_1);
    });
});
