import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, definePlugin } from '../src';
import * as kit from '../src/plugin-kit';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('plugin kit', () => {
  it('exports what plugins need', () => {
    for (const name of [
      'h',
      'icon',
      'activeElement',
      'listenDocument',
      'formatShortcut',
      'uniqueId',
      'Popover',
      'addLinkNote',
      'pickLabels',
      'insertText',
      'symbolPanel',
      'openSymbolDialog',
      'provideServices',
      'setAltTextSuggester',
      'findMentionUsers',
      'htmlSerializer',
      'parseContent',
      'SET_CONTENT_META',
      'COMMENT_ID_RE',
      'COMMENT_MAX_LENGTH',
      'COMMENT_NAME_MAX_LENGTH',
      'newCommentId',
    ])
      expect(kit, name).toHaveProperty(name);
  });

  it('the example from the guide: a translatable note that Escape closes', () => {
    const LABELS = { en: { hint: 'Press Escape to close this note' } };
    const hint = definePlugin({
      name: 'hint',
      setup(editor) {
        const labels = kit.pickLabels(editor, 'hint', LABELS);
        const note = kit.h('div', { className: 'my-hint', role: 'note' }, labels.hint);
        editor.root.append(note);
        const stop = kit.listenDocument(editor.root, 'keydown', (event) => {
          if (event.key === 'Escape') note.remove();
        });
        return () => {
          stop();
          note.remove();
        };
      },
    });
    const element = document.createElement('div');
    document.body.append(element);
    const editor = createEditor({ element, plugins: [hint] });
    expect(editor.root.querySelector('.my-hint')?.textContent).toBe(
      'Press Escape to close this note',
    );
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(editor.root.querySelector('.my-hint')).toBeNull();
    editor.destroy();
  });
});
