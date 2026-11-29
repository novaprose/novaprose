---
title: Merge tags
description: Template variables like “Customer name” or “Order number” that your server fills in when it prints or sends the document.
---

:::note[NovaProse Pro]
Merge tags and templates are part of [NovaProse Pro](/pro/): `import '@novaprose/pro'` before the editor is
created, and set `licenseKey`. Development addresses need no key.
:::

The `mergetags` plugin adds template variables to the editor: receipts, contracts, email templates
and other documents where your server replaces “Customer name” or “Order number” with real values.
In the text a variable is one unit — it cannot be edited letter by letter, and
<kbd>Backspace</kbd> removes it whole.

```ts
createEditor({
  element,
  plugins: ['mergetags'],
  toolbar: 'undo redo | mergetags | bold italic',
  pluginOptions: {
    mergetags: {
      list: [
        {
          title: 'Customer',
          items: [
            { key: 'client', label: 'Customer name' },
            { key: 'phone', label: 'Phone' },
          ],
        },
        { key: 'orderId', label: 'Order number' },
      ],
    },
  },
});
```

People insert a variable from the `mergetags` toolbar button (grouped list) or by typing
<kbd>{{</kbd> and a few letters of its name.

## Saved HTML

```html
<p>Order № <span data-mergetag="orderId" contenteditable="false">Order number</span></p>
```

Your server finds every element with the attribute and replaces it with the value. If your
templates already use another attribute, set it — for example `attribute: 'data-var'`. Only
`data-*` names are accepted.

- The label shown in the editor always comes from `list`, so renaming a variable does not require
  touching saved templates.
- A key that is not in `list` is kept and highlighted with a dashed outline instead of being
  dropped, so old templates never lose data.
- The variable's own inline styles (a coloured chip from another editor) are ignored: they do not
  turn into bold or coloured text around it.
- Keys may contain letters, digits and `_ . : -`; anything else is rejected.

## Templates

The `template` plugin adds **Insert template**: people pick one of your templates, see its
description and a preview, and insert it at the cursor.

```ts
plugins: ['template'],
pluginOptions: {
  template: {
    templates: [
      { title: 'Signature', description: 'Name and title', content: '<p>Best regards,<br>{$name}</p>' },
      { title: 'Contract', description: 'The standard contract', url: '/templates/contract.html' },
    ],
    values: { name: 'Anna Petrova' },
  },
},
```

- `templates` is a list of `{ title, description, content }` or `{ title, description, url }`, the
  URL of a JSON list, or a function that returns the list.
- `{$name}` becomes `values.name`, inserted as text.
- An element with the class `selcontent` gets the selected text; `cdate` and `mdate` get the date
  (`creationDateFormat`, `%Y-%m-%d` by default).
- When a template has a `div.mceTmpl`, only what is inside it is inserted.
