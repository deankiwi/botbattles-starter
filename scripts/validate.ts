// Checks a bot the way the site will, before you submit it.
//
//   npm run validate -- bots/rules.ts [--games 2] [--leagues 2,3,4,5] [--seed 1]
//
// 1. static checks on your source (see scripts/static-checks.ts)
// 2. bundles it the way the site does (esbuild, one ES module, JSON data files inlined)
// 3. plays smoke games against bots/rules.ts at each table size, with your bot running in workerd (the
//    runtime the leagues use), asked for one decision at a time with no network and an empty environment.
//    Checks: no illegal move, no throw, no decision over 2 s, no oversized answer, every game finishes.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { validateSubmission, ruleWhy, LIMITS } from '../src/submit/validate';
import { DECISION_LIMIT_MS, flag, loadBot, playGame, positional, type Decider } from './lib';

const MAX_ANSWER_BYTES = 16 * 1024;
// The same compatibility date the site runs bots with.
const COMPAT_DATE = '2026-11-01';

// The site's wrapper: a fresh bot for every decision.
const WRAPPER = `import createBot from './bot.js';
export default {
  async fetch(req) {
    let out;
    try {
      const { view, seed } = await req.json();
      if (typeof createBot !== 'function') throw new Error('bundle has no default export createBot(seed)');
      const bot = createBot(seed);
      out = JSON.stringify({ move: await bot.decide(view) });
    } catch (e) {
      out = JSON.stringify({ error: String(e && e.stack || e).slice(0, 2000) });
    }
    return new Response(out, { headers: { 'content-type': 'application/json' } });
  },
};
`;

const args = process.argv.slice(2);
const [entry] = positional(args);
const games = Number(flag(args, 'games', '2'));
const seed = Number(flag(args, 'seed', '1'));
const leagues = flag(args, 'leagues', '2,3,4,5').split(',').map(Number).filter(n => n >= 2 && n <= 5);
if (!entry) { console.error('Usage: npm run validate -- <bot file> [--games 2] [--leagues 2,3,4,5]'); process.exit(1); }

let failed = false;
const fail = (msg: string) => { failed = true; console.log(`  FAIL ${msg}`); };
const ok = (msg: string) => console.log(`  ok   ${msg}`);

// 1. Static checks and 2. bundle: the site's own module (src/submit/, copied from the site), so "passes here"
// means "passes the static stage there". The files you submit are the entry file plus every file it imports
// (esbuild's metafile lists them), here including the engine helpers under src/ that the example bots import.
console.log(`\nValidating ${entry}`);
console.log('\n1. Static checks');
const root = process.cwd();
const rel = (p: string) => relative(root, resolve(p)).split('\\').join('/');
const probe = await esbuild.build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', write: false, metafile: true,
  loader: { '.json': 'json' }, logLevel: 'silent',
}).catch((e: any) => { console.log(`  FAIL could not bundle: ${String(e.errors?.[0]?.text ?? e.message)}`); process.exit(1); });
const files = Object.keys(probe.metafile.inputs).map(p => ({ path: rel(p), content: readFileSync(p, 'utf8') }));
const v = await validateSubmission(esbuild as any, files, rel(entry));
for (const e of v.errors) fail(e);
for (const f of v.flags) console.log(`  flag ${f.file}:${f.line}: ${ruleWhy(f.rule)}: ${f.excerpt}`);
if (!v.errors.length) ok(`${v.files.length} file(s), ${v.flags.length ? `${v.flags.length} flag(s) (they go to the review, they don't reject)` : 'nothing flagged'}`);

console.log('\n2. Bundle');
const code = v.bundle?.code ?? '';
if (!v.bundle?.code) fail('no bundle was made (see above)');
else {
  ok(`default export found (${v.bundle.exports.join(', ')})`);
  if (v.bundle.bytes > LIMITS.bundleBytes) fail(`bundle is ${v.bundle.bytes} bytes; the limit is ${LIMITS.bundleBytes}`);
  else ok(`bundle is ${(v.bundle.bytes / 1024).toFixed(0)} KB`);
}
if (failed) { console.log('\nNot ready: fix the failures above.'); process.exit(1); }

// 3. Smoke games in workerd
console.log('\n3. Smoke games in workerd');
const mf = new Miniflare(convertV4MiniflareOptions({
  compatibilityDate: COMPAT_DATE,
  modules: [
    { type: 'ESModule', path: 'main.js', contents: WRAPPER },
    { type: 'ESModule', path: 'bot.js', contents: code },
  ],
}));
const decideInWorkerd: Decider = async (view, s) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), DECISION_LIMIT_MS);
  try {
    const res = await mf.dispatchFetch('http://bot.internal/', { method: 'POST', body: JSON.stringify({ view, seed: s }), signal: ctl.signal });
    const text = await res.text();
    if (text.length > MAX_ANSWER_BYTES) throw new Error(`answer is ${text.length} bytes (limit ${MAX_ANSWER_BYTES})`);
    const r = JSON.parse(text);
    if (r.error) throw new Error(r.error);
    return r.move;
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? `no answer within ${DECISION_LIMIT_MS} ms` : e.message);
  } finally { clearTimeout(timer); }
};

const opponent = await loadBot(resolve(dirname(new URL(import.meta.url).pathname), '../bots/rules.ts'));
const opponentDecide: Decider = (v, s) => opponent.create(s).decide(v) as any;
try {
  for (const n of leagues) {
    let finished = 0, wins = 0, decisions = 0, ms = 0, maxMs = 0, fallbacks = 0;
    const problems: string[] = [];
    for (let k = 0; k < games; k++) {
      const mine = k % n;                                   // rotate the seat
      const deciders = Array.from({ length: n }, (_, i) => (i === mine ? decideInWorkerd : opponentDecide));
      const r = await playGame(deciders, seed * 7919 + n * 101 + k);
      const s = r.seats[mine];
      if (!r.ranOver) finished++;
      if (r.winner === mine) wins++;
      decisions += s.decisions; ms += s.ms; maxMs = Math.max(maxMs, s.maxMs); fallbacks += s.fallbacks;
      problems.push(...s.problems);
    }
    const line = `${n} players: ${games} games, ${wins} won, ${decisions} decisions, avg ${(ms / Math.max(1, decisions)).toFixed(1)} ms (slowest ${maxMs.toFixed(0)}), ${fallbacks} fallbacks`;
    if (fallbacks || finished < games) { fail(line); problems.slice(0, 4).forEach(p => console.log(`       ${p}`)); if (finished < games) console.log(`       ${games - finished} game(s) hit the turn cap`); }
    else ok(line);
  }
} finally { await mf.dispose(); }

console.log(failed ? '\nNot ready: fix the failures above.' : '\nAll checks passed. (The site runs the same checks, plus a review, when you submit.)');
process.exit(failed ? 1 : 0);
