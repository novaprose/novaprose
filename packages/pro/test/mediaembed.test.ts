import '../src/register';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor, type MediaEmbedOptions } from '@novaprose/core';
import { exportDocx } from '../src/docx';
import { unzip } from '../src/docx/zip';

/** Link cards (mediaembed): a page's title, description, picture and site, from your service. */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function mount(
  content: string,
  mediaembed: MediaEmbedOptions = {},
  plugins = ['media', 'mediaembed'],
) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = createEditor({ element, content, plugins, pluginOptions: { mediaembed } });
  editors.push(editor);
  await editor.ready;
  return editor;
}

const CARD =
  '<a class="nova-card" href="https://example.com/post" rel="noopener noreferrer" style="display: flex; flex-wrap: wrap; gap: 12px; max-width: 650px; margin: 0.5em 0; padding: 12px; border: 1px solid rgb(127 127 127 / 0.35); border-radius: 8px; color: inherit; text-decoration: none; overflow: hidden">' +
  '<img class="nova-card-thumbnail" src="https://example.com/cover.jpg" alt="" loading="lazy" style="flex: none; width: 120px; height: 90px; object-fit: cover; border-radius: 4px">' +
  '<span style="display: block; flex: 1 1 180px; min-width: 0">' +
  '<span class="nova-card-title" style="display: block; font-weight: 600">A post</span>' +
  '<span class="nova-card-description" style="display: block; opacity: 0.75; font-size: 0.875em">What it is about</span>' +
  '<span class="nova-card-website" style="display: block; opacity: 0.75; font-size: 0.875em">Example</span>' +
  '<span class="nova-card-author" style="display: block; opacity: 0.75; font-size: 0.875em">Ann</span>' +
  '</span></a>';

describe('mediaembed with NovaProse Pro', () => {
  it('in Word: a link to the page with its title', async () => {
    const e = await mount(CARD);
    const files = await unzip(await exportDocx(e));
    const text = (name: string) => new TextDecoder().decode(files.get(name));
    expect(text('word/document.xml')).toMatch(
      /<w:hyperlink r:id="rId\d+">.*A post.*<\/w:hyperlink>/,
    );
    expect(text('word/_rels/document.xml.rels')).toContain(
      'Target="https://example.com/post" TargetMode="External"',
    );
  });
});
