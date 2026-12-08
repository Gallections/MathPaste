// Differential audit of the reconstruction paths over a harvested corpus.
// Skipped unless CORPUS points at a harvest.mjs JSON file:
//   CORPUS=path/corpus.json OUT=path/report.json [KV=16|19] npx vitest run scripts/audit
// HTML path: KaTeX HTML-only render → katexHtmlToLatex → re-render.
// MathML path: KaTeX MathML render, TeX annotation stripped → mathmlToLatex → re-render.
// Both compare glyph-by-glyph signatures against the original HTML render.
import { describe, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { katexHtmlToLatex } from '../../src/katexHtmlToLatex';
import { mathmlToLatex } from '../../src/mathmlToLatex';
import { render, roundTrip, type KatexVersion } from '../../src/testHelpers/katexRoundtrip';

interface Item { tex: string; display: boolean; kind: string; url: string }
interface Failure { tex: string; rec: string; diff: string; url: string; display: boolean }

const corpusPath = process.env.CORPUS;
const version = (process.env.KV ?? '19') as KatexVersion;

function mathmlConvert(display: boolean, tex: string): (original: Element) => string {
    return () => {
        const math = render(tex, display, 'mathml', version)?.querySelector('math');
        if (!math) return '';
        math.querySelectorAll('annotation').forEach(a => a.remove());
        return mathmlToLatex(math).latex;
    };
}

describe.skipIf(!corpusPath)('reconstruction round-trip audit', () => {
    it('runs', () => {
        const items: Item[] = JSON.parse(readFileSync(corpusPath!, 'utf8'));
        const fails: Record<'html' | 'mathml', Failure[]> = { html: [], mathml: [] };
        const crash: unknown[] = [];
        let tested = 0;
        for (const it of items) {
            for (const [path, convert] of [['html', katexHtmlToLatex], ['mathml', mathmlConvert(it.display, it.tex)]] as const) {
                try {
                    const r = roundTrip(it.tex, it.display, version, convert);
                    if (!r) break;
                    if (path === 'html') tested++;
                    if (!r.ok) fails[path].push({ tex: it.tex, rec: r.rec, diff: r.diff, url: it.url, display: it.display });
                } catch (e) {
                    crash.push({ path, tex: it.tex, err: String(e) });
                }
            }
        }
        const summary = { version, tested, htmlBad: fails.html.length, mmlBad: fails.mathml.length, crash: crash.length };
        console.log(JSON.stringify(summary));
        writeFileSync(process.env.OUT ?? 'roundtrip-report.json', JSON.stringify({ summary, crash, ...fails }, null, 1));
    }, 900_000);
});
