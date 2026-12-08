// Output-format audit over the harvested corpus (exact LaTeX in, formatted out).
// Skipped unless CORPUS is set:
//   CORPUS=path/corpus.json OUT=path/report.json npx vitest run scripts/audit/outputs
// The accuracy rule: a misconversion is acceptable only when acknowledged
// (the converter's `degraded` list is non-empty, which raises the warning).
// So the audit counts SILENT problems — wrong output with nothing reported.
//   Word (MathML): our MathML vs KaTeX's own MathML for the same source,
//                  compared structurally (layout elements + glyphs).
//   Typst / AsciiMath: no reference renderer available here, so: crashes,
//                  empty output, and raw LaTeX commands leaking through unreported.
import { describe, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { latexToMathMLReport } from '../../src/latexToMathML';
import { latexToTypst } from '../../src/latexToTypst';
import { latexToAsciiMath } from '../../src/latexToAsciiMath';
import { render } from '../../src/testHelpers/katexRoundtrip';

interface Item { tex: string; display: boolean; kind: string; url: string }

const STRUCT: Record<string, string> = {
    mfrac: 'frac', msqrt: 'sqrt', mroot: 'root', msub: '_', munder: '_', msup: '^', mover: '^',
    msubsup: '_^', munderover: '_^', mtable: 'table', mtr: 'tr',
};
const SKIP = new Set(['annotation', 'annotation-xml', 'mspace', 'mphantom']);
const INVISIBLE = /[\s⁡-⁤​ ]/g;
const SAME: Record<string, string> = { '−': '-', '′': "'", '∣': '|', 'ˉ': '¯', '‾': '¯', 'ˆ': '^', '˜': '~', '⃗': '→', '∶': ':' };

/** Layout skeleton plus glyphs; accents (mover accent="true") are kept distinct from superscripts. */
function signature(el: Element): string[] {
    const out: string[] = [];
    const walk = (e: Element) => {
        const name = e.localName;
        if (SKIP.has(name)) return;
        if (name === 'semantics') { if (e.children[0]) walk(e.children[0]); return; }
        if (name === 'mtd' && !(e.textContent ?? '').replace(INVISIBLE, '')) return; // KaTeX glue/eqn-number cells
        const tag = name === 'mover' && e.getAttribute('accent') === 'true' ? 'acc' : STRUCT[name];
        if (tag) out.push(`<${tag}`);
        if (e.children.length === 0) {
            for (const ch of (e.textContent ?? '').replace(INVISIBLE, '')) out.push(SAME[ch] ?? ch);
        } else for (const c of Array.from(e.children)) walk(c);
        if (tag) out.push('>');
    };
    walk(el);
    return out;
}

function firstDiff(a: string[], b: string[]): string {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (a[i] !== b[i]) return `#${i}: ${a.slice(Math.max(0, i - 3), i + 3).join(' ')}  vs  ${b.slice(Math.max(0, i - 3), i + 3).join(' ')}`;
    }
    return '';
}

/** A LaTeX control word surviving into Typst/AsciiMath output. */
const LEAK = /\\[a-zA-Z]{2,}/;

describe.skipIf(!process.env.CORPUS)('output-format audit', () => {
    it('runs', () => {
        const items: Item[] = JSON.parse(readFileSync(process.env.CORPUS!, 'utf8'));
        const word = { tested: 0, silent: [] as unknown[], flagged: 0 };
        const typst = { crash: [] as unknown[], empty: [] as unknown[], silentLeak: [] as unknown[], flagged: 0 };
        const ascii = { crash: [] as unknown[], empty: [] as unknown[], silentLeak: [] as unknown[], flagged: 0 };
        const host = document.createElement('div');
        for (const it of items) {
            const ref = render(it.tex, it.display, 'mathml', '19')?.querySelector('math');
            if (!ref) continue; // KaTeX rejects the source: no reference, and not valid input anyway
            word.tested++;
            try {
                const { xml, degraded } = latexToMathMLReport(it.tex, it.display);
                host.innerHTML = xml;
                const ours = host.querySelector('math');
                const diff = ours ? firstDiff(signature(ref), signature(ours)) : 'no <math> produced';
                if (diff && degraded.length === 0) word.silent.push({ tex: it.tex, diff });
                if (degraded.length) word.flagged++;
            } catch (e) {
                word.silent.push({ tex: it.tex, diff: `THROW ${String(e).slice(0, 100)}` });
            }
            for (const [fmt, convert, bucket] of [['typst', latexToTypst, typst], ['ascii', latexToAsciiMath, ascii]] as const) {
                try {
                    const { text, degraded } = convert(it.tex);
                    if (degraded.length) bucket.flagged++;
                    if (!text.trim()) bucket.empty.push(it.tex);
                    else if (LEAK.test(text) && degraded.length === 0) bucket.silentLeak.push({ tex: it.tex, out: text.slice(0, 120) });
                } catch (e) {
                    bucket.crash.push({ fmt, tex: it.tex, err: String(e).slice(0, 100) });
                }
            }
        }
        const summary = {
            word: { tested: word.tested, silent: word.silent.length, flagged: word.flagged },
            typst: { crash: typst.crash.length, empty: typst.empty.length, silentLeak: typst.silentLeak.length, flagged: typst.flagged },
            ascii: { crash: ascii.crash.length, empty: ascii.empty.length, silentLeak: ascii.silentLeak.length, flagged: ascii.flagged },
        };
        console.log(JSON.stringify(summary));
        writeFileSync(process.env.OUT ?? 'outputs-report.json', JSON.stringify({ summary, word, typst, ascii }, null, 1));
    }, 900_000);
});
