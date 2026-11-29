import '../src/register';
import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listSuggestions } from '../src';
import { createEditor, type Editor } from '@novaprose/core';

/** The autocorrect plugin in an editor: typing, Backspace, undo, Enter, the menu and the options. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

async function mount(
  content = '<p></p>',
  options: Record<string, unknown> = {},
  plugins: string[] = ['autocorrect'],
  more: Record<string, unknown> = {},
) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    element,
    content,
    plugins,
    pluginOptions: { autocorrect: options, ...more },
  });
  editors.push(editor);
  await editor.ready;
  // The cursor at the end of the text.
  const end = TextSelection.atEnd(editor.view.state.doc);
  editor.view.dispatch(editor.view.state.tr.setSelection(end));
  return editor;
}

/** Types text the way a keyboard does: each character through handleTextInput. */
async function type(e: Editor, text: string) {
  for (const ch of text) {
    const { from, to } = e.view.state.selection;
    const handled = e.view.someProp('handleTextInput', (f) =>
      f(e.view, from, to, ch, () => e.view.state.tr.insertText(ch, from, to)),
    );
    if (!handled) e.view.dispatch(e.view.state.tr.insertText(ch, from, to));
    // The correction comes right after the character is in the document.
    await Promise.resolve();
  }
}

const text = (e: Editor) => e.view.state.doc.textContent;

describe('autocorrect with NovaProse Pro', () => {
  it('in suggesting mode the corrected word is still one suggestion of yours', async () => {
    const e = await mount('<p>Start</p>', {}, ['autocorrect', 'suggestions'], {
      suggestions: { enabled: true, author: { id: 'u1', name: 'Ann' } },
    });
    await type(e, ' teh ');
    expect(text(e)).toBe('Start the ');
    const suggestions = listSuggestions(e.view.state.doc);
    expect(suggestions.map((s) => [s.kind, s.text])).toEqual([['insert', ' the ']]);
  });
});
