import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, REMOTE_CHANGE_META, type Editor, type EditorOptions } from '../src';

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function make(options: Omit<EditorOptions, 'element'>): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createEditor({ element, ...options });
  editors.push(editor);
  return editor;
}

const type = (editor: Editor, text: string) =>
  editor.view.dispatch(editor.view.state.tr.insertText(text));

function caretAtEnd(editor: Editor) {
  const { doc } = editor.view.state;
  editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.atEnd(doc)));
}

describe('maxLength', () => {
  it('typing stops at the limit and the limit is announced, once in a while', () => {
    const editor = make({ content: '<p>abc</p>', maxLength: 5 });
    const announce = vi.spyOn(editor.ui, 'announce');
    caretAtEnd(editor);
    type(editor, 'de');
    type(editor, 'f');
    type(editor, 'g');
    expect(editor.getHTML()).toBe('<p>abcde</p>');
    expect(editor.getCharacterCount()).toBe(5);
    expect(announce.mock.calls).toEqual([['Character limit reached: 5']]);
  });

  it('at the limit, deleting and replacing with text no longer than the selection still work', () => {
    const editor = make({ content: '<p>abcde</p>', maxLength: 5 });
    const { tr } = editor.view.state;
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 2, 4)));
    type(editor, 'X');
    expect(editor.getHTML()).toBe('<p>aXde</p>');
    type(editor, 'YZ'); // one character too many: refused whole
    expect(editor.getHTML()).toBe('<p>aXde</p>');
    type(editor, 'Y');
    expect(editor.getHTML()).toBe('<p>aXYde</p>');
  });

  it('setContent and collaborators may bring more; then the text can only shrink', () => {
    const editor = make({ content: '<p>ab</p>', maxLength: 3 });
    editor.setContent('<p>abcdef</p>');
    expect(editor.getCharacterCount()).toBe(6);
    caretAtEnd(editor);
    type(editor, 'g');
    expect(editor.getHTML()).toBe('<p>abcdef</p>');
    const remote = editor.view.state.tr.insertText('!').setMeta(REMOTE_CHANGE_META, true);
    editor.view.dispatch(remote);
    expect(editor.getHTML()).toBe('<p>abcdef!</p>');
    editor.view.dispatch(
      editor.view.state.tr.delete(
        editor.view.state.doc.content.size - 3,
        editor.view.state.doc.content.size - 1,
      ),
    );
    expect(editor.getHTML()).toBe('<p>abcde</p>');
  });

  it('a paste is cut at the limit, across paragraphs too', () => {
    const editor = make({ content: '<p>abc</p>', maxLength: 8 });
    caretAtEnd(editor);
    editor.view.pasteHTML('<p>12</p><p>3456789</p>');
    expect(editor.getCharacterCount()).toBe(8);
    expect(editor.getHTML()).toBe('<p>abc12</p><p>345</p>');
    // Undo takes the cut paste back in one step.
    editor.exec('undo');
    expect(editor.getHTML()).toBe('<p>abc</p>');
  });

  it('a paste into a full editor adds nothing', () => {
    const editor = make({ content: '<p>abcde</p>', maxLength: 5 });
    caretAtEnd(editor);
    editor.view.pasteText('more');
    expect(editor.getHTML()).toBe('<p>abcde</p>');
  });

  it('counts characters, not UTF-16 units; images do not count', () => {
    const editor = make({
      content: '<p>a😀b<img src="https://example.com/x.png" alt="x"></p>',
      maxLength: 4,
    });
    expect(editor.getCharacterCount()).toBe(3);
    caretAtEnd(editor);
    type(editor, '😀');
    type(editor, 'c');
    expect(editor.getCharacterCount()).toBe(4);
  });

  it('the status bar shows how many of the allowed characters are used', () => {
    vi.useFakeTimers();
    const editor = make({ content: '<p>abc</p>', maxLength: 10 });
    const count = () => editor.root.querySelector('.nova-charcount')?.textContent;
    expect(count()).toBe('3 of 10 characters');
    caretAtEnd(editor);
    type(editor, 'de');
    vi.advanceTimersByTime(300);
    expect(count()).toBe('5 of 10 characters');
  });

  it('no limit for zero, negative, NaN or a string; no counter either', () => {
    for (const maxLength of [0, -3, Number.NaN, '5' as unknown as number]) {
      const editor = make({ content: '<p>abc</p>', maxLength });
      caretAtEnd(editor);
      type(editor, 'defgh');
      expect(editor.getCharacterCount()).toBe(8);
      expect(editor.root.querySelector('.nova-charcount')).toBeNull();
    }
  });
});
