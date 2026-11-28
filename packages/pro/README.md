# @novaprose/pro

The paid modules of the [NovaProse](https://novaprose.com) editor: comments, suggested edits,
version history, Word and PDF, page layout with headers and footers, the AI assistant, the file
manager, merge tags and templates, email mode, and the accessibility, spelling and link checks.

**Not released yet.** The modules move here from `@novaprose/core` before NovaProse 1.0; until then
they ship in the core, under MIT, as in every 0.x version.

## License key

A license key is a signed string you put into the editor's options; the editor checks it in the
browser, with no server and no network request. On development addresses (`localhost`, `*.test`,
`*.local`, online sandboxes) Pro works without a key.

```ts
import { checkLicense } from '@novaprose/pro';

const status = await checkLicense(key, location.hostname);
// { valid: true, reason: 'licensed', payload: { customer, plan, domains, updatesUntil } }
```

A key lists the addresses it works on and the date its updates run to: every version released up
to that date keeps working with it after the paid term ends.

## License

Commercial: see [LICENSE.md](./LICENSE.md). The core and everything else in the repository are MIT.
