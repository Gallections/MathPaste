import { describe, it, expect, beforeEach } from 'vitest';
import { htmlToMarkdown } from './markdownUtils';
import { findRoots, extractHit } from './renderers/resolve';
import type { MathHit } from './renderers/types';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parse(html: string): HTMLElement {
    const div = document.createElement('div');
    div.innerHTML = html;
    return div;
}

function md(html: string): string {
    return htmlToMarkdown(parse(html)).trim().replace(/\n{3,}/g, '\n\n');
}

/**
 * Resolver-backed hitFor for `node` (the way copy.ts builds it): a detached
 * node is parented first so a root that IS the node is discovered too.
 */
function hitForAround(node: Node): (el: Element) => MathHit | undefined {
    const scope = node.parentNode ?? document.createElement('div').appendChild(node).parentNode!;
    const hits = new Map<Element, MathHit>();
    for (const m of findRoots(scope)) {
        const hit = extractHit(m);
        if (hit) hits.set(m.root, hit);
    }
    return el => hits.get(el);
}

/** htmlToMarkdown with resolver-recognised math. */
function mdMath(node: Node): string {
    return htmlToMarkdown(node, hitForAround(node));
}

function fakeHit(root: Element, latex: string, isBlock: boolean): MathHit {
    return { root, companions: [], latex, isBlock, fidelity: 'exact', adapter: 'test', notes: [] };
}

function makeKatexDisplay(latex: string): HTMLElement {
    const display = document.createElement('span');
    display.className = 'katex-display';
    const katex = document.createElement('span');
    katex.className = 'katex';
    const mathml = document.createElement('span');
    mathml.className = 'katex-mathml';
    const math = document.createElement('math');
    const annotation = document.createElement('annotation');
    annotation.setAttribute('encoding', 'application/x-tex');
    annotation.textContent = latex;
    math.appendChild(annotation);
    mathml.appendChild(math);
    katex.appendChild(mathml);
    display.appendChild(katex);
    return display;
}

function makeKatexInline(latex: string): HTMLElement {
    const katex = document.createElement('span');
    katex.className = 'katex';
    const mathml = document.createElement('span');
    mathml.className = 'katex-mathml';
    const math = document.createElement('math');
    const annotation = document.createElement('annotation');
    annotation.setAttribute('encoding', 'application/x-tex');
    annotation.textContent = latex;
    math.appendChild(annotation);
    mathml.appendChild(math);
    katex.appendChild(mathml);
    return katex;
}

// ─── Text nodes ──────────────────────────────────────────────────────────────

describe('text nodes', () => {
    it('plain text is returned as-is', () => {
        const node = document.createTextNode('hello world');
        expect(htmlToMarkdown(node)).toBe('hello world');
    });
});

// ─── Block elements ───────────────────────────────────────────────────────────

describe('headings', () => {
    it('h1', () => expect(md('<h1>Title</h1>')).toBe('# Title'));
    it('h2', () => expect(md('<h2>Sub</h2>')).toBe('## Sub'));
    it('h3', () => expect(md('<h3>Sub</h3>')).toBe('### Sub'));
    it('h4', () => expect(md('<h4>Sub</h4>')).toBe('#### Sub'));
    it('h5', () => expect(md('<h5>Sub</h5>')).toBe('##### Sub'));
    it('h6', () => expect(md('<h6>Sub</h6>')).toBe('###### Sub'));
});

describe('paragraphs', () => {
    it('wraps content and adds blank line', () => {
        expect(md('<p>Hello</p>')).toBe('Hello');
    });

    it('two paragraphs separated by blank line', () => {
        expect(md('<p>First</p><p>Second</p>')).toBe('First\n\nSecond');
    });
});

describe('hr and br', () => {
    it('br becomes newline', () => {
        const div = document.createElement('div');
        div.appendChild(document.createTextNode('a'));
        div.appendChild(document.createElement('br'));
        div.appendChild(document.createTextNode('b'));
        expect(htmlToMarkdown(div)).toBe('a\nb');
    });

    it('hr becomes ---', () => expect(md('<hr>')).toBe('---'));
});

// ─── Inline formatting ────────────────────────────────────────────────────────

describe('inline formatting', () => {
    it('strong', () => expect(md('<strong>bold</strong>')).toBe('**bold**'));
    it('b', ()      => expect(md('<b>bold</b>')).toBe('**bold**'));
    it('em', () =>    expect(md('<em>italic</em>')).toBe('*italic*'));
    it('i', () =>     expect(md('<i>italic</i>')).toBe('*italic*'));
    it('del', () =>   expect(md('<del>struck</del>')).toBe('~~struck~~'));
    it('s', () =>     expect(md('<s>struck</s>')).toBe('~~struck~~'));
    it('nested bold+italic', () =>
        expect(md('<strong><em>both</em></strong>')).toBe('***both***'));
});

