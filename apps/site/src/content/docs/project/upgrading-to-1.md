---
title: Upgrading to 1.0
description: What moves in NovaProse 1.0 — the paid plugins go to @novaprose/pro — and the few lines to change.
---

In 1.0 the paid plugins move from `@novaprose/core` to their own package, [NovaProse Pro](/pro/).
Their names, options and documents stay the same: an upgrade changes a few imports and adds a
license key.

## What moves

| Before                                                                                                                                                                                                                                   | In 1.0                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| plugins `comments`, `suggestions`, `revisionhistory`, `exportword`, `importword`, `exportpdf`, `pagelayout`, `ai`, `drive`, `mergetags`, `template`, `email`, `a11ychecker`, `spellchecker`, `linkchecker`                               | registered by `import '@novaprose/pro'` |
| `getComments`, `listSuggestions`, `resolveSuggestions`, `suggestionsResult`, `isSuggesting`, `setSuggesting`, `pageLayout`, `PAGE_SIZES` and the plugins' types (`CommentsOptions`, `AiRequest`, `DriveAdapter`…) from `@novaprose/core` | from `@novaprose/pro`                   |
| `@novaprose/core/docx`                                                                                                                                                                                                                   | `@novaprose/pro/docx`                   |
| `@novaprose/core/email`                                                                                                                                                                                                                  | `@novaprose/pro/email`                  |
| `@novaprose/core/a11y`                                                                                                                                                                                                                   | `@novaprose/pro/a11y`                   |

Image optimization before upload (`imageOptimize`), printing, real-time collaboration, the comment
store of `@novaprose/collab` and everything else stay in the free packages.

## Steps

1. Add the package: `npm install @novaprose/pro`.
2. Import it once, before the first editor is created — in the file that creates editors, or the
   entry of your app:

   ```ts
   import '@novaprose/pro';
   ```

3. Change the imports from the table above.
4. Add your license key: `licenseKey: 'NP1.…'` in the editor's options (`license-key="…"` on
   `<novaprose-editor>`). Development addresses need none.
5. Pages that load NovaProse from a CDN: add Pro's script after the NovaProse script, as on the
   [Pro page](/pro/#without-a-build-step).

A Pro plugin listed without `@novaprose/pro` is skipped, and the console says it is part of
NovaProse Pro. With the TinyMCE compatibility layer, premium plugin names (`tinycomments`,
`suggestededits`…) work once Pro is loaded; without it, the console names them too, and
`npx @novaprose/tinymce-compat migrate` lists them under "Plugins in NovaProse Pro".

## What stays the same

- Plugin names and their `pluginOptions`.
- Your saved documents: HTML and JSON open as before — comments, suggestions and merge tags are the
  same markup.
- The collaboration packages and the sync server.
