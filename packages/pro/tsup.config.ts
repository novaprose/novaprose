import { defineConfig } from 'tsup';
// @ts-expect-error: a repository script in JS without types
import { rawCss } from '../../scripts/esbuild-raw-css.mjs';

/**
 * NovaProse Pro: the main entry registers the Pro plugins by name; Word, email HTML and the
 * accessibility checks are entries of their own, for a server too. The core stays outside (a peer):
 * one copy of it in an app, the one the plugins register into.
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    // Word (.docx): export and import without third-party libraries, works on the server too.
    docx: 'src/docx/index.ts',
    // Email HTML: content styles put inline, markup email clients understand (a browser or jsdom).
    email: 'src/email.ts',
    // Accessibility checks of a document (the a11ychecker plugin's rules): on a server too.
    a11y: 'src/a11y.ts',
  },
  format: ['esm', 'cjs'],
  // Shared chunks in CommonJS too: the entries share one registration and one license check.
  splitting: true,
  dts: true,
  clean: true,
  sourcemap: true,
  external: [/^@novaprose\/core(\/.*)?$/],
  // The day this build was released: a key's updates run to a date, versions released by then work.
  define: { __NOVA_PRO_RELEASE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  esbuildPlugins: [rawCss],
});
