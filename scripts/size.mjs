/**
 * Size budget. Counts what a user actually downloads, gzipped:
 *  - first load of the core: the entry point + every statically imported chunk (ProseMirror included),
 *    compressed as one file, the way an app build serves them (Vite/Rollup and webpack put everything
 *    an entry point needs into one chunk; verified with a Vite build: 135.2 KB vs 135.4 KB here). The sum
 *    of separately compressed esbuild chunks is for reference: it grows with chunk splitting, not with code;
 *  - lazy plugins: everything loaded through import(), separately, for information only;
 *  - CSS and CDN builds (finished files).
 * Fails (exit 1) when any budget is exceeded. Needs a build: pnpm build.
 *
 *   node scripts/size.mjs           check
 *   node scripts/size.mjs --json    the same + JSON on stdout (for CI reports)
 */
import { build } from 'esbuild';
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const gz = (buf) => gzipSync(buf, { level: 9 }).length;

/**
 * Budgets in KB gzip. Raise them only deliberately, with a CHANGELOG entry. A budget is a tripwire
 * against growth nobody meant, not a target: quality comes first.
 */
const BUDGET = {
  // Counted as one file since November 2026 (135.4 KB then). Raised from 145 to 175 on 28 November 2026
  // at 144.8 KB (the owner's decision): room to grow without trading quality for size.
  coreFirstLoad: 175,
  coreCss: 12,
  // CDN: the main file (lazy parts are separate files next to it, scripts/build-cdn.mjs). Each embeds the
  // core, so they move with it (148.2 and 159.8 KB on 28 November 2026).
  webComponentCdn: 180,
  tinymceCompatCdn: 190,
  // NovaProse Pro on top of the core: its plugins with document nodes (comments, suggestions, merge
  // tags, page layout), the catalog and the license check; the rest is lazy (15.5 KB on 29 November
  // 2026, when they moved out of the core: its first load went from 167.9 to 153.8 KB).
  proFirstLoad: 20,
  // Its CDN main file: the same, without the core (it uses the page's NovaProse script).
  proCdn: 20,
};

async function measureEntry(entry, names, external = []) {
  const res = await build({
    stdin: {
      contents: `export { ${names} } from ${JSON.stringify(entry)};`,
      resolveDir: process.cwd(),
      loader: 'js',
    },
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    outdir: 'size-out',
    write: false,
    metafile: true,
    logLevel: 'error',
    external,
  });
  const files = new Map(
    res.outputFiles.map((f) => [f.path.replace(/\\/g, '/').split('/size-out/')[1], f.contents]),
  );
  const sizes = new Map([...files].map(([k, contents]) => [k, gz(contents)]));
  const outputs = Object.fromEntries(
    Object.entries(res.metafile.outputs).map(([k, v]) => [k.replace(/^size-out\//, ''), v]),
  );
  // Lazy chunks are entry points too (import()); we need ours, <stdin>.
  const entryKey = Object.keys(outputs).find((k) => outputs[k].entryPoint === '<stdin>');
  // Static imports load right away; dynamic ones load lazily.
  const first = new Set();
  const walk = (k) => {
    if (first.has(k)) return;
    first.add(k);
    for (const i of outputs[k].imports) {
      if (i.kind === 'import-statement' && !i.external) walk(i.path.replace(/^size-out\//, ''));
    }
  };
  walk(entryKey);
  let chunkSum = 0;
  let lazy = 0;
  for (const [k, size] of sizes) {
    if (!k.endsWith('.js')) continue;
    if (first.has(k)) chunkSum += size;
    else lazy += size;
  }
  const firstLoad = gz(
    Buffer.concat([...first].filter((k) => k.endsWith('.js')).map((k) => files.get(k))),
  );
  return { firstLoad, chunkSum, chunks: first.size, lazy };
}

function fileSize(path) {
  if (!existsSync(path)) throw new Error(`No file ${path}: run pnpm build first`);
  return gz(readFileSync(path));
}

/** Lazy parts of a CDN build (all together): loaded on demand from the same address. */
function chunksSize(dir) {
  if (!existsSync(dir)) throw new Error(`No folder ${dir}: run pnpm build first`);
  return readdirSync(dir)
    .filter((name) => name.endsWith('.js'))
    .reduce((sum, name) => sum + fileSize(`${dir}/${name}`), 0);
}

const core = await measureEntry('./packages/core/dist/index.js', 'Editor');
// What NovaProse Pro adds on top of the core (the core and ProseMirror are already in the app).
const pro = await measureEntry('./packages/pro/dist/index.js', 'checkLicense', [
  '@novaprose/core',
  '@novaprose/core/*',
  'prosemirror-*',
]);
const rows = [
  ['@novaprose/core: first load (with ProseMirror)', core.firstLoad, BUDGET.coreFirstLoad],
  [
    `  the same as a sum of ${core.chunks} separately compressed esbuild chunks`,
    core.chunkSum,
    null,
  ],
  ['@novaprose/core: lazy plugins (all together)', core.lazy, null],
  ['@novaprose/core — style.css', fileSize('packages/core/src/style.css'), BUDGET.coreCss],
  ['@novaprose/pro: first load, on top of the core', pro.firstLoad, BUDGET.proFirstLoad],
  ['@novaprose/pro: lazy plugins (all together)', pro.lazy, null],
  [
    '@novaprose/web-component: CDN, main file',
    fileSize('packages/web-component/dist/novaprose.global.js'),
    BUDGET.webComponentCdn,
  ],
  [
    '@novaprose/web-component: CDN, lazy parts',
    chunksSize('packages/web-component/dist/novaprose-chunks'),
    null,
  ],
  [
    '@novaprose/tinymce-compat: CDN, main file',
    fileSize('packages/tinymce-compat/dist/tinymce.global.js'),
    BUDGET.tinymceCompatCdn,
  ],
  [
    '@novaprose/tinymce-compat: CDN, lazy parts',
    chunksSize('packages/tinymce-compat/dist/tinymce-chunks'),
    null,
  ],
  [
    '@novaprose/pro: CDN, main file (next to a NovaProse script)',
    fileSize('packages/pro/dist/novaprose-pro.global.js'),
    BUDGET.proCdn,
  ],
  ['@novaprose/pro: CDN, lazy parts', chunksSize('packages/pro/dist/novaprose-pro-chunks'), null],
];

let failed = 0;
console.log('Size (gzip):');
for (const [name, size, budget] of rows) {
  const kb = (size / KB).toFixed(1);
  const over = budget != null && size > budget * KB;
  if (over) failed++;
  const tail = budget == null ? '' : ` / ${budget} KB ${over ? '✗ OVER BUDGET' : '✓'}`;
  console.log(`  ${name.padEnd(52)} ${kb.padStart(7)} KB${tail}`);
}
if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify(rows.map(([name, size, budget]) => ({ name, bytes: size, budgetKb: budget }))),
  );
}
if (failed) {
  console.error(`\nBudget exceeded (${failed}). Reduce the size or raise BUDGET deliberately.`);
  process.exit(1);
}
