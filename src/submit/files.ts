// Submitted files: paths, sizes, JSON validity, the entry file (job 3b). Plain TypeScript, no Worker or Node
// imports: the starter kit's `npm run validate` uses this module as it is.

export interface SubmittedFile { path: string; content: string }

export const LIMITS = {
  codeBytes: 300 * 1024,          // readable source (.ts/.js/.mjs), all files together
  dataBytes: 2 * 1024 * 1024,     // JSON data files (weights), all together
  bundleBytes: 3 * 1024 * 1024,   // the built bundle
  files: 50,
  pathLength: 120,
};

export const CODE_EXT = /\.(ts|js|mjs)$/;
export const DATA_EXT = /\.json$/;
export const ENTRY_NAMES = ['bot.ts', 'bot.js', 'index.ts', 'index.js', 'src/bot.ts', 'src/bot.js', 'src/index.ts', 'src/index.js'];

export const byteLength = (s: string) => new TextEncoder().encode(s).length;
export const isCode = (path: string) => CODE_EXT.test(path) && !path.endsWith('.d.ts');
export const isData = (path: string) => DATA_EXT.test(path);

// "a/b.ts", never absolute, never "..", no backslashes, no hidden files. Returns the clean path or null.
export function cleanPath(raw: string): string | null {
  const p = raw.trim().replace(/^\.\/+/, '');
  if (!p || p.length > LIMITS.pathLength || p.startsWith('/') || p.includes('\\')) return null;
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..' || s.startsWith('.') || !/^[A-Za-z0-9._-]+$/.test(s))) return null;
  return p;
}

// Browsers send "myfolder/bot.ts" for a folder upload: drop one folder that every file shares.
export function stripCommonFolder(paths: string[]): string[] {
  if (paths.length === 0 || !paths.every(p => p.includes('/'))) return paths;
  const first = paths[0].split('/')[0];
  return paths.every(p => p.split('/')[0] === first) ? paths.map(p => p.slice(first.length + 1)) : paths;
}

export interface FilesResult {
  files: SubmittedFile[];          // cleaned paths, .d.ts and type-only files kept as they are
  entry: string | null;
  codeBytes: number;
  dataBytes: number;
  errors: string[];
}

// Checks the file list. `entry` is the file the submitter picked (optional): otherwise one of ENTRY_NAMES, or the
// only code file.
export function checkFiles(input: SubmittedFile[], entry?: string | null): FilesResult {
  const errors: string[] = [];
  const files: SubmittedFile[] = [];
  const seen = new Set<string>();
  let codeBytes = 0, dataBytes = 0;
  if (input.length === 0) errors.push('Add at least one source file.');
  if (input.length > LIMITS.files) errors.push(`At most ${LIMITS.files} files (got ${input.length}).`);
  const stripped = stripCommonFolder(input.map(f => f.path));
  input.forEach((f, i) => {
    const path = cleanPath(stripped[i]);
    if (!path) return void errors.push(`"${stripped[i].slice(0, 80)}": file names may use letters, digits, . _ - and folders (no "..", no hidden files).`);
    if (seen.has(path)) return void errors.push(`${path}: the same file twice.`);
    seen.add(path);
    if (!isCode(path) && !isData(path) && !path.endsWith('.d.ts')) {
      return void errors.push(`${path}: only .ts, .js, .mjs and .json files can be submitted.`);
    }
    const bytes = byteLength(f.content);
    if (isData(path)) {
      dataBytes += bytes;
      try { JSON.parse(f.content); } catch (e) { errors.push(`${path}: not valid JSON (${(e as Error).message.slice(0, 120)}).`); }
    } else codeBytes += bytes;
    files.push({ path, content: f.content });
  });
  if (codeBytes > LIMITS.codeBytes) errors.push(`Source files are ${kb(codeBytes)} together; the limit is ${kb(LIMITS.codeBytes)}.`);
  if (dataBytes > LIMITS.dataBytes) errors.push(`JSON data files are ${kb(dataBytes)} together; the limit is ${kb(LIMITS.dataBytes)}.`);
  const code = files.filter(f => isCode(f.path)).map(f => f.path);
  if (input.length && !code.length) errors.push('There is no .ts or .js file.');
  let chosen: string | null = null;
  if (entry) {
    chosen = cleanPath(entry);
    if (!chosen || !code.includes(chosen)) { errors.push(`The entry file "${entry.slice(0, 80)}" is not one of the code files.`); chosen = null; }
  } else {
    chosen = ENTRY_NAMES.find(n => code.includes(n)) ?? (code.length === 1 ? code[0] : null);
    if (!chosen && code.length) errors.push(`Name the entry file (the one that exports createBot), or call it ${ENTRY_NAMES.slice(0, 2).join(' or ')}.`);
  }
  return { files, entry: chosen, codeBytes, dataBytes, errors };
}

export const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
