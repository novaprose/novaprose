import { readdirSync } from 'node:fs';
import { defineConfig } from 'tsup';
// @ts-expect-error: a repository script in JS without types
import { rawCss } from '../../scripts/esbuild-raw-css.mjs';

/**
 * The core + language packs as separate entry points: `@novaprose/core/i18n/de`.
 * A pack is only data (the type from the core is erased), so each customer downloads only their language,
 * and the first load of the core doesn't grow with the number of languages.
 */
const packs = Object.fromEntries(
  readdirSync('src/i18n/packs')
    .filter((f) => f.endsWith('.ts'))
    .map((f) => [`i18n/${f.replace('.ts', '')}`, `src/i18n/packs/${f}`]),
);

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    markdown: 'src/markdown.ts',
    // Element and attribute rules (extendedValidElements…): ~3 KB, needed by few.
    'html-rules': 'src/html-rules.ts',
    // The plugin kit: what plugins (those of @novaprose/pro too) need beyond the main entry.
    'plugin-kit': 'src/plugin-kit.ts',
    // Upload adapters for cloud storage (S3, Google Cloud Storage, Azure, Cloudinary, Uploadcare).
    upload: 'src/upload.ts',
    // Icon packs (Tabler, Phosphor): only for editors that use them.
    'icons/tabler': 'src/icons/tabler.ts',
    'icons/phosphor': 'src/icons/phosphor.ts',
    ...packs,
  },
  format: ['esm', 'cjs'],
  // Shared chunks in CommonJS too: require('@novaprose/core') and require('@novaprose/core/plugin-kit')
  // must see one copy of the core's state (services, plugin strings), not two.
  splitting: true,
  dts: true,
  clean: true,
  sourcemap: true,
  esbuildPlugins: [rawCss],
});
