import '../src/register';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '@novaprose/core';
import { emailHTML } from '../src/email';
import { setSuggesting } from '../src/plugins/suggestions';
import type { FullPageHtmlOptions } from '../../core/src/plugins/fullpagehtml';

/** Whole HTML documents (fullpagehtml): the head, the doctype and the body's attributes are kept. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
});

async function mount(content: string, fullpagehtml: FullPageHtmlOptions = {}, extra = {}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({
    element,
    content,
    plugins: ['fullpagehtml'],
    pluginOptions: { fullpagehtml },
    ...extra,
  });
  editors.push(editor);
  await editor.ready;
  return editor;
}

const PAGE = [
  '<!DOCTYPE html>',
  '<html lang="en" dir="ltr">',
  '<head>',
  '<meta charset="utf-8">',
  '<title>Spring newsletter</title>',
  '<meta name="description" content="What is new this spring">',
  '<meta property="og:title" content="Spring">',
  '<link rel="stylesheet" href="https://example.com/site.css">',
  '<style>h1 { color: #333333; }</style>',
  '</head>',
  '<body style="background-color: #fafafa; color: #222222" class="letter">',
  '<h1>Hello</h1><p>Text</p>',
  '</body>',
  '</html>',
].join('\n');

describe('fullpagehtml with NovaProse Pro', () => {
  it('an email is built from the content, not around the page', async () => {
    const e = await mount(PAGE);
    const content = await emailHTML(e);
    expect(content).toContain('Hello');
    expect(content).not.toMatch(/<!DOCTYPE|<title>|<html/);
    const whole = await emailHTML(e, { document: true });
    expect(whole.match(/<html/g)).toHaveLength(1);
  });

  it('in suggesting mode the page can’t change (it can’t be a suggestion); nothing breaks', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const e = createEditor({ element, content: PAGE, plugins: ['fullpagehtml', 'suggestions'] });
    editors.push(e);
    await e.ready;
    setSuggesting(e, true);
    const next = { head: [{ tag: 'title', text: 'Changed' }] };
    expect(() => e.view.dispatch(e.view.state.tr.setDocAttribute('page', next))).not.toThrow();
    expect(e.getHTML()).toBe(PAGE);
    setSuggesting(e, false);
    e.view.dispatch(e.view.state.tr.setDocAttribute('page', next));
    expect(e.getHTML()).toContain('<title>Changed</title>');
    // Loading a whole page is not an edit to suggest.
    setSuggesting(e, true);
    e.setContent(PAGE);
    expect(e.getHTML()).toBe(PAGE);
  });
});
