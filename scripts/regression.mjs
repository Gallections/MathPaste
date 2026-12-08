// Full regression suite: every check MathPaste has, compared against a
// recorded baseline (scripts/audit/baseline.json).
//
//   node scripts/regression.mjs                    run everything
//   node scripts/regression.mjs --offline          skip the live-network stages
//   node scripts/regression.mjs --update-baseline  accept current results as the baseline
//
// Stages
//   1. lint, typecheck, unit + snapshot tests, build
//   2. corpus round trip (KaTeX 0.16 and 0.19; HTML-only and MathML rebuilds):
//      a formula that rebuilt correctly in the baseline and now fails is a regression
//   3. live copy harness (built extension, real copy events on live sites)
//   4. live-page structural audit: new failed extractions / duplicates / junk
//      are regressions; display-vs-layout mismatches may not exceed the baseline
// Corpus and reports live in scripts/audit/.data/ (git-ignored); the corpus is
// harvested on first run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = join(root, 'scripts', 'audit', '.data');
const baselinePath = join(root, 'scripts', 'audit', 'baseline.json');
const args = new Set(process.argv.slice(2));
const offline = args.has('--offline');
const update = args.has('--update-baseline');
mkdirSync(data, { recursive: true });

const results = [];
const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 16);

function run(name, cmd, cmdArgs, env = {}) {
    process.stdout.write(`\n━━ ${name}\n`);
    const r = spawnSync(cmd, cmdArgs, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', shell: process.platform === 'win32' });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    return { ok: r.status === 0, out };
}

function record(name, ok, detail) {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `\n      ${detail.replace(/\n/g, '\n      ')}` : ''}`);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : { roundtrip: {}, live: {} };
const next = { roundtrip: {}, live: baseline.live ?? {} };

// ─── 1. static checks, unit tests, build ─────────────────────────────────────
for (const [name, cmdArgs] of [['lint', ['run', 'lint']], ['typecheck', ['exec', 'tsc', '--', '--noEmit']], ['build', ['run', 'build']]]) {
    const r = run(name, 'npm', cmdArgs);
    record(name, r.ok, r.ok ? '' : r.out.split('\n').filter(l => /error|warning|✖/i.test(l)).slice(0, 10).join('\n'));
}
{
    const r = run('unit + snapshot tests', 'npx', ['vitest', 'run']);
    const summary = /Tests\s+(.*)/.exec(r.out)?.[1] ?? '';
    record('unit + snapshot tests', r.ok, r.ok ? summary : r.out.split('\n').filter(l => /×|FAIL|Tests /.test(l)).slice(0, 15).join('\n'));
}

// ─── 2. corpus round trip ────────────────────────────────────────────────────
const corpus = join(data, 'corpus.json');
if (!existsSync(corpus) && !offline) run('harvest corpus', 'node', ['scripts/audit/harvest.mjs', corpus]);
if (existsSync(corpus)) {
    for (const kv of ['16', '19']) {
        const out = join(data, `roundtrip-${kv}.json`);
        const r = run(`round trip (KaTeX 0.${kv})`, 'npx', ['vitest', 'run', 'scripts/audit'], { CORPUS: corpus, OUT: out, KV: kv });
        if (!r.ok || !existsSync(out)) { record(`round trip KaTeX 0.${kv}`, false, r.out.slice(-800)); continue; }
        const report = JSON.parse(readFileSync(out, 'utf8'));
        next.roundtrip[kv] = {};
        for (const path of ['html', 'mathml']) {
            const failing = report[path];
            const now = new Set(failing.map(f => hash(`${f.display ? 'D' : 'T'}${f.tex}`)));
            next.roundtrip[kv][path] = [...now].sort();
            const before = baseline.roundtrip?.[kv]?.[path];
            const label = `round trip KaTeX 0.${kv} ${path === 'html' ? 'HTML-only' : 'MathML'} rebuild`;
            if (!before) { record(label, true, `${failing.length} known failures of ${report.summary.tested} (no baseline yet)`); continue; }
            const known = new Set(before);
            const regressed = failing.filter(f => !known.has(hash(`${f.display ? 'D' : 'T'}${f.tex}`)));
            const fixed = before.filter(h => !now.has(h)).length;
            record(label, regressed.length === 0 && report.crash.length === 0,
                `${failing.length} failing of ${report.summary.tested} (baseline ${before.length}, ${fixed} newly fixed, ${regressed.length} regressed, ${report.crash.length} crashes)`
                + regressed.slice(0, 8).map(f => `\n  REGRESSED ${f.tex.slice(0, 70).replace(/\n/g, ' ')}  =>  ${f.rec.slice(0, 70)}`).join(''));
        }
    }
}

// ─── 2b. output formats (Word/MathML, Typst, AsciiMath) ─────────────────────
if (existsSync(corpus)) {
    const out = join(data, 'outputs.json');
    const r = run('output formats', 'npx', ['vitest', 'run', 'scripts/audit/outputs'], { CORPUS: corpus, OUT: out });
    if (!r.ok || !existsSync(out)) record('output formats', false, r.out.slice(-800));
    else {
        const rep = JSON.parse(readFileSync(out, 'utf8'));
        const now = rep.word.silent.map(s => hash(s.tex));
        next.outputs = { wordSilent: [...new Set(now)].sort(), typstLeak: rep.typst.silentLeak.length, asciiLeak: rep.ascii.silentLeak.length };
        const b = baseline.outputs;
        const known = new Set(b?.wordSilent ?? []);
        const regressed = b ? rep.word.silent.filter(s => !known.has(hash(s.tex))) : [];
        const crashes = rep.typst.crash.length + rep.ascii.crash.length;
        const leaks = b ? Math.max(0, rep.typst.silentLeak.length - b.typstLeak) + Math.max(0, rep.ascii.silentLeak.length - b.asciiLeak) : 0;
        record('output formats: no silent Word errors beyond baseline, no Typst/AsciiMath crashes or leaks', regressed.length === 0 && crashes === 0 && leaks === 0,
            `Word: ${rep.word.silent.length} silent mismatches of ${rep.word.tested}${b ? ` (baseline ${b.wordSilent.length}, ${regressed.length} regressed)` : ' (no baseline yet)'}; `
            + `Typst crash ${rep.typst.crash.length} leak ${rep.typst.silentLeak.length}; AsciiMath crash ${rep.ascii.crash.length} leak ${rep.ascii.silentLeak.length}`
            + regressed.slice(0, 8).map(s => `\n  REGRESSED ${s.tex.slice(0, 70)}  ::  ${s.diff.slice(0, 70)}`).join(''));
    }
}

// ─── 3 + 4. live stages ──────────────────────────────────────────────────────
if (!offline) {
    const lc = run('live copy harness', 'node', ['scripts/live-check.mjs']);
    const lines = lc.out.split('\n').filter(l => /\b(PASS|FAIL|SKIP)\b/.test(l));
    record('live copy harness (extension, real copy events)', lc.ok, lines.filter(l => !/PASS/.test(l)).join('\n') || `${lines.length} cases passed`);

    const liveOut = join(data, 'live.json');
    const la = run('live-page audit', 'node', ['scripts/audit/live-audit.mjs', liveOut]);
    if (!existsSync(liveOut)) record('live-page audit', false, la.out.slice(-800));
    else {
        const live = JSON.parse(readFileSync(liveOut, 'utf8'));
        const problems = [];
        for (const [url, r] of Object.entries(live)) {
            const b = baseline.live?.[url];
            if (r.error) { problems.push(`unreachable (not counted): ${url}: ${r.error}`); continue; }
            const counts = { block: r.blockMismatchCount, nulls: r.nullCount, junk: r.junk.length, dup: r.duplicates, unclaimed: r.unclaimedCount };
            next.live[url] = counts;
            if (!b) continue;
            for (const k of ['nulls', 'junk', 'dup', 'unclaimed']) if (counts[k] > b[k]) problems.push(`REGRESSED ${k} ${b[k]} -> ${counts[k]}: ${url}`);
            // Layout settles with image/font loading, so a page's count can wobble by one
            // between identical runs (observed on Wikipedia, main and branch alike).
            if (counts.block > b.block + 1) problems.push(`REGRESSED display/inline mismatches ${b.block} -> ${counts.block}: ${url}`);
        }
        const hard = problems.filter(p => p.startsWith('REGRESSED'));
        const hits = Object.values(live).reduce((n, r) => n + (r.hits ?? 0), 0);
        record('live-page audit (display/inline vs layout, extraction, junk)', hard.length === 0,
            `${Object.keys(live).length} pages, ${hits} equations` + (problems.length ? `\n${problems.join('\n')}` : ''));
    }
}

// ─── summary ─────────────────────────────────────────────────────────────────
const failed = results.filter(r => !r.ok);
if (update) {
    writeFileSync(baselinePath, `${JSON.stringify(next, null, 1)}\n`);
    console.log(`\nBaseline written to scripts/audit/baseline.json`);
}
console.log(`\n━━ ${results.length - failed.length}/${results.length} stages passed${failed.length ? `; FAILED: ${failed.map(f => f.name).join(', ')}` : ''}`);
process.exit(failed.length && !update ? 1 : 0);