// ─── Code ─────────────────────────────────────────────────────────────────────

describe('code', () => {
    it('inline code', () => expect(md('<code>x = 1</code>')).toBe('`x = 1`'));

    it('fenced code block without language', () => {
        expect(md('<pre><code>let x = 1;</code></pre>')).toBe('```\nlet x = 1;\n```');
    });

    it('fenced code block with language class', () => {
        expect(md('<pre><code class="language-python">x = 1</code></pre>'))
            .toBe('```python\nx = 1\n```');
    });
});

// ─── Links ────────────────────────────────────────────────────────────────────

describe('links', () => {
    it('external link', () =>
        expect(md('<a href="https://example.com">click</a>')).toBe('[click](https://example.com)'));

    it('anchor-only href becomes plain text', () =>
        expect(md('<a href="#section">jump</a>')).toBe('jump'));

    it('empty href becomes plain text', () =>
        expect(md('<a href="">label</a>')).toBe('label'));
});

// ─── Lists ────────────────────────────────────────────────────────────────────

describe('unordered list', () => {
    it('single item', () => expect(md('<ul><li>one</li></ul>')).toBe('- one'));

    it('multiple items', () =>
        expect(md('<ul><li>a</li><li>b</li><li>c</li></ul>')).toBe('- a\n- b\n- c'));
});

describe('ordered list', () => {
    it('single item', () => expect(md('<ol><li>first</li></ol>')).toBe('1. first'));

    it('multiple items numbered correctly', () =>
        expect(md('<ol><li>x</li><li>y</li></ol>')).toBe('1. x\n2. y'));
});

// ─── Blockquote ───────────────────────────────────────────────────────────────

describe('blockquote', () => {
    it('prefixes each line with >', () =>
        expect(md('<blockquote>quote text</blockquote>')).toBe('> quote text'));
});

// ─── Table ────────────────────────────────────────────────────────────────────

describe('table', () => {
    it('renders header + separator + rows', () => {
        const html = `
            <table>
              <tr><th>Name</th><th>Value</th></tr>
              <tr><td>foo</td><td>1</td></tr>
            </table>`;
        expect(md(html)).toBe('| Name | Value |\n| --- | --- |\n| foo | 1 |');
    });

    it('escapes pipe characters in cells', () => {
        const html = '<table><tr><th>a|b</th></tr></table>';
        expect(md(html)).toBe('| a\\|b |\n| --- |');
    });
});

// ─── Skipped elements ─────────────────────────────────────────────────────────

describe('skipped elements', () => {
    it('style tag produces no output', () =>
        expect(md('<style>body{color:red}</style>')).toBe(''));

    it('script tag produces no output', () =>
        expect(md('<script>alert(1)</script>')).toBe(''));
});

// ─── Math elements ────────────────────────────────────────────────────────────

describe('KaTeX inline math', () => {
    beforeEach(() => { document.body.innerHTML = ''; });

    it('converts to $…$', () => {
        const el = makeKatexInline('x^2');
        expect(mdMath(el)).toBe('$x^2$');
    });

    it('empty annotation produces empty string', () => {
        const el = makeKatexInline('');
        expect(mdMath(el)).toBe('');
    });

    it('trims whitespace in annotation', () => {
        const el = makeKatexInline('  E=mc^2  ');
        expect(mdMath(el)).toBe('$E=mc^2$');
    });
});

describe('KaTeX block math', () => {
    it('converts to $$…$$', () => {
        const el = makeKatexDisplay('\\frac{a}{b}');
        expect(mdMath(el).trim()).toBe('$$\\frac{a}{b}$$');
    });

    it('.katex-display takes priority over nested .katex', () => {
        // The display element contains a .katex child — should not produce
        // double output.
        const el = makeKatexDisplay('x+y');
        const result = mdMath(el);
        expect((result.match(/\$\$/g) ?? []).length).toBe(2); // exactly one $$…$$ pair
        expect(result.trim()).toBe('$$x+y$$');
    });

    // Regression test: real ChatGPT skips the .katex-display wrapper and
    // puts <math display="block"> directly inside .katex — found via live
    // testing against the actual site. Was mis-detected as inline ($…$).
    it('detects block math from a ChatGPT-style .katex > math[display="block"] structure', () => {
        const katex = document.createElement('span');
        katex.className = 'katex';
        const math = document.createElement('math');
        math.setAttribute('display', 'block');
        const ann = document.createElement('annotation');
        ann.setAttribute('encoding', 'application/x-tex');
        ann.textContent = 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}';
        math.appendChild(ann);
        katex.appendChild(math);

        expect(mdMath(katex).trim()).toBe('$$x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$$');
    });
});

