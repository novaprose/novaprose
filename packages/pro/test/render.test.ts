import { afterEach, describe, expect, it } from 'vitest';
import {
  createEditor,
  createRenderer,
  renderHTML,
  type DocumentOptions,
  type Editor,
  type EditorOptions,
} from '@novaprose/core';
import '../src/register';
import { toMarkdown } from '../../core/src/markdown';

/**
 * NovaProse Pro nodes outside the editor: the server renders merge tags, comments and suggestions
 * as getHTML() does, with the same settings, and Markdown writes a merge tag as {{key}}.
 */

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = '';
});

async function mount(content: string, options: Partial<EditorOptions> = {}): Promise<Editor> {
  const element = document.createElement('div');
  document.body.append(element);
  editor = createEditor({ element, content, ...options });
  await editor.ready;
  return editor;
}

describe('Pro nodes and marks without an editor', () => {
  it('merge tags with their settings, comments and suggestions: the same HTML as getHTML()', async () => {
    const options: DocumentOptions = {
      plugins: ['mergetags', 'comments', 'suggestions', 'mentions'],
      pluginOptions: { mergetags: { attribute: 'data-var' } },
    };
    const e = await mount(
      '<p>Ask <span data-mention="u1">@Anna</span> about <span data-var="client" contenteditable="false">Client</span>.</p>',
      options,
    );
    const json = e.getJSON();
    expect(createRenderer(options).html(json)).toBe(e.getHTML());
    expect(renderHTML(json, options)).toBe(e.getHTML());
    expect(e.getHTML()).toContain('<span data-var="client" contenteditable="false">');
  });

  it('on the server, without an editor: a merge tag by name', () => {
    const renderer = createRenderer({ plugins: ['mergetags'] });
    const html = renderer.html({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Dear ' },
            { type: 'mergetag', attrs: { key: 'client', label: 'Client' } },
          ],
        },
      ],
    });
    expect(html).toContain('data-mergetag="client"');
  });

  it('Markdown: a merge tag becomes {{key}}, a mention @Name', async () => {
    const e = await mount(
      '<p>Hi <span data-mergetag="client" contenteditable="false">Client</span> and <span data-mention="u1">@Anna</span></p>',
      { plugins: ['mergetags', 'mentions'] },
    );
    expect(toMarkdown(e)).toBe('Hi {{client}} and @Anna');
  });
});
