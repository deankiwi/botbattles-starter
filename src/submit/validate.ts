// Copied from the Bot Battles site (src/submit/): the same file, bundle and flag checks it runs on a submission.
// Keep it as it is; if the site changes, copy it again.
// The whole static stage of the pipeline in one call (job 3b): file checks, flags, bundle. The Worker runs it on
// every submission; the starter kit's `npm run validate` runs the same function with the `esbuild` package, so
// "passes locally" means "passes the static stage there". No Worker or Node imports.
//
//   import * as esbuild from 'esbuild';                       // or esbuild-wasm, initialised
//   const r = await validateSubmission(esbuild, [{ path: 'bot.ts', content }], 'bot.ts');
//   r.ok, r.errors (reject), r.flags (for the review agent), r.bundle.code / hash
import { bundleSubmission, type BundleResult, type EsbuildLike } from './bundle';
import { staticFlags, type Flag } from './checks';
import { checkFiles, type SubmittedFile } from './files';

export interface Validation {
  ok: boolean;
  errors: string[];
  flags: Flag[];
  files: SubmittedFile[];
  entry: string | null;
  codeBytes: number;
  dataBytes: number;
  bundle: BundleResult | null;
}

export async function validateSubmission(esbuild: EsbuildLike, input: SubmittedFile[], entry?: string | null): Promise<Validation> {
  const checked = checkFiles(input, entry);
  const base = { files: checked.files, entry: checked.entry, codeBytes: checked.codeBytes, dataBytes: checked.dataBytes };
  if (checked.errors.length || !checked.entry) {
    return { ok: false, errors: checked.errors, flags: [], bundle: null, ...base };
  }
  const flags = staticFlags(checked.files);
  const bundle = await bundleSubmission(esbuild, checked.files, checked.entry);
  return { ok: bundle.errors.length === 0, errors: bundle.errors, flags, bundle, ...base };
}

export { LIMITS, checkFiles, type SubmittedFile } from './files';
export { staticFlags, RULES, ruleWhy, type Flag } from './checks';
export { bundleSubmission, sha256Hex, type EsbuildLike } from './bundle';
