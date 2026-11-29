import '../src/register';
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listSuggestions, resolveSuggestions } from '../src';
import {
  createEditor,
  type Editor,
  type EditorOptions,
  type PageEmbedOptions,
} from '@novaprose/core';
import { toEmailHTML } from '../src/email';

/** Embedded pages (pageembed): a web page in a sandboxed frame, at full width or a fixed size. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mount(content: string, pageembed?: PageEmbedOptions, extra: Partial<EditorOptions> = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    element,
    content,
    plugins: ['pageembed'],
    ...(pageembed ? { pluginOptions: { pageembed } } : {}),
    ...extra,
  });
  editors.push(editor);
  return editor;
}

const SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation';
const FRAME = (rest: string) =>
  `sandbox="${SANDBOX}" allow="fullscreen" allowfullscreen="" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"${rest}`;

const RESPONSIVE =
  '<div class="nova-pageembed nova-pageembed--16by9" style="position: relative; width: 100%; padding-top: 56.25%; overflow: hidden">' +
  `<iframe src="https://maps.example.com/embed?q=1" title="Office map" ${FRAME(' frameborder="0" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border: 0"')}></iframe></div>`;
describe('pageembed: suggested edits', () => {
  it('a page inserted while suggesting is a suggestion: rejected, the document is as it was', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const editor = createEditor({
      element,
      content: '<p>Before</p>',
      plugins: ['suggestions', 'pageembed'],
      pluginOptions: { suggestions: { author: { id: 'ann', name: 'Ann' }, enabled: true } },
    });
    editors.push(editor);
    await editor.ready;
    const before = editor.getHTML();
    const end = editor.view.state.doc.content.size;
    editor.view.dispatch(
      editor.view.state.tr.insert(
        end,
        editor.schema.nodes.pageembed!.create({
          src: 'https://example.com/map',
          size: 'nova-pageembed--16by9',
        }),
      ),
    );
    const [suggestion] = listSuggestions(editor.view.state.doc);
    expect(suggestion).toMatchObject({ kind: 'insert', node: 'pageembed' });
    expect(editor.getHTML()).toContain('data-change="insert"');
    // The HTML with the suggestion reads back the same.
    const html = editor.getHTML();
    editor.setContent(html);
    expect(editor.getHTML()).toBe(html);
    editor.view.dispatch(resolveSuggestions(editor.view.state, 'reject'));
    expect(editor.getHTML()).toBe(before);
  });
});

describe('pageembed in email (NovaProse Pro)', () => {
  it('email: a link to the page', () => {
    const editor = mount(RESPONSIVE);
    const email = toEmailHTML(editor.getHTML(), { baseStyles: false });
    expect(email).toContain('<a href="https://maps.example.com/embed?q=1"');
    expect(email).not.toContain('padding-top');
    expect(email).not.toContain('<iframe');
  });
});
