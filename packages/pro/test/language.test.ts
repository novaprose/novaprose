import '../src/register';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, type Editor, type EditorOptions } from '@novaprose/core';
import { exportDocx } from '../src/docx';
import { unzip } from '../src/docx/zip';

/** Passages in another language (WCAG 3.1.2): <span lang>, the button, paste and Word. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
});

function make(content = '', options: Partial<EditorOptions> = {}): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createEditor({ element, content, ...options });
  editors.push(editor);
  return editor;
}

describe('Word export', () => {
  it('a passage is a run in its language', async () => {
    const editor = make('<p>Hi <span lang="fr">bonjour</span></p>');
    const files = await unzip(await exportDocx(editor));
    const document = new TextDecoder().decode(files.get('word/document.xml'));
    expect(document).toContain(
      '<w:rPr><w:lang w:val="fr"/></w:rPr><w:t xml:space="preserve">bonjour</w:t>',
    );
  });
});
