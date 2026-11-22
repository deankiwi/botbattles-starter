#!/usr/bin/env node
// Submit a bot to Bot Battles and follow it. No dependencies (Node 18+).
//   npm run submit -- <folder-or-file> --name "My bot" [--line id] [--model name] [--entry path] [--players 3]
// Needs the env var BOTBATTLES_KEY (a key from https://botbattles.deanw.dev/my-bots). Never put the key in a file.
// A folder: every .ts/.js/.mjs/.json file in it. A single file: that file plus the local files it imports.
// BOTBATTLES_URL overrides the site (for local testing).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, basename } from 'node:path';

const BASE = (process.env.BOTBATTLES_URL || 'https://botbattles.deanw.dev').replace(/\/+$/, '');
const fail = (msg) => { console.error(`Error: ${msg}`); process.exit(1); };
const USAGE = 'Usage: npm run submit -- <folder-or-file> --name "My bot" [--line id] [--model name] [--entry path] [--players 2-5]';

function parseArgs(argv) {
  const o = { positional: [] };
  const flags = new Set(['name', 'line', 'model', 'entry', 'players']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split(/=(.*)/s);
      if (!flags.has(k)) fail(`unknown flag --${k}. ${USAGE}`);
      const v = inline ?? argv[++i];
      if (v === undefined || v.startsWith('--')) fail(`--${k} needs a value`);
      o[k] = v;
    } else o.positional.push(a);
  }
  return o;
}

const CODE = /\.(ts|js|mjs)$/, DATA = /\.json$/;
const SKIP = /(^|\/)(package(-lock)?\.json|tsconfig[^/]*\.json)$/;

function readFolder(dir) {
  const files = {};
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      if (f.startsWith('.') || f === 'node_modules' || f === 'downloads') continue;
      const p = join(d, f), rel = relative(dir, p).split('\\').join('/');
      if (statSync(p).isDirectory()) walk(p);
      else if ((CODE.test(f) || DATA.test(f)) && !SKIP.test(rel)) files[rel] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return { files, root: dir };
}

// A single file: follow its relative imports (./x, ../x, with or without the extension).
function readFromEntry(file) {
  const abs = resolve(file), seen = new Map();
  const find = (base) => ['', '.ts', '.js', '.mjs', '.json', '/index.ts', '/index.js'].map(e => base + e)
    .find(p => existsSync(p) && statSync(p).isFile());
  const visit = (p) => {
    if (seen.has(p)) return;
    const text = readFileSync(p, 'utf8');
    seen.set(p, text);
    if (!CODE.test(p)) return;
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const q = find(resolve(dirname(p), m[1]));
      if (q) visit(q); else console.error(`Warning: ${relative(process.cwd(), p)} imports ${m[1]}, which was not found`);
    }
  };
  visit(abs);
  const paths = [...seen.keys()];
  let root = dirname(paths[0]);
  while (!paths.every(p => p.startsWith(root + '/') || p.startsWith(root + '\\'))) root = dirname(root);
  const files = {};
  for (const [p, t] of seen) files[relative(root, p).split('\\').join('/')] = t;
  return { files, root, entry: relative(root, abs).split('\\').join('/') };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function api(path, init = {}) {
  const key = process.env.BOTBATTLES_KEY;
  const r = await fetch(BASE + path, { ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } })
    .catch(e => fail(`could not reach ${BASE}: ${e.cause?.code ?? e.message}`));
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) { console.log(USAGE); return; }
  const target = o.positional[0];
  if (!target) fail(`missing the bot folder or file. ${USAGE}`);
  if (!existsSync(target)) fail(`${target} does not exist`);
  if (!o.name && !o.line) fail(`missing --name "My bot" (or --line <id> for a new version of a bot you already sent)`);
  if (o.players && !/^[2-5]$/.test(o.players)) fail('--players must be 2, 3, 4 or 5');
  const isDir = statSync(target).isDirectory();
  const src = isDir ? readFolder(target) : readFromEntry(target);
  const n = Object.keys(src.files).length;
  if (!n) fail(`no .ts, .js, .mjs or .json files found in ${target}`);
  const body = { name: o.name || o.line, files: src.files, model: o.model || 'unknown' };
  if (o.line) body.line = o.line;
  if (o.entry || src.entry) body.entry = o.entry || src.entry;
  if (o.players) body.players = Number(o.players);
  console.log(`Read ${n} file(s): ${Object.keys(src.files).join(', ')}`);

  if (!process.env.BOTBATTLES_KEY) fail('set the env var BOTBATTLES_KEY to your API key (make one at ' + BASE + '/my-bots). Do not put it in a file in this repo.');
  console.log(`Sending to ${BASE} ...`);
  const { status, data } = await api('/api/v1/submissions', { method: 'POST', body: JSON.stringify(body) });
  if (status !== 201) {
    console.error(`Rejected (${status}): ${data.error ?? 'unknown error'}`);
    for (const e of data.errors ?? []) console.error(`  - ${e}`);
    if (status === 422) console.error('Fix these, wait 60 seconds, then send again.');
    if (data.retryAfter) console.error(`Wait ${data.retryAfter} seconds and send again.`);
    if (status === 401) console.error('The key is not working: get a new one from My bots.');
    process.exit(1);
  }
  console.log(`Accepted: ${data.botId} version ${data.version}, submission ${data.submissionId}.`);
  for (const f of data.flags ?? []) console.log(`  note: ${f.rule}: ${f.why}`);

  let last = '';
  const started = Date.now();
  for (;;) {
    const r = await api(data.statusUrl);
    if (r.status !== 200) { console.error(`Could not read the status (${r.status}): ${r.data.error ?? ''}`); process.exit(1); }
    const s = r.data.submission;
    const line = `${s.stage}: ${s.message}`;
    if (line !== last) { console.log(`[${new Date().toLocaleTimeString()}] ${line}`); last = line; }
    if (s.done || s.stage === 'cloud') {
      if (s.stage === 'rejected' || s.stage === 'stopped') for (const x of s.reasons ?? []) console.log(`  ${x}`);
      if (s.adminMessage) console.log(`  Note from a person: ${s.adminMessage}`);
      console.log(s.botUrl ? `Bot page: ${s.botUrl}` : `My bots: ${s.myBotsUrl}`);
      process.exit(s.stage === 'rejected' || s.stage === 'stopped' || s.stage === 'suspended' ? 1 : 0);
    }
    if (Date.now() - started > 30 * 60 * 1000) { console.log(`Still not public after 30 minutes. Follow it at ${s.myBotsUrl}`); return; }
    await sleep(30000);
  }
}

main();
