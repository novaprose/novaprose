# @novaprose/pro

The paid plugins of the [NovaProse](https://novaprose.com) editor: comments, suggested edits,
version history, Word and PDF, page layout with headers and footers, the AI assistant, the file
manager, merge tags and templates, email, and the accessibility, spelling and link checks.

**Not released yet.** It comes out with NovaProse 1.0. Until then the same plugins ship in
`@novaprose/core` 0.x, under the MIT license.

## Using it

Import it once, before the editor is created: it registers its plugins by name, like the core's
built-in ones.

```ts
import { createEditor } from '@novaprose/core';
import '@novaprose/pro';

createEditor({
  element: document.querySelector('#editor')!,
  plugins: ['comments', 'suggestions', 'revisionhistory'],
  licenseKey: 'NP1.…',
});
```

The plugins' own functions and types come from here too: `getComments`, `listSuggestions`,
`pageLayout`, `CommentsOptions`… Word files without an editor (on a server too) are
`@novaprose/pro/docx`, email HTML is `@novaprose/pro/email`, the accessibility checks are
`@novaprose/pro/a11y`.

## License key

The key is a signed string; the editor checks it in the browser, with no server and no network
request. On development addresses (`localhost`, `*.test`, `*.local`, online sandboxes) Pro works
without a key. Elsewhere, without a valid key, everything keeps working and the editor shows a small
"Unlicensed" link; the browser console says why.

A key lists the addresses it works on and the date its updates run to: every version released up
to that date keeps working with it after the paid term ends.

```ts
import { checkLicense } from '@novaprose/pro';

const status = await checkLicense(key, location.hostname);
// { valid: true, reason: 'licensed', payload: { customer, plan, domains, updatesUntil } }
```

## License

Commercial: see [LICENSE.md](./LICENSE.md). The core and everything else in the repository are MIT.
