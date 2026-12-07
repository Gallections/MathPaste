import { vi } from 'vitest';

/** Minimal stand-in for DataTransfer (jsdom doesn't implement it). */
export class FakeDataTransfer {
    private data = new Map<string, string>();
    setData(type: string, value: string) { this.data.set(type, value); }
    getData(type: string) { return this.data.get(type) ?? ''; }
}

export function makeCopyEvent(dt: FakeDataTransfer): ClipboardEvent {
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: dt, configurable: true });
    return event as unknown as ClipboardEvent;
}

export function mockChromeWithFormat(formatId: string) {
    return {
        storage: {
            local: {
                get: vi.fn((key: string) => {
                    if (key === 'mathpaste_format') return Promise.resolve({ mathpaste_format: formatId });
                    if (key === 'mathpaste_functionality_enabled') return Promise.resolve({ mathpaste_functionality_enabled: true });
                    return Promise.resolve({});
                }),
                set: vi.fn(() => Promise.resolve()),
            },
            onChanged: { addListener: vi.fn() },
        },
    };
}

const MATHPASTE_GLOBALS = ['__mathpasteGeneration', '__mathpasteListener', '__mathpasteCurrentFormat',
                           '__mathpasteIsActive', '__mathpasteOptionToFunction'] as const;

type MathpasteWindow = Window & Partial<Record<(typeof MATHPASTE_GLOBALS)[number], unknown>>;

export function resetMathpasteGlobals() {
    document.body.innerHTML = '';
    const win = window as MathpasteWindow;
    // Detach the previous load's listener so stale listeners don't accumulate
    // across loads (copy.ts registers in the capture phase; older versions
    // used bubble — remove both).
    const listener = win.__mathpasteListener;
    if (typeof listener === 'function') {
        document.removeEventListener('copy', listener as EventListener, { capture: true });
        document.removeEventListener('copy', listener as EventListener);
    }
    for (const key of MATHPASTE_GLOBALS) {
        delete win[key];
    }
}

export async function loadCopyAndWaitForListener(formatId: string) {
    const addSpy = vi.spyOn(document, 'addEventListener');
    try {
        vi.resetModules();
        vi.stubGlobal('chrome', mockChromeWithFormat(formatId));
        const mod = await import('../copy');
        const registered = () => addSpy.mock.calls.some(c => c[0] === 'copy');
        for (let i = 0; i < 50 && !registered(); i++) {
            await new Promise(r => setTimeout(r, 0));
        }
        if (!registered()) {
            throw new Error(`copyHarness: copy.ts never registered its "copy" listener (format ${formatId})`);
        }
        return mod;
    } finally {
        addSpy.mockRestore();
    }
}

/**
 * Loads copy.ts with `formatId` configured, puts `html` in document.body,
 * selects it (whole body, or — when selectAll is false — from inside the first
 * `.katex-html` text node to the end of the body), dispatches a copy event and
 * reports what the pipeline wrote.
 */
export async function copyWith(formatId: string, html: string, selectAll = true):
    Promise<{ plain: string; html: string; prevented: boolean }> {
    resetMathpasteGlobals();
    await loadCopyAndWaitForListener(formatId);
    document.body.innerHTML = html;

    const range = document.createRange();
    if (selectAll) {
        range.selectNodeContents(document.body);
    } else {
        const walker = document.createTreeWalker(
            document.querySelector('.katex-html') ?? document.body, NodeFilter.SHOW_TEXT);
        const first = walker.nextNode() as Text | null;
        if (first) range.setStart(first, 0); else range.setStart(document.body, 0);
        range.setEnd(document.body, document.body.childNodes.length);
    }
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    const dt = new FakeDataTransfer();
    const event = makeCopyEvent(dt);
    document.dispatchEvent(event);
    sel.removeAllRanges();
    return { plain: dt.getData('text/plain'), html: dt.getData('text/html'), prevented: event.defaultPrevented };
}
