import '../src/register';
import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it } from 'vitest';
import { listSuggestions } from '../src';
import { createEditor, type Editor, type EditorOptions } from '@novaprose/core';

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

const cursor = (editor: Editor, pos: number) =>
  editor.view.dispatch(
    editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, pos)),
  );

describe('uniqueid with NovaProse Pro', () => {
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
