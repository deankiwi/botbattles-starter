// Static flags on submitted source (job 3b). A filter, not security: the sandbox is the security. A flag never
// rejects a bot; flags go to the review agent (and are listed for the owner). Plain TypeScript, no Worker or
// Node imports (the starter kit reuses it).
import { isCode, type SubmittedFile } from './files';

export interface Flag {
  rule: string;       // e.g. "fetch"
  file: string;
  line: number;       // 1-based
  excerpt: string;    // the line, trimmed and cut to 160 chars
}

export interface Rule { rule: string; re: RegExp; why: string }

// Each regex must be global and linear (no nested quantifiers): it runs on untrusted text.
export const RULES: Rule[] = [
  { rule: 'fetch', re: /\bfetch\s*\(/g, why: 'network access' },
  { rule: 'websocket', re: /\bWebSocket\b/g, why: 'network access' },
  { rule: 'eval', re: /\beval\s*\(/g, why: 'runs a string as code' },
  { rule: 'function-constructor', re: /\bFunction\s*\(/g, why: 'runs a string as code' },
  { rule: 'dynamic-import', re: /\bimport\s*\(/g, why: 'loads code at run time' },
  { rule: 'date-now', re: /\bDate\.now\b/g, why: "the clock doesn't move in Workers; count work instead" },
  { rule: 'performance-now', re: /\bperformance\.now\b/g, why: "the clock doesn't move in Workers; count work instead" },
  { rule: 'math-random', re: /\bMath\.random\b/g, why: 'not reproducible; use the seed' },
  { rule: 'process-env', re: /\bprocess\s*\.\s*env\b/g, why: 'reads the environment' },
  { rule: 'global-index', re: /\b(?:globalThis|self|window|global)\s*\[/g, why: 'looks up globals by a computed name' },
  { rule: 'timers', re: /\b(?:setTimeout|setInterval|queueMicrotask)\s*\(/g, why: 'work outside a decision' },
  { rule: 'base64', re: /\b(?:atob|btoa)\s*\(|\bBuffer\.from\s*\([^)]{0,80}base64/g, why: 'decodes hidden text' },
  { rule: 'char-codes', re: /\bString\.fromCharCode\s*\(/g, why: 'builds strings from numbers' },
  { rule: 'hex-names', re: /\b_0x[0-9a-fA-F]{3,}\b/g, why: 'looks obfuscated' },
  { rule: 'escapes', re: /(?:\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}){6,}/g, why: 'a run of escaped characters' },
  { rule: 'long-string', re: /["'`][^"'`\n]{1000}/g, why: 'a very long string' },
  { rule: 'base64-blob', re: /[A-Za-z0-9+/]{200,}={0,2}/g, why: 'a long base64-looking run' },
];

const MAX_PER_RULE_PER_FILE = 5;
const LONG_LINE = 2000;

function lineAt(starts: number[], index: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= index) lo = mid; else hi = mid - 1; }
  return lo + 1;
}

// Flags in every code file (JSON data files are weights and may hold long runs, so they're skipped).
export function staticFlags(files: SubmittedFile[]): Flag[] {
  const flags: Flag[] = [];
  for (const f of files) {
    if (!isCode(f.path)) continue;
    const text = f.content;
    const lines = text.split('\n');
    const starts: number[] = [0];
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
    const excerpt = (line: number) => (lines[line - 1] ?? '').trim().slice(0, 160);
    for (const { rule, re } of RULES) {
      re.lastIndex = 0;
      let n = 0, m: RegExpExecArray | null;
      while (n < MAX_PER_RULE_PER_FILE && (m = re.exec(text))) {
        const line = lineAt(starts, m.index);
        flags.push({ rule, file: f.path, line, excerpt: excerpt(line) });
        n++;
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    let long = 0;
    lines.forEach((l, i) => {
      if (l.length > LONG_LINE && long++ < MAX_PER_RULE_PER_FILE) flags.push({ rule: 'long-line', file: f.path, line: i + 1, excerpt: l.trim().slice(0, 160) });
    });
  }
  return flags;
}

export const ruleWhy = (rule: string) => (rule === 'long-line' ? 'a very long line (minified or generated?)' : RULES.find(r => r.rule === rule)?.why ?? rule);
