import { describe, expect, it } from 'vitest';
import { plainTextOf } from './plainText';

function text(html: string): string {
    const el = document.createElement('div');
    el.innerHTML = html;
    return plainTextOf(el);
}

describe('plainTextOf', () => {
    it('separates list items with line breaks (Google AI answer, 2026-12-07)', () => {
        expect(text('<ul><li><span><strong>A:</strong> $x$ (K/m).</span></li><li><span>B: $y$.</span></li></ul>'))
            .toBe('A: $x$ (K/m).\nB: $y$.');
    });

    it('leaves inline elements on one line', () => {
        expect(text('where <span><span>$q$⁠</span></span> is flux (W/m²), k is')).toBe('where $q$⁠ is flux (W/m²), k is');
    });

    it('puts a blank line between paragraphs and headings', () => {
        expect(text('<h2>Title</h2><p>One</p><p>Two</p>')).toBe('Title\n\nOne\n\nTwo');
    });

    it('turns <br> into a line break', () => {
        expect(text('a<br>b')).toBe('a\nb');
    });

    it('drops source-formatting whitespace around block boundaries', () => {
        expect(text('<ul>\n  <li>a</li>\n  <li>b</li>\n</ul>')).toBe('a\nb');
    });

    it('keeps a div that is styled inline on the same line', () => {
        expect(text('x <div style="display: inline-block">$y$</div> z')).toBe('x $y$ z');
    });

    it('separates table cells with tabs and rows with line breaks', () => {
        expect(text('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>')).toBe('a\tb\nc\td');
    });

    it('keeps line breaks inside a formula text node untouched', () => {
        expect(text('<p>see</p>$$\\begin{aligned}a\\\\\nb\\end{aligned}$$')).toBe('see\n\n$$\\begin{aligned}a\\\\\nb\\end{aligned}$$');
    });

    it('keeps <pre> content verbatim', () => {
        expect(text('<p>x</p><pre>  a\n  b</pre>')).toBe('x\n\n  a\n  b');
    });

    it('returns plain text unchanged when there are no blocks', () => {
        expect(text('just $x^2$ text')).toBe('just $x^2$ text');
    });
});
