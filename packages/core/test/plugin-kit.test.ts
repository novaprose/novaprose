import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, definePlugin } from '../src';
import * as kit from '../src/plugin-kit';
import { filePickerOf, printPageOf } from '../src/services';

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
      'loadPrinting',
      'loadCss',
      'scopeSelector',
      'splitSelectors',
      'splitTopLevel',
      'languageTag',
      'servicesOf',
      'isProPlugin',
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

  it("services: plugins' offers sit side by side, and one plugin withdraws only its own", () => {
    const element = document.createElement('div');
    document.body.append(element);
    const editor = createEditor({ element });
    const picker = async () => null;
    kit.provideServices(editor, { printPage: () => '@page { size: A5; }' });
    kit.provideServices(editor, { filePicker: picker });
    expect(printPageOf(editor)).toBe('@page { size: A5; }');
    expect(filePickerOf(editor)).toBe(picker);
    kit.provideServices(editor, { filePicker: undefined });
    expect(filePickerOf(editor)).toBeUndefined();
    expect(printPageOf(editor)).toBe('@page { size: A5; }');
    // A page that fails to build leaves printing with the default page, not broken.
    kit.provideServices(editor, {
      printPage: () => {
        throw new Error('boom');
      },
    });
    const error = console.error;
    console.error = () => {};
    try {
      expect(printPageOf(editor)).toBeUndefined();
    } finally {
      console.error = error;
    }
    kit.provideServices(editor, undefined);
    expect(printPageOf(editor)).toBeUndefined();
    editor.destroy();
  });
});
