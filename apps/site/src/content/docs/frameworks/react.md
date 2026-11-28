---
title: React
description: "React component and hooks for NovaProse: controlled value, React Hook Form, Next.js."
---

<!-- Generated from packages/react/README.md: edit the README, then run pnpm --filter @novaprose/site sync-docs -->

React bindings for the [NovaProse](/getting-started/) rich text
editor: a ready-made `<NovaProseEditor>` component and hooks for building your own UI
(`useEditor`, `useEditorState`, `useCommand`). React 18 and 19, SSR-safe (Next.js, Remix).

```bash
npm install @novaprose/react @novaprose/core
```

```tsx
import '@novaprose/core/style.css';
```

## Component

```tsx
import { useState } from 'react';
import { NovaProseEditor } from '@novaprose/react';

function Post() {
  const [html, setHtml] = useState('<p>Hello</p>');
  return (
    <NovaProseEditor
      value={html}
      onChange={setHtml}
      init={{ toolbar: 'undo redo | bold italic | link image', menubar: true }}
    />
  );
}
```

| Prop                                                                  | What it does                                                                                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `value` / `onChange(html, editor)`                                    | controlled mode; an external `value` is not added to undo history and does not call `onChange` |
| `defaultValue`                                                        | uncontrolled mode                                                                              |
| `init`                                                                | any core option (`toolbar`, `menubar`, `plugins`, `uploadImage`…)                              |
| `editable`                                                            | read-only mode, can change at any time                                                         |
| `placeholder`, `toolbar`, `plugins`, `prosemirrorPlugins`, `language` | common options as props (take precedence over `init`)                                          |
| `name`                                                                | renders `<input type="hidden">` with the HTML for native forms and `FormData`                  |
| `onReady`, `onFocus`, `onBlur`                                        | lifecycle and focus events                                                                     |
| `id`, `className`, `style`                                            | container attributes                                                                           |
| `ref`                                                                 | the `Editor` instance (`getHTML`, `exec`, `focus`…)                                            |

`init` is read on mount. To apply new options, change the component `key`.

### React Hook Form

```tsx
<Controller
  name="body"
  control={control}
  rules={{ validate: (html) => html !== '<p></p>' || 'Please write something' }}
  render={({ field }) => (
    <NovaProseEditor
      ref={field.ref} // lets RHF focus the editor on a validation error
      value={field.value}
      onChange={field.onChange}
      onBlur={field.onBlur}
    />
  )}
/>
```

`reset()` changes `value` from outside. That does not trigger `onChange`, so the field does not
become dirty.

### Next.js (App Router)

The package is marked `'use client'`, so you can import it directly from a server component. The
server renders an empty container; the editor is created in the browser.

## Hooks: build your own UI

```tsx
import {
  useCommand,
  useEditor,
  useEditorState,
  type CommandName,
  type Editor,
} from '@novaprose/react';

function Button({ editor, command }: { editor: Editor | null; command: CommandName }) {
  const { active, enabled, run } = useCommand(editor, command);
  return (
    <button
      aria-pressed={active}
      disabled={!enabled}
      onMouseDown={(e) => e.preventDefault()} // keep focus in the text
      onClick={run}
    >
      {command}
    </button>
  );
}

function MyEditor() {
  const { ref, editor } = useEditor({ content: '<p>…</p>', toolbar: false });
  const words = useEditorState(editor, (e) => e.getText().split(/\s+/).filter(Boolean).length);
  return (
    <>
      <Button editor={editor} command="bold" />
      <div ref={ref} />
      <p>Words: {words ?? 0}</p>
    </>
  );
}
```

- `useEditor(options, deps?)` returns `{ ref, editor, nodeViews }`. Callbacks in `options` are always the
  latest ones; changing `deps` recreates the editor.
- `useEditorState(editor, selector, isEqual?)` re-renders only when the selector result changes
  (shallow comparison by default).
- `useCommand(editor, name)` returns `{ active, enabled, run }` for a named command.
- More: block type lists, links, colors, a menu over the selection —
  [Your own toolbar](https://novaprose.com/guides/headless/).

## Collaboration: who is here and whether it's saved

With [`@novaprose/collab`](https://novaprose.com/guides/collaboration/), `useCollabState` follows the
connection and the people in the document. The component re-renders when they change; cursor moves
don't count.

```tsx
import { collab } from '@novaprose/collab';
import { useCollabState, useEditor } from '@novaprose/react';
import { useMemo } from 'react';

function SharedEditor({ token, name }: { token: string; name: string }) {
  const sync = useMemo(
    () => collab({ url: 'wss://sync.example.com', document: 'post-42', token, user: { name } }),
    [token, name],
  );
  const { ref } = useEditor({ plugins: [sync] }, [sync]);
  const state = useCollabState(sync);
  const saved =
    state?.status === 'connected'
      ? state.unsyncedChanges > 0
        ? 'Saving…'
        : 'All changes saved'
      : state?.status === 'connecting'
        ? 'Connecting…'
        : 'Offline: your changes will be sent when the connection is back';
  return (
    <>
      <p>{saved}</p>
      <ul aria-label="In the document">
        {state?.participants.map((p) => (
          <li key={p.clientId} style={{ color: p.color }}>
            {p.name}
            {p.self ? ' (you)' : ''}
          </li>
        ))}
      </ul>
      <div ref={ref} />
    </>
  );
}
```

- `status`: `'connecting'`, `'connected'` or `'disconnected'`; `synced`: the document is in sync with
  the server; `unsyncedChanges`: local changes the server hasn't confirmed yet (0 means saved);
  `participants`: `{ clientId, name, color, self }`, your own client first.
- Any object with `state()` and `subscribe(listener)` works: the hook doesn't depend on the collab
  package.

## Node views: draw a node with a component

```tsx
import { definePlugin } from '@novaprose/core';
import { NodeViewContent, reactNodeView, type NodeViewProps } from '@novaprose/react';

function Callout({ node, updateAttributes }: NodeViewProps) {
  return (
    <div className="callout" data-tone={String(node.attrs.tone)}>
      <div contentEditable={false}>
        <select
          value={String(node.attrs.tone)}
          onChange={(e) => updateAttributes({ tone: e.target.value })}
        >
          <option value="info">Info</option>
          <option value="warning">Warning</option>
        </select>
      </div>
      <NodeViewContent />
    </div>
  );
}

const callout = definePlugin({
  name: 'callout',
  nodes: { callout: calloutSpec }, // parseDOM / toDOM as usual
  nodeViews: { callout: reactNodeView(Callout) },
});

<NovaProseEditor plugins={[callout]} />;
```

- The component renders inside your React tree (a portal), so your context — theme, translations,
  stores — works. With `useEditor`, render the `nodeViews` it returns next to the container.
- `updateAttributes()` is one undo step; `useNodeView()` gives nested components the same props.
- The saved HTML still comes from `toDOM`. Details: [Node views](https://novaprose.com/guides/node-views/).
