// Bundles a submission into one ESM file for a Dynamic Worker (job 3b): esbuild `platform: 'neutral'`, JSON data
// files inlined, `export default createBot`, the same shape scripts/bot-build.ts makes. Only relative imports
// between the submitted files are allowed (no packages, no `node:`).
//
// No Worker or Node imports: pass in esbuild. The Worker uses esbuild-wasm (src/submit/esbuild-worker.ts); Node
// and the starter kit pass the `esbuild` package. Both have the same API.
import type { BuildOptions, Message, Plugin } from 'esbuild';
import { LIMITS, isData, kb, type SubmittedFile } from './files';

export interface EsbuildLike { build(options: BuildOptions): Promise<any> }

export interface BundleResult {
  code: string | null;
  hash: string | null;      // sha256 hex of the code
  bytes: number;
  exports: string[];        // what the entry file exports
  errors: string[];
}

const NS = 'sub';
const WRAPPER = '<entry>';

export async function sha256Hex(text: string | Uint8Array): Promise<string> {
  const data = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>));
  return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
}

function dirOf(path: string) { const i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i); }

// "a/b" + "../c" -> "c"; null if it leaves the submission.
export function joinPath(dir: string, rel: string): string | null {
  const out = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}

function resolveIn(files: Map<string, string>, dir: string, spec: string): string | null {
  const p = joinPath(dir, spec);
  if (p === null) return null;
  const tries = [p, `${p}.ts`, `${p}.js`, `${p}.mjs`, `${p}.json`, `${p}/index.ts`, `${p}/index.js`];
  if (/\.m?js$/.test(p)) tries.push(p.replace(/\.m?js$/, '.ts'));   // TypeScript style: import './x.js' means x.ts
  return tries.find(t => files.has(t)) ?? null;
}

function plugin(files: Map<string, string>, entry: string): Plugin {
  return {
    name: 'submission-files',
    setup(b) {
      b.onResolve({ filter: /.*/ }, a => {
        if (a.kind === 'entry-point') return { path: joinPath('', a.path) ?? a.path, namespace: NS };   // esbuild says "./src/bot.ts"
        const spec = a.path;
        if (/^node:/.test(spec)) return { errors: [{ text: `"${spec}" is a Node module; a bot can't use it.` }] };
        if (!spec.startsWith('./') && !spec.startsWith('../')) {
          return { errors: [{ text: `"${spec}": only imports between your own files ("./x" or "../x") are allowed; packages can't be imported.` }] };
        }
        const from = a.importer === WRAPPER ? '' : dirOf(a.importer);
        const found = resolveIn(files, from, spec);
        if (!found) return { errors: [{ text: `"${spec}" is not one of the submitted files.` }] };
        return { path: found, namespace: NS };
      });
      b.onLoad({ filter: /.*/, namespace: NS }, a => {
        if (a.path === WRAPPER) {
          return { contents: `import * as m from ${JSON.stringify('./' + entry)};\nexport default (m.default ?? m.createBot);\n`, loader: 'js' };
        }
        const contents = files.get(a.path);
        if (contents === undefined) return { errors: [{ text: `${a.path} is missing` }] };
        const loader = isData(a.path) ? 'json' : a.path.endsWith('.ts') ? 'ts' : 'js';
        return { contents, loader };
      });
    },
  };
}

const fmt = (m: Message) => {
  const loc = m.location;
  return loc ? `${loc.file.replace(/^sub:/, '')}:${loc.line}:${loc.column + 1}: ${m.text}` : m.text;
};

const OPTIONS: BuildOptions = {
  bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022', charset: 'utf8',
  legalComments: 'none', logLevel: 'silent', mainFields: ['module', 'main'],
};

async function run(esbuild: EsbuildLike, opts: BuildOptions): Promise<{ result: any; errors: string[] }> {
  try {
    const result = await esbuild.build({ ...OPTIONS, ...opts });
    return { result, errors: [] };
  } catch (e: any) {
    const errors: string[] = Array.isArray(e?.errors) && e.errors.length ? e.errors.slice(0, 20).map(fmt) : [String(e?.message ?? e).slice(0, 300)];
    return { result: null, errors };
  }
}

// files: the checked list from checkFiles(); entry: the entry path.
export async function bundleSubmission(esbuild: EsbuildLike, files: SubmittedFile[], entry: string): Promise<BundleResult> {
  const map = new Map(files.map(f => [f.path, f.content]));
  const fail = (errors: string[], exports: string[] = []): BundleResult => ({ code: null, hash: null, bytes: 0, exports, errors });

  // 1. The entry on its own: parse errors, imports, and what it exports.
  const probe = await run(esbuild, { entryPoints: [entry], metafile: true, plugins: [plugin(map, entry)] });
  if (!probe.result) return fail(probe.errors);
  const outputs = Object.values(probe.result.metafile?.outputs ?? {}) as { exports?: string[] }[];
  const exports = outputs[0]?.exports ?? [];
  if (!exports.includes('default') && !exports.includes('createBot')) {
    return fail([`${entry} must export createBot (export function createBot(seed) {...}) or export it as the default.`], exports);
  }

  // 2. The bundle: the entry's factory as the default export.
  const built = await run(esbuild, { entryPoints: [WRAPPER], plugins: [plugin(map, entry)] });
  if (!built.result) return fail(built.errors, exports);
  const code: string = built.result.outputFiles[0].text;
  const bytes = new TextEncoder().encode(code).length;
  if (bytes > LIMITS.bundleBytes) return fail([`The bundle is ${kb(bytes)}; the limit is ${kb(LIMITS.bundleBytes)}.`], exports);
  const leftover = code.match(/\bfrom\s*["']node:|\brequire\s*\(|import\s*\(\s*["']node:/);
  if (leftover) return fail([`The bundle still has "${leftover[0]}": use import, not require, and no Node modules.`], exports);
  return { code, hash: await sha256Hex(code), bytes, exports, errors: [] };
}
