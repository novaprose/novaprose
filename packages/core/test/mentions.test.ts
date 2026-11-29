import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, getMentions, type Editor, type MentionUser } from '../src';

/** Mentions: a node in the text, searching for people, "@" in comments, security. */

const PEOPLE: MentionUser[] = [
  { id: 'u1', name: 'Anna Ivanova', description: 'Head of Sales' },
  { id: 'u2', name: 'Boris Petrov' },
  { id: 'bad id"><img>', name: 'Evil' },
];
const fetchPeople = (query: string) =>
  PEOPLE.filter((p) => p.name.toLowerCase().startsWith(query.toLowerCase()));

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
});

function mount(
  content: string,
  pluginOptions: Record<string, unknown> = {},
  plugins = ['mentions'],
) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    element,
    content,
    plugins,
    pluginOptions: { mentions: { fetch: fetchPeople }, ...pluginOptions },
  });
  editors.push(editor);
  return editor;
}

const spec = (editor: Editor) =>
  editor.ui.registry.getAutocompleters().find(([name]) => name === 'mentions')![1];

describe('mentions in the text', () => {
  it('HTML round trip without changes; getMentions tells who is mentioned', () => {
    const html =
      '<p>Ask <span data-mention="u1">@Anna Ivanova</span> and <span data-mention="u2">@Boris Petrov</span>, <span data-mention="u1">@Anna Ivanova</span></p>';
    const editor = mount(html);
    expect(editor.getHTML()).toBe(html);
    expect(getMentions(editor)).toEqual([
      { id: 'u1', name: 'Anna Ivanova' },
      { id: 'u2', name: 'Boris Petrov' },
    ]);
  });

  it('"@" searches for people: invalid ids are dropped, a choice inserts the mention and a space', async () => {
    const onMention = vi.fn();
    const editor = mount('<p>Hi</p>', { mentions: { fetch: fetchPeople, onMention } });
    await editor.ready;
    const items = await spec(editor).fetch('', editor);
    expect(items.map((i) => i.label)).toEqual(['Anna Ivanova', 'Boris Petrov']);
    expect(items[0]!.detail).toBe('Head of Sales');

    const end = editor.view.state.doc.content.size - 1;
    const tr = editor.view.state.tr.insertText(' @an', end);
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 4)));
    const to = editor.view.state.selection.from;
    spec(editor).onSelect(items[0]!, { from: to - 3, to }, editor);
    expect(editor.getHTML()).toBe('<p>Hi <span data-mention="u1">@Anna Ivanova</span>&nbsp;</p>');
    expect(onMention).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1', name: 'Anna Ivanova' }),
      editor,
    );
  });

  it('the id and name are checked on output too (a document from JSON)', () => {
    const editor = mount('<p></p>');
    editor.setContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'mention', attrs: { id: 'x" onclick="alert(1)', name: '<img src=x>' } },
          ],
        },
      ],
    });
    const html = editor.getHTML();
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x&gt;');
  });

  it('without the plugin a mention becomes regular text', () => {
    const editor = mount('<p><span data-mention="u1">@Anna</span></p>', {}, []);
    expect(editor.getHTML()).toBe('<p>@Anna</p>');
  });
});
