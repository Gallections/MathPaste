// Harvests real-world TeX sources from live math pages into a JSON corpus,
// for differential testing of the reconstruction converters.
// Usage: node scripts/audit/harvest.mjs <out.json>
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const PAGES = [
    'https://katex.org/docs/supported',
    'https://katex.org/docs/support_table',
    ...[
        'Fourier_transform', 'Maxwell%27s_equations', 'Navier%E2%80%93Stokes_equations',
        'Schr%C3%B6dinger_equation', 'Matrix_(mathematics)', 'Taylor_series', 'Bessel_function',
        'Lorentz_transformation', 'Euler%E2%80%93Lagrange_equation', 'Gaussian_integral',
        'Riemann_zeta_function', 'Cauchy%27s_integral_formula', 'Laplace_transform',
        'Normal_distribution', 'Black%E2%80%93Scholes_model', 'Einstein_field_equations',
        'Quadratic_formula', 'Thermal_conduction', 'Determinant', 'Binomial_theorem',
        'Stokes%27_theorem', 'Hamiltonian_mechanics', 'Bayes%27_theorem', 'Big_O_notation',
        'Set-builder_notation', 'Continued_fraction', 'Tensor', 'Dirac_equation',
        'Quantum_harmonic_oscillator', 'Kalman_filter', 'Fast_Fourier_transform',
        'Group_(mathematics)', 'Spherical_harmonics', 'Gamma_function', 'Piecewise',
    ].map(p => `https://en.wikipedia.org/wiki/${p}`),
    'https://arxiv.org/html/1706.03762v7',
    'https://arxiv.org/html/2310.06825v1',
    'https://mathoverflow.net/questions/7584/',
    'https://mathoverflow.net/questions/1890/',
    'https://brilliant.org/wiki/quadratic-formula/',
    'https://brilliant.org/wiki/eulers-formula/',
];

function collect() {
    const out = [];
    const push = (tex, display, kind) => {
        tex = (tex ?? '').trim();
        if (tex && tex.length < 600) out.push({ tex, display, kind });
    };
    for (const a of document.querySelectorAll('annotation[encoding="application/x-tex"]')) {
        const m = a.closest('math');
        push(a.textContent, m?.getAttribute('display') === 'block', 'annotation');
    }
    for (const m of document.querySelectorAll('math[data-mw]')) {
        try {
            push(JSON.parse(m.getAttribute('data-mw')).body.extsrc, m.classList.contains('mwe-math-element-block'), 'wikipedia');
        } catch { /* not a math extension node */ }
    }
    for (const s of document.querySelectorAll('script[type^="math/tex"]')) {
        push(s.textContent, /mode=display/.test(s.type), 'mj2-script');
    }
    // katex.org docs list sources in <code> next to rendered output
    if (location.host === 'katex.org') {
        for (const c of document.querySelectorAll('td code, pre code')) push(c.textContent, false, 'katex-doc');
    }
    return out;
}

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage();
const corpus = [];
for (const url of PAGES) {
    try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(2500);
        const items = await page.evaluate(collect);
        for (const it of items) corpus.push({ ...it, url });
        console.log(`${items.length.toString().padStart(5)}  ${url}`);
    } catch (e) {
        console.log(`  ERR  ${url}  ${e.message.split('\n')[0]}`);
    }
}
await browser.close();
const seen = new Set();
const unique = corpus.filter(c => !seen.has(c.tex) && seen.add(c.tex));
writeFileSync(process.argv[2], JSON.stringify(unique, null, 1));
console.log(`total ${corpus.length}, unique ${unique.length}`);
