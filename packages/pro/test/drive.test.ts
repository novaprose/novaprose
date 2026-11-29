import '../src/register';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor, type EditorOptions } from '@novaprose/core';
import { cleanItem, driveHttp, type DriveAdapter, type DriveItem } from '../src/plugins/drive';
import { filePickerOf, uploadImageOf } from '../../core/src/services';

/**
 * The drive plugin: the files window (folders, keys, search, a new folder, rename, delete,
 * uploads), inserting into the text, Browse over the image dialog, and the protocol over HTTP.
 */

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BASE = 'https://files.example.com/files/team';

/** An in-memory drive: '/Reports' is a folder, the rest are files with their types. */
function memoryDrive(paths: Record<string, string | null>) {
  const entries = new Map(Object.entries(paths));
  const item = (path: string): DriveItem => {
    const type = entries.get(path);
    const name = path.split('/').pop()!;
    return type === null
      ? { name, path, kind: 'folder', modified: '2026-11-28T10:00:00.000Z' }
      : {
          name,
          path,
          kind: 'file',
          type: type!,
          size: 2048,
          modified: '2026-11-28T10:00:00.000Z',
          url: `${BASE}${path}`,
        };
  };
  const parent = (path: string) => path.replace(/\/[^/]+$/, '') || '/';
  const adapter: DriveAdapter = {
    list: vi.fn(async (path: string, query?: string) => {
      const found = [...entries.keys()].filter((p) =>
        query
          ? p.startsWith(path === '/' ? '/' : `${path}/`) &&
            p.split('/').pop()!.toLowerCase().includes(query.toLowerCase())
          : parent(p) === path,
      );
      const items = found
        .map(item)
        .sort(
          (a, b) =>
            Number(a.kind === 'file') - Number(b.kind === 'file') || a.name.localeCompare(b.name),
        );
      return { items, usage: { used: 3 * 1024 * 1024, limit: 1024 * 1024 * 1024 } };
    }),
    upload: vi.fn(async (folder: string, file: File, progress: (percent: number) => void) => {
      progress(50);
      const path = `${folder === '/' ? '' : folder}/${file.name}`;
      entries.set(path, file.type || 'application/octet-stream');
      return item(path);
    }),
    createFolder: vi.fn(async (path: string) => {
      entries.set(path, null);
      return item(path);
    }),
    move: vi.fn(async (from: string, to: string) => {
      entries.set(to, entries.get(from)!);
      entries.delete(from);
      return item(to);
    }),
    remove: vi.fn(async (paths: string[]) => {
      for (const path of paths) entries.delete(path);
    }),
  };
  return adapter;
}

const FILES = {
  '/Reports': null,
  '/Reports/q4.png': 'image/png',
  '/chart.png': 'image/png',
  '/notes.pdf': 'application/pdf',
  '/clip.mp4': 'video/mp4',
};

async function mount(
  adapter: DriveAdapter | null,
  options: Partial<EditorOptions> = {},
  content = '<p>Text</p>',
) {
  const element = document.createElement('div');
  document.body.append(element);
  editor = createEditor({
    element,
    content,
    plugins: ['drive'],
    pluginOptions: { drive: adapter ? { adapter } : {} },
    ...options,
  });
  await editor.ready;
  return editor;
}

