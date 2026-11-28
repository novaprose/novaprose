---
title: Block ids
description: A stable, unique id on every block, so your own data (comments in your backend, analytics, sync) can point at a paragraph or a heading.
---

Sometimes your application needs to point at a block: a comment stored in your own database, an
analytics event, a sync with another system, a link to a paragraph. With the `uniqueid` plugin,
every block carries an id of its own:

```ts
createEditor({ element, plugins: ['uniqueid'] });
// <h2 data-id="3f2c9a6e-…">Title</h2><p data-id="9b1d4e07-…">Text</p>
```

In `getJSON()` the id is `attrs.blockId`; in `getHTML()` it is the `data-id` attribute.

## How ids behave

- **Every block gets one** when the editor opens, and every new block (Enter, a paste, a block from a
  command) gets a new one. Ids that arrive in the HTML or JSON are kept.
- **A copy gets its own id.** Paste a paragraph from the same document and the copy gets a new id; the
  original keeps its id, even if the copy lands before it.
- **A moved block keeps its id** (dragging a block, Alt+Shift+↑/↓), and so does a block whose kind
  changes: a paragraph that becomes a heading, a paragraph put into a list.
- **Splitting a block:** the first half keeps the id, the second half gets a new one.
- **Undo and suggestions:** giving ids is not an edit. It is not a step in undo history and never
  becomes a suggestion in suggesting mode.
- **Collaboration:** each editor gives ids to the blocks its own author creates; the ids travel with
  the document to everyone else.
- **Unique within the document.** An id that arrives from another document is kept unless this
  document already has it.

## Options

```ts
createEditor({
  element,
  plugins: ['uniqueid'],
  pluginOptions: {
    uniqueid: {
      attribute: 'data-block', // the HTML attribute: a data-* name ('data-id' by default)
      types: ['paragraph', 'heading'], // which nodes; 'textblock' by default, or 'all'
      generateId: () => crypto.randomUUID(), // the default
    },
  },
});
```

| Option       | Default             | What it does                                                                                     |
| ------------ | ------------------- | ------------------------------------------------------------------------------------------------ |
| `attribute`  | `'data-id'`         | the HTML attribute; anything that isn't a `data-*` name falls back to `data-id`                  |
| `types`      | `'textblock'`       | node names, `'textblock'` (every block that holds text) or `'all'` (every node but the document) |
| `generateId` | `crypto.randomUUID` | makes a new id; letters, digits, `_`, `.` and `-`, up to 64 characters                           |

An id that isn't made of those characters (from your JSON or HTML) is replaced with a new one, so
nothing unexpected reaches the HTML.

## Find a block by its id

```ts
function findBlock(editor: Editor, id: string): number | null {
  let found: number | null = null;
  editor.view.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.attrs.blockId === id) found = pos;
    return true;
  });
  return found;
}
```