describe('MathJax container', () => {
    it('inline mjx-container → $…$', () => {
        const el = document.createElement('mjx-container');
        const ann = document.createElement('annotation');
        ann.setAttribute('encoding', 'application/x-tex');
        ann.textContent = 'E=mc^2';
        el.appendChild(ann);
        expect(mdMath(el)).toBe('$E=mc^2$');
    });

    it('display mjx-container → $$…$$', () => {
        const el = document.createElement('mjx-container');
        el.setAttribute('display', 'true');
        const ann = document.createElement('annotation');
        ann.setAttribute('encoding', 'application/x-tex');
        ann.textContent = 'E=mc^2';
        el.appendChild(ann);
        expect(mdMath(el).trim()).toBe('$$E=mc^2$$');
    });
});

// ─── Mixed content ────────────────────────────────────────────────────────────

describe('mixed content', () => {
    it('paragraph with inline math', () => {
        const div = document.createElement('div');
        const p = document.createElement('p');
        p.appendChild(document.createTextNode('The equation '));
        p.appendChild(makeKatexInline('x^2'));
        p.appendChild(document.createTextNode(' is quadratic.'));
        div.appendChild(p);
        const result = mdMath(div).trim();
        expect(result).toBe('The equation $x^2$ is quadratic.');
    });

    it('paragraph followed by block math', () => {
        const div = document.createElement('div');
        const p = document.createElement('p');
        p.textContent = 'Integrate:';
        div.appendChild(p);
        div.appendChild(makeKatexDisplay('\\int_0^1 x\\,dx'));
        const result = mdMath(div).trim().replace(/\n{3,}/g, '\n\n');
        expect(result).toBe('Integrate:\n\n$$\\int_0^1 x\\,dx$$');
    });

    it('bold text inside a paragraph', () =>
        expect(md('<p>This is <strong>important</strong>.</p>'))
            .toBe('This is **important**.'));
});

// ─── hitFor contract ──────────────────────────────────────────────────────────

describe('hitFor', () => {
    const tidy = (s: string) => s.trim().replace(/\n{3,}/g, '\n\n');

    it('math roots are recognised only via hitFor — no class-name sniffing, annotation never leaks', () => {
        const el = makeKatexInline('x^2');
        expect(htmlToMarkdown(el)).toBe('');
        const display = makeKatexDisplay('x^2');
        expect(htmlToMarkdown(display)).toBe('');
    });

    it('formats the hit latex/isBlock instead of the element contents', () => {
        const div = parse('<p>a <span id="m">VISIBLE</span> b</p><div id="d">SHOWN</div>');
        const m = div.querySelector('#m')!;
        const d = div.querySelector('#d')!;
        const hits = new Map([[m, fakeHit(m, 'x', false)], [d, fakeHit(d, 'y', true)]]);
        expect(tidy(htmlToMarkdown(div, el => hits.get(el)))).toBe('a $x$ b\n\n$$y$$');
    });

    it('an element without a hit is walked as ordinary HTML; stray annotations are suppressed', () => {
        const div = parse('<p>see <math><mi>q</mi><annotation encoding="application/x-tex">q</annotation></math> here</p>');
        expect(htmlToMarkdown(div, () => undefined).trim()).toBe('see q here');
    });

    it('is threaded through list items and table cells', () => {
        const div = parse('<ul><li>item <span class="m">L</span></li></ul><table><tr><th>h</th></tr><tr><td><span class="m">T</span></td></tr></table>');
        const [l, t] = Array.from(div.querySelectorAll('.m'));
        const hits = new Map([[l, fakeHit(l, 'a', false)], [t, fakeHit(t, 'b', false)]]);
        expect(tidy(htmlToMarkdown(div, el => hits.get(el)))).toBe('- item $a$\n| h |\n| --- |\n| $b$ |');
    });

    it('is threaded through nested inline formatting', () => {
        const div = parse('<p><strong>bold <span class="m">M</span></strong></p>');
        const m = div.querySelector('.m')!;
        expect(htmlToMarkdown(div, el => el === m ? fakeHit(m, 'z', false) : undefined).trim()).toBe('**bold $z$**');
    });
});

describe('htmlToMarkdown — a script that is an equation root', () => {
    it('renders the hit of a <script> root instead of skipping it', () => {
        const div = document.createElement('div');
        div.innerHTML = 'a <script type="math/tex">x^2</script> b <script>var x;</script>';
        const script = div.querySelector('script')!;
        const hit = { root: script, companions: [], latex: 'x^2', isBlock: false, fidelity: 'exact' as const, adapter: 'mathjax2', notes: [] };
        expect(htmlToMarkdown(div, el => (el === script ? hit : undefined))).toBe('a $x^2$ b ');
    });
});
