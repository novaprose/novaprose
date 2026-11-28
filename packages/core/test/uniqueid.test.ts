import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createEditor,
  listSuggestions,
  REMOTE_CHANGE_META,
  type Editor,
  type EditorOptions,
} from '../src';

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
  document.body.innerHTML = '';
});

function make(
  content: string | Record<string, unknown>,
  options: Partial<EditorOptions> = {},
): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createEditor({ element, content, plugins: ['uniqueid'], ...options });
  editors.push(editor);
  return editor;
}

/** The ids of the blocks, in document order (null: none). */
const ids = (editor: Editor) => {
  const out: (string | null)[] = [];
  editor.view.state.doc.descendants((node) => {
    if ('blockId' in node.attrs) out.push(node.attrs.blockId as string | null);
    return true;
  });
  return out;
};

const cursor = (editor: Editor, pos: number) =>
  editor.view.dispatch(
    editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, pos)),
  );

const UUID = /^[0-9a-f-]{36}$/;

describe('uniqueid', () => {
  it('the opening document: every block gets its own id, outside undo history', () => {
    const editor = make('<h2>Title</h2><p>One</p><p>Two</p><ul><li><p>Item</p></li></ul>');
    const list = ids(editor);
    expect(list).toHaveLength(4);
    expect(list.every((id) => UUID.test(id ?? ''))).toBe(true);
    expect(new Set(list).size).toBe(4);
    expect(editor.getHTML()).toContain(`<h2 data-id="${list[0]}">Title</h2>`);
    expect(editor.can('undo')).toBe(false);
  });

  it('ids in the HTML are kept: the round trip changes nothing', () => {
    const html = '<p data-id="a1">x</p><h2 data-id="b2">y</h2>';
    expect(make(html).getHTML()).toBe(html);
  });

  it('Enter in the middle: the first half keeps the id, the second gets a new one; at the end too', () => {
    const editor = make('<p data-id="keep">Hello world</p>');
    cursor(editor, 6);
    // Split the way the Enter key does: the new half is a copy of the block, id included.
    editor.view.dispatch(editor.view.state.tr.split(6));
    const list = ids(editor);
    expect(list[0]).toBe('keep');
    expect(list[1]).toMatch(UUID);
    cursor(editor, editor.view.state.doc.content.size - 1);
    editor.view.dispatch(editor.view.state.tr.split(editor.view.state.selection.from));
    const after = ids(editor);
    expect(after).toHaveLength(3);
    expect(new Set(after).size).toBe(3);
    // Splitting is one undo step: the id comes and goes with it.
    editor.exec('undo');
    expect(ids(editor)).toEqual(list);
  });

  it('a copy of a block gets its own id, even pasted before the original; a moved block keeps its id', () => {
    const editor = make('<p data-id="first">One</p><p data-id="second">Two</p>');
    cursor(editor, 1);
    editor.view.pasteHTML('<p data-id="second">Copy</p>');
    const list = ids(editor);
    expect(list.filter((id) => id === 'second')).toHaveLength(1);
    expect(editor.getHTML()).toContain('<p data-id="second">Two</p>');
    // Moving a block down and back keeps every id where it was.
    const before = editor.getHTML();
    cursor(editor, 1);
    editor.exec('moveBlockDown');
    expect(ids(editor).sort()).toEqual([...list].sort());
    editor.exec('moveBlockUp');
    expect(editor.getHTML()).toBe(before);
  });

  it('a paragraph that becomes a heading keeps its id', () => {
    const editor = make('<p data-id="p1">Text</p>');
    cursor(editor, 2);
    editor.exec('h2');
    expect(editor.getHTML()).toBe('<h2 data-id="p1">Text</h2>');
  });

  it('garbage ids from JSON are replaced; nothing unsafe reaches the HTML', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 42 }, content: [{ type: 'text', text: 'a' }] },
        {
          type: 'paragraph',
          attrs: { blockId: '"><script>' },
          content: [{ type: 'text', text: 'b' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId: 'x'.repeat(100) },
          content: [{ type: 'text', text: 'c' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId: { nested: true } },
          content: [{ type: 'text', text: 'd' }],
        },
      ],
    };
    const editor = make(json);
    expect(ids(editor).every((id) => UUID.test(id ?? ''))).toBe(true);
    expect(editor.getHTML()).not.toMatch(/script|xxxxxxxxxx|object/);
  });

  it('options: the attribute name, the kinds of nodes and the generator (repeating itself)', () => {
    let n = 0;
    const editor = make('<h2>T</h2><p>a</p><p>b</p>', {
      pluginOptions: {
        uniqueid: {
          attribute: 'data-block',
          types: ['paragraph'],
          generateId: () => `p${n++ % 2}`,
        },
      },
    });
    const html = editor.getHTML();
    expect(html).toMatch(/^<h2>T<\/h2><p data-block="p0">a<\/p><p data-block="[^"]+">b<\/p>$/);
    expect(new Set(ids(editor)).size).toBe(2);
    // A name that isn't a data-* attribute falls back to data-id.
    const other = make('<p>x</p>', { pluginOptions: { uniqueid: { attribute: 'onclick' } } });
    expect(other.getHTML()).toMatch(/^<p data-id="[^"]+">x<\/p>$/);
  });

  it('with content rules (validElements) the ids stay and editing goes on as usual', () => {
    const editor = make('<p>One</p><p>Two</p>', { validElements: 'p,strong' });
    editor.view.dispatch(editor.view.state.tr.split(3));
    expect(editor.getHTML()).toMatch(
      /^<p data-id="[^"]+">On<\/p><p data-id="[^"]+">e<\/p><p data-id="[^"]+">Two<\/p>$/,
    );
    expect(new Set(ids(editor)).size).toBe(3);
  });

  it("collaborators' edits are left as they are: their editors give the ids", () => {
    const editor = make('<p data-id="a">One</p>');
    const { schema } = editor.view.state;
    const tr = editor.view.state.tr
      .insert(
        editor.view.state.doc.content.size,
        schema.nodes.paragraph!.create(null, schema.text('Two')),
      )
      .setMeta(REMOTE_CHANGE_META, true);
    editor.view.dispatch(tr);
    expect(ids(editor)).toEqual(['a', null]);
  });

  it('suggesting mode: the same suggestions with ids as without them', () => {
    const kinds = (plugins: string[]) => {
      const editor = make('<p data-id="a">Hello world</p>', {
        plugins,
        pluginOptions: { suggestions: { author: { id: 'u1', name: 'Anna' }, enabled: true } },
      });
      cursor(editor, 6);
      editor.view.dispatch(editor.view.state.tr.split(6));
      editor.view.dispatch(editor.view.state.tr.insertText('!'));
      return listSuggestions(editor.view.state.doc).map((s) => s.kind);
    };
    const plain = kinds(['suggestions']);
    expect(plain.length).toBeGreaterThan(0);
    expect(kinds(['suggestions', 'uniqueid'])).toEqual(plain);
  });
});
