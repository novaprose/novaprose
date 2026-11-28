import { NodeSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor } from '../src';
import {
  getSelectedImage,
  openImageAltDialog,
  setImageAttrs,
  uploadEmbeddedImages,
} from '../src/image';

let editor: Editor | null = null;

function mount(content: string) {
  const element = document.createElement('div');
  document.body.append(element);
  editor = createEditor({ element, content });
  return editor;
}

/** Selects the first image as a node. */
function selectImage(e: Editor) {
  let pos = -1;
  e.view.state.doc.descendants((node, p) => {
    if (pos < 0 && node.type.name === 'image') pos = p;
  });
  e.view.dispatch(e.view.state.tr.setSelection(NodeSelection.create(e.view.state.doc, pos)));
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('images: size and alignment', () => {
  it.each([
    '<p><img src="https://a.io/x.png" width="320" height="200"></p>',
    '<p><img src="https://a.io/x.png" style="float: left; margin: 0 1em 1em 0;"></p>',
    '<p><img src="https://a.io/x.png" style="float: right; margin: 0 0 1em 1em;"></p>',
    '<p><img src="https://a.io/x.png" style="display: block; margin-left: auto; margin-right: auto;"></p>',
  ])('keeps %s', (html) => {
    expect(mount(html).getHTML()).toBe(html);
  });

  it('reads the size from style and the align attribute (old HTML)', () => {
    expect(
      mount(
        '<p><img src="https://a.io/x.png" style="width: 100px; height: 50px" align="right"></p>',
      ).getHTML(),
    ).toBe(
      '<p><img src="https://a.io/x.png" width="100" height="50" style="float: right; margin: 0 0 1em 1em;"></p>',
    );
  });

  it('drops invalid sizes', () => {
    expect(mount('<p><img src="https://a.io/x.png" width="100%" height="-5"></p>').getHTML()).toBe(
      '<p><img src="https://a.io/x.png"></p>',
    );
  });

  it('renders the NodeView with resize handles', () => {
    const e = mount('<p><img src="https://a.io/x.png" width="320" height="200"></p>');
    const wrapper = e.view.dom.querySelector('.nova-image')!;
    expect(wrapper.querySelectorAll('.nova-image-handle')).toHaveLength(4);
    expect(wrapper.querySelector('img')!.style.width).toBe('320px');
    selectImage(e);
    expect(wrapper.classList.contains('is-selected')).toBe(true);
  });

  it('setImageAttrs changes the alignment and keeps the image selected', () => {
    const e = mount('<p>a<img src="https://a.io/x.png">b</p>');
    selectImage(e);
    e.exec(setImageAttrs({ align: 'center' }));
    expect(e.getHTML()).toContain('style="display: block; margin-left: auto; margin-right: auto;"');
    expect(getSelectedImage(e.view.state)).not.toBeNull();
    expect(e.view.dom.querySelector<HTMLElement>('.nova-image')!.dataset.align).toBe('center');
  });

  it('setImageAttrs without a selected image gives false', () => {
    const e = mount('<p>a</p>');
    expect(e.exec(setImageAttrs({ align: 'left' }))).toBe(false);
  });

  it('the alt text dialog saves alt and title', async () => {
    const e = mount('<p><img src="https://a.io/x.png"></p>');
    selectImage(e);
    openImageAltDialog(e);
    const dialog = e.root.querySelector<HTMLFormElement>('.nova-dialog')!;
    const [alt, title] = dialog.querySelectorAll<HTMLInputElement>('input');
    alt!.value = 'A cat on the window sill';
    title!.value = 'Tom';
    dialog.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    expect(e.getHTML()).toBe(
      '<p><img src="https://a.io/x.png" alt="A cat on the window sill" title="Tom"></p>',
    );
  });

  it('the image context toolbar is registered', () => {
    const e = mount('<p>a</p>');
    const names = e.ui.registry.getContextToolbars().map(([name]) => name);
    expect(names).toContain('image');
  });
});

describe('images: uploading the embedded ones later', () => {
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

  it('each data: image goes through the upload and its address takes the place; a failure stays', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const element = document.createElement('div');
    document.body.append(element);
    editor = createEditor({
      element,
      content: `<p><img src="${PNG}" alt="a"><img src="${GIF}" alt="b"><img src="https://x.test/c.png" alt="c"></p>`,
      imageOptimize: false,
    });
    const types: string[] = [];
    const results = await uploadEmbeddedImages(editor, async (file) => {
      types.push(file.type);
      if (file.type === 'image/gif') throw new Error('offline');
      return 'https://cdn.example.com/a.png';
    });
    expect(types.sort()).toEqual(['image/gif', 'image/png']);
    expect(results).toEqual([
      { src: PNG, url: 'https://cdn.example.com/a.png' },
      { src: GIF, url: null },
    ]);
    const html = editor.getHTML();
    expect(html).toContain('src="https://cdn.example.com/a.png"');
    expect(html).toContain(`src="${GIF}"`);
    expect(html).toContain('src="https://x.test/c.png"');
    // No undo step: undo doesn't bring the data: URL back.
    expect(editor.can('undo')).toBe(false);
    // An unsafe address is refused; without an upload function there is nothing to do.
    expect(await uploadEmbeddedImages(editor, async () => 'javascript:alert(1)')).toEqual([
      { src: GIF, url: null },
    ]);
    expect(await uploadEmbeddedImages(editor)).toEqual([]);
  });
});
