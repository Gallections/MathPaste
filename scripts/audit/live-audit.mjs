// Runs page-audit.ts against live math pages in headless Chromium.
// Usage: node scripts/audit/live-audit.mjs <out.json> [url ...]
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PAGES = [
    'https://en.wikipedia.org/wiki/Quadratic_formula',
    'https://en.wikipedia.org/wiki/Fourier_transform',
    'https://en.wikipedia.org/wiki/Thermal_conduction',
    'https://en.wikipedia.org/wiki/Matrix_(mathematics)',
    'https://arxiv.org/html/1706.03762v7',
    'https://arxiv.org/html/2310.06825v1',
    'https://mathoverflow.net/questions/7584/',
    'https://mathoverflow.net/questions/1890/',
    'https://proofwiki.org/wiki/Quadratic_Formula',
    'https://proofwiki.org/wiki/Euler%27s_Formula',
    'https://brilliant.org/wiki/quadratic-formula/',
    'https://brilliant.org/wiki/eulers-formula/',
    'https://katex.org/',
    'https://www.mathjax.org/#demo',
    'https://ncatlab.org/nlab/show/category',
    'https://jupyterbook.org/en/stable/content/math.html',
    'https://github.com/github/docs/blob/main/content/get-started/writing-on-github/working-with-advanced-formatting/writing-mathematical-expressions.md',
    'https://openstax.org/books/calculus-volume-1/pages/3-3-differentiation-rules',
    'https://mathworld.wolfram.com/QuadraticEquation.html',
    'https://www.physicsforums.com/insights/a-short-guide-to-latex/',
    'https://tutorial.math.lamar.edu/classes/calci/DerivativeIntro.aspx',
    'https://www.overleaf.com/learn/latex/Mathematical_expressions',
];

const { outputFiles } = await build({
    entryPoints: [join(here, 'page-audit.ts')], bundle: true, format: 'iife', write: false, target: 'chrome120',
});
const bundle = outputFiles[0].text;

const pages = process.argv.length > 3 ? process.argv.slice(3) : DEFAULT_PAGES;
const browser = await chromium.launch({ channel: 'chromium' });
const context = await browser.newContext({ bypassCSP: true, viewport: { width: 1280, height: 900 } });
const results = {};
for (const url of pages) {
    const page = await context.newPage();
    try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000); // MathJax typesetting
        await page.addScriptTag({ content: bundle });
        const r = await page.evaluate(() => window.__mpAudit());
        results[url] = r;
        console.log(`${String(r.hits).padStart(5)} hits  ${String(r.blockMismatchCount).padStart(3)} blk≠  ${String(r.nullCount).padStart(3)} null  ${String(r.unclaimedCount).padStart(3)} unclaimed  ${String(r.junk.length).padStart(2)} junk  ${r.duplicates} dup  ${url}`);
    } catch (e) {
        results[url] = { error: e.message.split('\n')[0] };
        console.log(`  ERR  ${url}  ${e.message.split('\n')[0]}`);
    }
    await page.close();
}
await browser.close();
writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