const flush = async (times = 4) => {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const drive = () => document.querySelector<HTMLElement>('.nova-drive')!;
const list = () => drive().querySelector<HTMLElement>('[role="listbox"]')!;
const names = () =>
  [...list().querySelectorAll('[role="option"]')].map(
    (o) => o.querySelector('.nova-drive-name')!.textContent,
  );
const activeName = () =>
  list().querySelector('[aria-selected="true"] .nova-drive-name')?.textContent ?? null;
const key = (target: HTMLElement, name: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
  );
const crumbs = () => drive().querySelector('.nova-drive-crumbs')!.textContent;
const openFiles = async (e: Editor) => {
  (e.ui.registry.get('drive') as unknown as { onAction(e: Editor): void }).onAction(e);
  await flush();
};
const button = (text: string) =>
  [...drive().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;

describe('the files window', () => {
  it('folders first; arrows move, Enter opens a folder, Backspace goes back', async () => {
    const e = await mount(memoryDrive(FILES));
    await openFiles(e);
    expect(names()).toEqual(['Reports', 'chart.png', 'clip.mp4', 'notes.pdf']);
    expect(list().getAttribute('aria-label')).toBe('Files in All files');
    expect(activeName()).toBe('Reports');
    expect(drive().querySelector('.nova-drive-usage')!.textContent).toBe('3 MB of 1 GB used');
    key(list(), 'ArrowDown');
    expect(activeName()).toBe('chart.png');
    expect(list().getAttribute('aria-activedescendant')).toBe(
      list().querySelector('[aria-selected="true"]')!.id,
    );
    key(list(), 'Home');
    key(list(), 'Enter');
    await flush();
    expect(names()).toEqual(['q4.png']);
    expect(crumbs()).toBe('All files/Reports');
    expect(list().getAttribute('aria-label')).toBe('Files in Reports');
    key(list(), 'Backspace');
    await flush();
    expect(names()).toContain('notes.pdf');
    // A breadcrumb goes back too.
    key(list(), 'Home');
    key(list(), 'Enter');
    await flush();
    [...drive().querySelectorAll<HTMLButtonElement>('button.nova-drive-crumb')][0]!.click();
    await flush();
    expect(crumbs()).toBe('All files');
  });

  it('an image goes in as an image, any other file as a link with its name', async () => {
    const e = await mount(memoryDrive(FILES));
    await openFiles(e);
    key(list(), 'ArrowDown');
    key(list(), 'Enter');
    await flush();
    expect(document.querySelector('.nova-drive')).toBeNull();
    expect(e.getHTML()).toContain(`<img src="${BASE}/chart.png"`);

    await openFiles(e);
    key(list(), 'End');
    key(list(), 'Enter');
    await flush();
    expect(e.getHTML()).toContain(`<a href="${BASE}/notes.pdf">notes.pdf</a>`);
  });

  it('search: files from under the folder, with where they are', async () => {
    const e = await mount(memoryDrive(FILES));
    await openFiles(e);
    // Fake timers only now: the editor's own start needs real ones.
    vi.useFakeTimers();
    try {
      const search = drive().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.value = 'Q4';
      search.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(300);
      expect(names()).toEqual(['q4.png']);
      expect(list().querySelector('.nova-drive-meta')!.textContent).toMatch(/^\/Reports · 2 kB/);
      expect(list().getAttribute('aria-label')).toBe('Files found for “Q4”');
      search.value = 'nothing';
      key(search, 'Enter');
      await vi.advanceTimersByTimeAsync(10);
      expect(names()).toEqual([]);
      expect(drive().querySelector<HTMLElement>('.nova-drive-note')!.hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new folder, a rename, a delete after asking', async () => {
    const adapter = memoryDrive(FILES);
    const e = await mount(adapter);
    await openFiles(e);
    button('New folder').click();
    const folderName = drive().querySelector<HTMLInputElement>('.nova-drive-actions input')!;
    folderName.value = 'Photos';
    key(folderName, 'Enter');
    await flush();
    expect(adapter.createFolder).toHaveBeenCalledWith('/Photos');
    expect(activeName()).toBe('Photos');

    // F2 renames the active item.
    key(list(), 'End');
    key(list(), 'F2');
    const newName = drive().querySelector<HTMLInputElement>('.nova-drive-actions input')!;
    expect(newName.value).toBe('notes.pdf');
    newName.value = 'minutes.pdf';
    key(newName, 'Enter');
    await flush();
    expect(adapter.move).toHaveBeenCalledWith('/notes.pdf', '/minutes.pdf');
    expect(activeName()).toBe('minutes.pdf');

    // Delete asks first; Escape in a field leaves the window open.
    key(list(), 'Delete');
    expect(drive().querySelector('.nova-drive-question')!.textContent).toBe(
      'Delete “minutes.pdf”?',
    );
    button('Delete').click();
    await flush();
    expect(adapter.remove).toHaveBeenCalledWith(['/minutes.pdf']);
    expect(names()).not.toContain('minutes.pdf');
    expect(drive().querySelector('[role="status"]')!.textContent).toBe('Deleted minutes.pdf');
    key(list(), 'F2');
    const input = drive().querySelector<HTMLInputElement>('.nova-drive-actions input')!;
    expect(key(input, 'Escape')).toBe(false);
    expect(document.querySelector('.nova-drive')).not.toBeNull();
  });

  it('uploads: into the folder that is open, with progress, the new file active', async () => {
    const adapter = memoryDrive(FILES);
    const e = await mount(adapter);
    await openFiles(e);
    const input = drive().querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await flush();
    expect(adapter.upload).toHaveBeenCalledWith('/', file, expect.any(Function));
    expect(activeName()).toBe('photo.png');
    expect(drive().querySelector('[role="status"]')!.textContent).toBe('Uploaded photo.png');

    e.destroy();
    editor = null;

    // Into an empty folder: reloading the list keeps what the upload said.
    const empty = await mount(memoryDrive({}));
    await openFiles(empty);
    const into = drive().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(into, 'files', { value: [file], configurable: true });
    into.dispatchEvent(new Event('change'));
    await flush();
    expect(names()).toEqual(['photo.png']);
    expect(drive().querySelector('[role="status"]')!.textContent).toBe('Uploaded photo.png');
  });

  it('an error from the server shows, and the window stays usable', async () => {
    const adapter = memoryDrive(FILES);
    vi.mocked(adapter.list).mockRejectedValueOnce(new Error('offline'));
    const e = await mount(adapter);
    await openFiles(e);
    expect(document.querySelector('.nova-dialog-error')!.textContent).toBe(
      'The files could not be loaded: offline',
    );
    expect(names()).toEqual([]);
  });
});

describe('the drive in the rest of the editor', () => {
  it('Browse in the image dialog opens the files over it: images only, the choice fills the field', async () => {
    const e = await mount(memoryDrive(FILES));
    e.root.querySelector<HTMLButtonElement>('[data-control="image"]')!.click();
    const imageDialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    imageDialog.querySelector<HTMLButtonElement>('.nova-input-action')!.click();
    await flush();
    // Both are open: the files window over the image dialog.
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2);
    expect(names()).toEqual(['Reports', 'chart.png']);
    key(list(), 'End');
    key(list(), 'Enter');
    await flush();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(imageDialog.querySelector<HTMLInputElement>('input.nova-input')!.value).toBe(
      `${BASE}/chart.png`,
    );
  });

  it('images pasted into the text go to /Uploads; the options come first', async () => {
    const adapter = memoryDrive(FILES);
    const e = await mount(adapter);
    const upload = uploadImageOf(e)!;
    const file = new File(['x'], 'pasted.png', { type: 'image/png' });
    await expect(upload(file, () => {})).resolves.toBe(`${BASE}/Uploads/pasted.png`);
    expect(adapter.upload).toHaveBeenCalledWith('/Uploads', file, expect.any(Function));
    e.destroy();
    editor = null;

    const own = vi.fn(async () => 'https://own.example.com/a.png');
    const picker = vi.fn(() => null);
    const e2 = await mount(memoryDrive(FILES), { uploadImage: own, filePicker: picker });
    expect(uploadImageOf(e2)).toBe(own);
    expect(filePickerOf(e2)).toBe(picker);
  });

  it('uploadFolder: false leaves pasted images alone; without a server the button says so', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    editor = createEditor({
      element,
      plugins: ['drive'],
      pluginOptions: { drive: { adapter: memoryDrive(FILES), uploadFolder: false } },
    });
    await editor.ready;
    expect(uploadImageOf(editor)).toBeUndefined();
    expect(filePickerOf(editor)).toBeDefined();
    editor.destroy();
    editor = null;

    const e = await mount(null);
    expect(filePickerOf(e)).toBeUndefined();
    await openFiles(e);
    expect(document.querySelector('.nova-drive')).toBeNull();
    expect(document.body.textContent).toContain('Files are not set up');
  });

  it('what a server sends is checked: broken items dropped, unsafe addresses never used', async () => {
    expect(cleanItem(null)).toBeNull();
    expect(cleanItem({ name: 'a', path: 'no-slash', kind: 'file' })).toBeNull();
    expect(cleanItem({ name: '', path: '/a', kind: 'file' })).toBeNull();
    expect(cleanItem({ name: 'a', path: '/a', kind: 'disk' })).toBeNull();
    expect(cleanItem({ name: 'a', path: '/a', kind: 'file', size: -1, url: 5 })).toEqual({
      name: 'a',
      path: '/a',
      kind: 'file',
    });
    const adapter = memoryDrive({});
    vi.mocked(adapter.list).mockResolvedValue({
      items: [
        {
          name: 'evil.png',
          path: '/evil.png',
          kind: 'file',
          type: 'image/png',
          url: 'javascript:alert(1)',
        },
      ],
    });
    const e = await mount(adapter);
    await openFiles(e);
    expect(list().querySelector('img')).toBeNull();
    key(list(), 'Enter');
    await flush();
    expect(e.getHTML()).toBe('<p>Text</p>');
    expect(document.querySelector('.nova-drive')).not.toBeNull();
  });
});

describe('driveHttp: the protocol over HTTP', () => {
  it('list, folder, move and delete over fetch, with the token; an error says why', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/api/delete'))
        return new Response(JSON.stringify({ error: 'Read only' }), { status: 403 });
      const body = url.includes('/api/list')
        ? {
            items: [{ name: 'a.png', path: '/a.png', kind: 'file' }, { junk: true }],
            usage: { used: 1, limit: 2 },
          }
        : { item: { name: 'X', path: '/X', kind: 'folder' } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const http = driveHttp('https://files.example.com/', () => 'T0KEN');
    const listing = await http.list('/Reports 2026', 'q4');
    expect(calls[0]!.url).toBe('https://files.example.com/api/list?path=%2FReports%202026&q=q4');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer T0KEN');
    expect(listing).toEqual({
      items: [{ name: 'a.png', path: '/a.png', kind: 'file' }],
      usage: { used: 1, limit: 2 },
    });
    await expect(http.createFolder('/X')).resolves.toMatchObject({ path: '/X' });
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ path: '/X' });
    await http.move('/a.png', '/b.png');
    expect(JSON.parse(calls[2]!.init.body as string)).toEqual({ from: '/a.png', to: '/b.png' });
    await expect(http.remove(['/a.png'])).rejects.toThrow('Read only');
  });

  it('upload over XMLHttpRequest: the token, the progress, the item', async () => {
    const sent: Array<{ url: string; headers: Record<string, string>; file: File }> = [];
    class FakeRequest {
      status = 0;
      responseText = '';
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private url = '';
      private headers: Record<string, string> = {};
      open(_method: string, url: string) {
        this.url = url;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      send(form: FormData) {
        sent.push({ url: this.url, headers: this.headers, file: form.get('file') as File });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 4 } as ProgressEvent);
        this.status = 201;
        this.responseText = JSON.stringify({
          item: { name: 'a.png', path: '/In/a.png', kind: 'file', url: 'https://f/a.png' },
        });
        this.onload?.();
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    const progress = vi.fn();
    const item = await driveHttp('https://files.example.com', async () => 'T').upload(
      '/In',
      new File(['x'], 'a.png', { type: 'image/png' }),
      progress,
    );
    expect(item).toMatchObject({ path: '/In/a.png', url: 'https://f/a.png' });
    expect(sent[0]!.url).toBe('https://files.example.com/api/upload?path=%2FIn');
    expect(sent[0]!.headers).toEqual({ authorization: 'Bearer T' });
    expect(sent[0]!.file.name).toBe('a.png');
    expect(progress).toHaveBeenCalledWith(75);
  });
});
