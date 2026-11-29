import '../src/register';
import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getComments } from '../src';
import { createEditor, type Editor, type MentionUser } from '@novaprose/core';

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

describe('"@" in comments', () => {
  async function commentEditor(onMention = vi.fn()) {
    const editor = mount(
      '<p>Plan text</p>',
      {
        comments: { author: { id: 'me', name: 'Me' }, onMention },
      },
      ['comments', 'mentions'],
    );
    const comments = getComments(editor)!;
    editor.view.dispatch(
      editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 1, 5)),
    );
    comments.startComment();
    await comments.openPanel();
    await new Promise((r) => setTimeout(r, 0));
    const textarea = editor.root.querySelector<HTMLTextAreaElement>('.nova-comments textarea')!;
    return { editor, comments, textarea, onMention };
  }

  const typeInto = async (textarea: HTMLTextAreaElement, value: string) => {
    textarea.value = value;
    textarea.setSelectionRange(value.length, value.length);
    textarea.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 0));
  };
  const key = (textarea: HTMLTextAreaElement, k: string, init: KeyboardEventInit = {}) =>
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));

  it('a list of people, arrows and Enter; mentioned people are saved and get a notification', async () => {
    const { editor, comments, textarea, onMention } = await commentEditor();
    expect(textarea.getAttribute('role')).toBe('combobox');
    await typeInto(textarea, 'Please check @');
    const options = editor.root.querySelectorAll('.nova-mention-option');
    expect([...options].map((o) => o.textContent)).toEqual([
      'AIAnna IvanovaHead of Sales',
      'BPBoris Petrov',
    ]);
    expect(textarea.getAttribute('aria-expanded')).toBe('true');
    key(textarea, 'ArrowDown');
    key(textarea, 'Enter');
    expect(textarea.value).toBe('Please check @Boris Petrov ');
    expect(textarea.getAttribute('aria-expanded')).toBe('false');

    key(textarea, 'Enter', { ctrlKey: true });
    const comment = comments.store.threads()[0]!.comments[0]!;
    expect(comment.mentions).toEqual([{ id: 'u2', name: 'Boris Petrov' }]);
    expect(onMention).toHaveBeenCalledWith(
      expect.objectContaining({ users: [{ id: 'u2', name: 'Boris Petrov' }] }),
    );
    // In the comment text the name is highlighted.
    expect(editor.root.querySelector('.nova-comment-mention')?.textContent).toBe('@Boris Petrov');
  });

  it("a person picked but then erased from the text isn't notified; Esc closes only the list", async () => {
    const { editor, comments, textarea, onMention } = await commentEditor();
    await typeInto(textarea, '@an');
    key(textarea, 'Enter');
    await typeInto(textarea, '@bo');
    key(textarea, 'Escape');
    expect(comments.pending()).not.toBeNull();
    expect(editor.root.querySelector('.nova-mention-list')!.hasAttribute('hidden')).toBe(true);
    await typeInto(textarea, 'never mind');
    key(textarea, 'Enter', { ctrlKey: true });
    expect(comments.store.threads()[0]!.comments[0]!.mentions).toBeUndefined();
    expect(onMention).not.toHaveBeenCalled();
  });
});
