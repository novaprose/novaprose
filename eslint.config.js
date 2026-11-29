import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', '**/.astro/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Repository scripts and the server rendering example run in Node.
    files: [
      'scripts/**/*.mjs',
      'packages/*/scripts/**/*.mjs',
      'apps/*/scripts/**/*.mjs',
      'screen-reader/**/*.mjs',
      'examples/server-render/**/*.js',
    ],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    // The sync and drive servers are Node programs.
    files: ['apps/sync-server/src/**/*.mjs', 'apps/drive-server/src/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        TextEncoder: 'readonly',
        Buffer: 'readonly',
        Request: 'readonly',
        TransformStream: 'readonly',
      },
    },
  },
  {
    // The editor can live in a shadow root: there document.activeElement is the host, and listeners on
    // document see a retargeted event. Only through activeElement() / listenDocument() from ui/dom.ts.
    files: ['packages/core/src/**/*.ts', 'packages/pro/src/**/*.ts'],
    ignores: ['packages/core/src/ui/dom.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='document'][property.name='activeElement']",
          message: 'Shadow DOM: use activeElement(node) from ui/dom.ts.',
        },
        {
          selector:
            "CallExpression[callee.object.name='document'][callee.property.name='addEventListener']",
          message: 'Shadow DOM: use listenDocument(node, type, handler) from ui/dom.ts.',
        },
      ],
    },
  },
  {
    // NovaProse Pro is a set of ordinary plugins: it reaches the core only through its public
    // entries (the main one and @novaprose/core/plugin-kit), the way any plugin can.
    files: ['packages/pro/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/core/src/**', '../../core/**', '@novaprose/core/src/**'],
              message:
                "Pro uses the core's public entries: '@novaprose/core' or '@novaprose/core/plugin-kit'.",
            },
          ],
        },
      ],
    },
  },
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
