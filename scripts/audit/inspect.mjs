// Debug helper: lists the pipeline's roots inside one element of a live page.
// Usage: node scripts/audit/inspect.mjs <url> <css selector> [js expression to print]
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [url, selector, extra] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const { outputFiles } = await build({ entryPoints: [join(here, 'page-audit.ts')], bundle: true, format: 'iife', write: false, target: 'chrome120' });
const browser = await chromium.launch({ channel: 'chromium' });
const page = await (await browser.newContext({ bypassCSP: true })).newPage();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(3000);
await page.addScriptTag({ content: outputFiles[0].text });
console.log(JSON.stringify(await page.evaluate(s => window.__mpRoots(s), selector), null, 1));
if (extra) console.log(await page.evaluate(extra));
await browser.close();
