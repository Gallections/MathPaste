// Real-browser harness: loads the built extension (dist/) into Chromium and
// performs real copy events on live sites. Cases live in live-cases.json.
import { chromium } from 'playwright';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist');
const cases = JSON.parse(readFileSync(join(here, 'live-cases.json'), 'utf8'));

class NoServiceWorker extends Error {}

async function launch(userDataDir, headless) {
  const args = [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`];
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...(headless ? { channel: 'chromium' } : { headless: false }),
    args,
  });
  try {
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    return { context, sw };
  } catch (e) {
    await context.close();
    throw new NoServiceWorker(e.message);
  }
}

// Runs in the page's main world; dispatches a copy event on the selection.
// With `startInside`, the selection starts at the first text node inside that
// selector (within `selector`'s element) — a partial selection, like a drag
// that begins mid-equation — and still ends at the end of the element.
function copyInPage([selector, startInside]) {
  const el = document.querySelector(selector);
  if (!el) return { error: `selector not found: ${selector}` };
  const range = document.createRange();
  range.selectNodeContents(el);
  if (startInside) {
    const inner = el.querySelector(startInside);
    const first = inner && document.createTreeWalker(inner, NodeFilter.SHOW_TEXT).nextNode();
    if (!first) return { error: `startInside not found: ${startInside}` };
    range.setStart(first, 0);
  }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const anchor = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
  const clipboardData = new DataTransfer();
  anchor.dispatchEvent(
    new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }),
  );
  return { text: clipboardData.getData('text/plain') };
}

const dirs = [];
const newProfile = () => {
  const d = mkdtempSync(join(tmpdir(), 'mathpaste-live-'));
  dirs.push(d);
  return d;
};

try {
  if (cases.length === 0) throw new Error('no cases in live-cases.json');
  let session;
  try {
    session = await launch(newProfile(), true);
  } catch (e) {
    if (!(e instanceof NoServiceWorker)) throw e;
    console.warn(`extension service worker did not appear in new headless (${e.message}); retrying headed`);
    session = await launch(newProfile(), false);
  }
  const { context, sw } = session;
  const results = [];
  for (const c of cases) {
    let ok = false;
    let detail = '';
    let skippable = false; // page blocked or selector absent: nothing to judge
    try {
      await sw.evaluate((f) => chrome.storage.local.set({ mathpaste_format: f }), c.format);
      const page = await context.newPage();
      await page.goto(c.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(6000);
      const blocked = page.url().includes('/sorry/');
      const r = await page.evaluate(copyInPage, [c.select, c.startInside]);
      await page.close();
      if (r.error) {
        detail = blocked ? `blocked by captcha; ${r.error}` : r.error;
        skippable = true;
      }
      else {
        ok = r.text.includes(c.expectText);
        detail = ok ? '' : `got: ${JSON.stringify(r.text.slice(0, 120))}`;
      }
    } catch (e) {
      detail = e.message.split('\n')[0];
    }
    results.push({ name: c.name, ok, detail, skip: !ok && skippable && c.optional === true });
  }
  for (const r of results) console.log(`${r.name.padEnd(30)} ${r.ok ? 'PASS' : r.skip ? 'SKIP (optional)' : 'FAIL'} ${r.detail}`);
  await context.close();
  process.exitCode = results.every((r) => r.ok || r.skip) ? 0 : 1;
} catch (e) {
  console.error(`live-check could not run: ${e.message}`);
  process.exitCode = 1;
} finally {
  for (const d of dirs) {
    try { rmSync(d, { recursive: true, force: true }); } catch {}
  }
}
