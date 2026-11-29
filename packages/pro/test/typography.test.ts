import '../src/register';
import { afterEach, describe, expect, it } from 'vitest';
import { listSuggestions } from '../src';
import { createEditor, type Editor } from '@novaprose/core';

/** The typography plugin in an editor: the whole text or the selection, code left alone, one undo. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  localStorage.clear();
});

async function mount(content: string, options: Record<string, unknown> = {}, more = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    element,
    content,
    plugins: ['typography', ...((more as { plugins?: string[] }).plugins ?? [])],
    pluginOptions: { typography: { language: 'en-US', ...options }, ...more },
  });
  editors.push(editor);
  await editor.ready;
  return editor;
}

const run = (e: Editor) => e.ui.registry.getMenuItem('typography')!.onAction(e);

describe('typography with NovaProse Pro', () => {
  it('in suggesting mode the changes are suggestions', async () => {
    const e = await mount(
      '<p>"Hi"</p>',
      {},
      {
        plugins: ['suggestions'],
        suggestions: { enabled: true, author: { id: 'ann', name: 'Ann' } },
      },
    );
    run(e);
    expect(
      listSuggestions(e.view.state.doc)
        .map((s) => s.kind)
        .sort(),
    ).toEqual(['delete', 'delete', 'insert', 'insert']);
  });
});
