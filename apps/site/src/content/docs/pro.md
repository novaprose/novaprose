---
title: NovaProse Pro
description: Comments, suggested edits, version history, Word and PDF, page layout, the AI assistant and the other paid plugins — what they do and how to add them.
---

NovaProse Pro is a set of plugins for products where documents are reviewed, versioned, printed
and exchanged: comments, suggested edits, version history, Word and PDF, page layout, the AI
assistant and more. The editor itself, real-time collaboration and every other plugin are free and
open source under the MIT license.

## What's in Pro

| Plugins                                                  | What they do                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| [`comments`](/guides/comments/)                          | discussions on parts of the text, with replies and @mentions      |
| [`suggestions`](/guides/suggested-edits/)                | suggesting mode: edits the author accepts or rejects              |
| [`revisionhistory`](/guides/version-history/)            | saved versions, the differences between them, restoring one       |
| [`exportword`, `importword`](/guides/word/)              | Word files, in the editor and on a server (`@novaprose/pro/docx`) |
| [`pagelayout`, `exportpdf`](/guides/pages-and-printing/) | page layout with headers, footers and page numbers; PDF files     |
| [`ai`](/guides/ai-assistant/)                            | the AI assistant, with your own model behind your own server      |
| [`drive`](/guides/files/)                                | files and folders: a file manager for links, images and video     |
| [`mergetags`, `template`](/guides/merge-tags/#templates) | merge tags such as `{{client}}`, and templates                    |
| [`email`](/guides/email/)                                | HTML that email clients show as it is (`@novaprose/pro/email`)    |
| [`a11ychecker`](/guides/accessibility-checker/)          | accessibility checks of the content (`@novaprose/pro/a11y`)       |
| [`spellchecker`](/guides/spell-check/)                   | spell checking through your own service                           |
| [`linkchecker`](/guides/link-checker/)                   | links that lead nowhere, marked as you write                      |

Pro also brings security fixes for supported versions and support by email. Plans and prices are on
the [pricing page](/pricing/).

## Add it

```sh
npm install @novaprose/pro
```

Import it once, before the first editor is created. It registers its plugins by name, the way the
core's built-in plugins are:

```ts
import { createEditor } from '@novaprose/core';
import '@novaprose/pro';

createEditor({
  element: document.querySelector('#editor')!,
  plugins: ['comments', 'suggestions', 'revisionhistory'],
  licenseKey: 'NP1.…',
});
```

The plugins' functions and types come from the same package: `getComments`, `listSuggestions`,
`pageLayout`, `CommentsOptions`, `AiRequest`… Their options join the core's typed
`pluginOptions`, so your code editor completes them. In React, Vue and Angular, `licenseKey` goes
with the other core options in `init`; `<novaprose-editor>` takes `license-key`.

### Without a build step

Load Pro's script after the NovaProse script, both before the editor:

```html
<script src="https://cdn.jsdelivr.net/npm/@novaprose/web-component@1/dist/novaprose.global.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@novaprose/pro@1/dist/novaprose-pro.global.js"></script>

<novaprose-editor plugins="comments suggestions" license-key="NP1.…"></novaprose-editor>
```

Pro's script uses the editor core the first script brought, so a page has one. Its other parts load
from next to it when they are needed. With the [TinyMCE drop-in](/migrate/), load Pro's script after
it and before `tinymce.init()`: premium plugin names such as `tinycomments` then map to Pro's, and
`license_key` takes your NovaProse key.

## The license key

A key is a signed string. The editor checks it in the browser, with no server and no network
request. It names the addresses it is for (`app.example.com`, or `*.example.com` for every
subdomain) and the date its updates run to: every version released up to that date keeps working
with it after the paid term ends.

- **Development addresses need no key:** `localhost`, `127.0.0.1`, `*.localhost`, `*.test`,
  `*.local` and online sandboxes (StackBlitz, CodeSandbox).
- **Without a valid key** on any other address, everything keeps working: the editor shows a small
  "Unlicensed NovaProse Pro" link in its status bar, and the browser console says what is wrong with
  the key.
- **To check a key yourself:**

  ```ts
  import { checkLicense } from '@novaprose/pro';

  const status = await checkLicense(key, location.hostname);
  // { valid: true, reason: 'licensed', payload: { customer, plan, domains, updatesUntil } }
  ```

## License

Pro's code is public: read it, review it and try it on your own computer. Using it in production
needs a paid license; the terms are in
[packages/pro/LICENSE.md](https://github.com/novaprose/novaprose/blob/main/packages/pro/LICENSE.md).
Everything else in NovaProse stays under the MIT license.
