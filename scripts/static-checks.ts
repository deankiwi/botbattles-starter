// The static checks the site runs on a submission, run here first.
//
// TODO(3b): replace this stub with the real checks from the Worker (the same module, copied in), so that
// "passes locally" means "passes there". They should cover: the files parse, only relative imports between your
// files, no `node:` imports, JSON data files are valid JSON, sizes; and flag (not reject) fetch, eval, Function(,
// WebSocket, import(, Date.now, performance.now, Math.random, very long strings and obfuscation-looking code.
// Until then only the size and `node:` rules below are checked.
export interface Finding { level: 'error' | 'flag'; file: string; message: string }

export function staticChecks(files: { path: string; text: string }[]): Finding[] {
  const out: Finding[] = [];
  const total = files.reduce((n, f) => n + f.text.length, 0);
  if (total > 300 * 1024) out.push({ level: 'error', file: '(all)', message: `source is ${Math.round(total / 1024)} KB; the limit is about 300 KB` });
  for (const f of files) {
    if (/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']node:/.test(f.text)) out.push({ level: 'error', file: f.path, message: 'imports a node: module' });
  }
  return out;
}
