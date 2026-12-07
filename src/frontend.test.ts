import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CopyReport } from './renderers/types';

// frontend.ts runs module-level side effects on import (generation-guarded
// init, storage reads, MutationObserver), so chrome is stubbed before import
// and each test gets a fresh module instance.
function mockChrome(store: Record<string, unknown> = {}) {
    return {
        runtime: { getURL: vi.fn((p: string) => p) },
        storage: {
            local: {
                get: vi.fn(() => Promise.resolve(store)),
                set: vi.fn(() => Promise.resolve()),
            },
            onChanged: { addListener: vi.fn() },
        },
    };
}

async function loadFrontend(store: Record<string, unknown> = {}) {
    vi.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window as any).__mathpasteFrontendGeneration;
    vi.stubGlobal('chrome', mockChrome(store));
    const mod = await import('./frontend');
    await vi.advanceTimersByTimeAsync(0);
    return mod;
}

const report = (over: Partial<CopyReport> = {}): CopyReport => ({
    formatId: 'math_paste_LaTex', total: 3, exact: 1, approx: 2, unconverted: 0, notes: [], ...over,
});

const dispatch = (r: CopyReport) =>
    window.dispatchEvent(new CustomEvent('mathpaste:copy-report', { detail: r }));

const host = () => document.getElementById('toggle-options-container');
const pill = () => host()?.shadowRoot?.getElementById('toggle-math-paste') ?? null;
const label = () => host()?.shadowRoot?.getElementById('mp-label') ?? null;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
    window.matchMedia = (() => ({ matches: false, addEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    document.body.innerHTML = '';
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('formatReportMessage', () => {
    it('reports approximated equations', async () => {
        const { formatReportMessage } = await loadFrontend();
        expect(formatReportMessage(report({ total: 5, exact: 3, approx: 2 }))).toBe('2 of 5 equations approximated');
    });

    it('reports unconverted equations with pluralisation', async () => {
        const { formatReportMessage } = await loadFrontend();
        expect(formatReportMessage(report({ total: 1, exact: 0, approx: 0, unconverted: 1 })))
            .toBe('1 equation not converted — copied as shown');
        expect(formatReportMessage(report({ total: 2, exact: 0, approx: 0, unconverted: 2 })))
            .toBe('2 equations not converted — copied as shown');
    });

    it('joins both sentences with a middle dot', async () => {
        const { formatReportMessage } = await loadFrontend();
        expect(formatReportMessage(report({ total: 4, exact: 1, approx: 2, unconverted: 1 })))
            .toBe('2 of 4 equations approximated · 1 equation not converted — copied as shown');
    });

    it('returns null when everything is exact', async () => {
        const { formatReportMessage } = await loadFrontend();
        expect(formatReportMessage(report({ total: 2, exact: 2, approx: 0 }))).toBeNull();
    });
});

describe('pill warning', () => {
    it('shows the message and first note, then clears after 4000 ms', async () => {
        await loadFrontend({ mathpaste_format: 'math_paste_LaTex' });
        expect(pill()).not.toBeNull();
        expect(label()!.textContent).toBe('TEX');

        dispatch(report({ notes: ['uses unsupported `\\foo`', 'second'] }));
        expect(pill()!.classList.contains('mp-warn')).toBe(true);
        expect(label()!.textContent).toBe('2 of 3 equations approximated');
        const note = host()!.shadowRoot!.getElementById('mp-note')!;
        expect(note.textContent).toBe('uses unsupported `\\foo`');
        expect(note.hidden).toBe(false);
        expect(pill()!.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
        expect(document.getElementById('mathpaste-toast')).toBeNull();

        vi.advanceTimersByTime(3999);
        expect(pill()!.classList.contains('mp-warn')).toBe(true);
        vi.advanceTimersByTime(1);
        expect(pill()!.classList.contains('mp-warn')).toBe(false);
        expect(label()!.textContent).toBe('TEX');
        expect(note.hidden).toBe(true);
    });

    it('restarts the timer on a new report', async () => {
        await loadFrontend({ mathpaste_format: 'math_paste_LaTex' });
        dispatch(report());
        vi.advanceTimersByTime(3000);
        dispatch(report({ total: 9, approx: 4 }));
        vi.advanceTimersByTime(3000);
        expect(pill()!.classList.contains('mp-warn')).toBe(true);
        expect(label()!.textContent).toBe('4 of 9 equations approximated');
        vi.advanceTimersByTime(1000);
        expect(pill()!.classList.contains('mp-warn')).toBe(false);
    });

    it('ignores exact reports', async () => {
        await loadFrontend();
        dispatch(report({ approx: 0, exact: 3 }));
        expect(pill()!.classList.contains('mp-warn')).toBe(false);
        expect(document.getElementById('mathpaste-toast')).toBeNull();
    });

    it('does not stack listeners across re-initialisation', async () => {
        await loadFrontend({ mathpaste_ui_enabled: false });
        const old = (window as unknown as Record<string, unknown>).__mathpasteReportListener;
        expect(typeof old).toBe('function');
        const spy = vi.spyOn(window, 'removeEventListener');
        await loadFrontend({ mathpaste_ui_enabled: false });
        expect(spy).toHaveBeenCalledWith('mathpaste:copy-report', old);

        const appendSpy = vi.spyOn(document.body, 'appendChild');
        dispatch(report());
        const toastAppends = appendSpy.mock.calls.filter(([n]) => (n as HTMLElement).id === 'mathpaste-toast');
        expect(toastAppends.length).toBe(1);
    });

    it('restores the new pill label when the host is rebuilt during a warning', async () => {
        await loadFrontend({ mathpaste_format: 'math_paste_LaTex' });
        dispatch(report());
        host()!.remove();
        await vi.advanceTimersByTimeAsync(0); // MutationObserver -> inject()
        await vi.advanceTimersByTimeAsync(0);
        expect(pill()).not.toBeNull();
        vi.advanceTimersByTime(4000);
        expect(label()!.textContent).toBe('TEX');
        expect(pill()!.classList.contains('mp-warn')).toBe(false);
    });
});

describe('toast', () => {
    it('appears when the pill is hidden by the close button, replaces itself, and is removed after 4000 ms', async () => {
        await loadFrontend();
        host()!.style.display = 'none';

        dispatch(report({ notes: ['reconstructed from rendered layout'] }));
        const toast = document.getElementById('mathpaste-toast')!;
        expect(toast).not.toBeNull();
        expect(toast.shadowRoot).not.toBeNull();
        expect(toast.shadowRoot!.textContent).toContain('2 of 3 equations approximated');
        expect(toast.shadowRoot!.textContent).toContain('reconstructed from rendered layout');
        expect(toast.shadowRoot!.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();

        vi.advanceTimersByTime(2000);
        dispatch(report({ total: 7, approx: 1 }));
        expect(document.querySelectorAll('#mathpaste-toast').length).toBe(1);
        vi.advanceTimersByTime(3999);
        expect(document.getElementById('mathpaste-toast')).not.toBeNull();
        vi.advanceTimersByTime(1);
        expect(document.getElementById('mathpaste-toast')).toBeNull();
    });

    it('appears when the UI is disabled (no pill)', async () => {
        await loadFrontend({ mathpaste_ui_enabled: false });
        expect(host()).toBeNull();
        dispatch(report({ approx: 0, unconverted: 1 }));
        const toast = document.getElementById('mathpaste-toast')!;
        expect(toast.shadowRoot!.textContent).toContain('1 equation not converted');
        vi.advanceTimersByTime(4000);
        expect(document.getElementById('mathpaste-toast')).toBeNull();
    });

    it('resolves the dark theme like the pill', async () => {
        await loadFrontend({ mathpaste_ui_enabled: false, mathpaste_theme: 'dark' });
        dispatch(report());
        await vi.advanceTimersByTimeAsync(0);
        expect(document.getElementById('mathpaste-toast')!.dataset.theme).toBe('dark');
    });
});
