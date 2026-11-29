import { insertImage } from '../commands';
import type { Editor } from '../editor';
import { applyLink } from '../link';
import { definePlugin } from '../plugins';
import { provideServices } from '../services';
import type { DialogHandle } from '../ui/dialog';
import { h, icon } from '../ui/dom';
import type { FilePickResult, FilePickType } from '../ui/file-picker';
import { icons } from '../ui/icons';
import { isSafeImageUrl, isSafeLinkUrl } from '../url';
import css from './drive.css?raw';
import { pickLabels } from './shared';

/**
 * The drive plugin (Nova Drive): files and folders in the editor. People upload images and
 * documents (a button, or dropping them on the window), sort them into folders, find them by name
 * and insert them — an image as an image, anything else as a link. It is the Browse button of the
 * link, image and video dialogs, and where images pasted into the text are uploaded, unless the
 * options give their own filePicker or uploadImage.
 *
 * The files live on a server: apps/drive-server, or your own speaking the same small protocol
 * (`url` + `token`), or your functions (`adapter`).
 */

/** A file or a folder, as the server (or your adapter) describes it. */
export interface DriveItem {
  name: string;
  /** From the root: '/Reports/q4.png'. */
  path: string;
  kind: 'folder' | 'file';
  size?: number;
  /** The type: 'image/png'. */
  type?: string;
  /** When it last changed (an ISO date). */
  modified?: string;
  /** The file's address: what goes into the document. */
  url?: string;
}

export interface DriveListing {
  items: DriveItem[];
  /** Bytes used and allowed, for the line under the list. */
  usage?: { used: number; limit: number };
}

/** How the drive reaches its files: the drive server's protocol, or your own functions. */
export interface DriveAdapter {
  /** A folder's folders and files; with `query`, files and folders under it whose names contain it. */
  list(path: string, query?: string): Promise<DriveListing>;
  /** A file into a folder; a name that is taken gets a number. */
  upload(folder: string, file: File, progress: (percent: number) => void): Promise<DriveItem>;
  createFolder(path: string): Promise<DriveItem>;
  /** Rename or move. */
  move(from: string, to: string): Promise<DriveItem>;
  /** Delete; a folder goes with everything in it. */
  remove(paths: string[]): Promise<void>;
}

export interface DriveOptions {
  /** The drive server's address (apps/drive-server, or yours on the same protocol). */
  url?: string;
  /** The token for a request, signed by your backend: called before every request (cache it). */
  token?: () => string | Promise<string>;
  /** Your own functions instead of `url`. */
  adapter?: DriveAdapter;
  /** Where images pasted or dropped into the text go. '/Uploads' by default; false: not here. */
  uploadFolder?: string | false;
}

export const LABELS = {
  en: {
    files: 'Files',
    root: 'All files',
    folders: 'Folders',
    list: 'Files in {folder}',
    results: 'Files found for “{query}”',
    search: 'Search files',
    upload: 'Upload',
    newFolder: 'New folder',
    folderName: 'Folder name',
    create: 'Create',
    rename: 'Rename',
    newName: 'New name',
    save: 'Save',
    remove: 'Delete',
    confirmRemove: 'Delete “{name}”?',
    cancel: 'Cancel',
    insert: 'Insert',
    choose: 'Choose',
    folder: 'Folder',
    empty: 'This folder is empty. Drop files here or use Upload.',
    noResults: 'Nothing found.',
    loading: 'Loading…',
    failed: 'The files could not be loaded: {error}',
    uploading: 'Uploading {name}: {percent}%',
    uploaded: 'Uploaded {name}',
    removed: 'Deleted {name}',
    usage: '{used} of {limit} used',
    notConfigured: 'Files are not set up: give the drive plugin a url or an adapter.',
  },
};

type Labels = typeof LABELS.en;

/** What a server sent, made into an item, or null: external JSON can be anything. */
export function cleanItem(raw: unknown): DriveItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const name = typeof value.name === 'string' ? value.name.slice(0, 300) : '';
  const path = typeof value.path === 'string' ? value.path.slice(0, 4096) : '';
  const kind = value.kind === 'folder' || value.kind === 'file' ? value.kind : null;
  if (!name || !path.startsWith('/') || !kind) return null;
  const item: DriveItem = { name, path, kind };
  if (typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0) {
    item.size = value.size;
  }
  if (typeof value.type === 'string') item.type = value.type.slice(0, 200);
  if (typeof value.modified === 'string') item.modified = value.modified.slice(0, 40);
  if (typeof value.url === 'string') item.url = value.url.slice(0, 4096);
  return item;
}

function cleanListing(raw: unknown): DriveListing {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const items = Array.isArray(value.items)
    ? value.items.map(cleanItem).filter((item): item is DriveItem => item !== null)
    : [];
  const usage = value.usage as { used?: unknown; limit?: unknown } | undefined;
  return {
    items,
    ...(usage && typeof usage.used === 'number' && typeof usage.limit === 'number'
      ? { usage: { used: usage.used, limit: usage.limit } }
      : {}),
  };
}

/** The drive server's protocol over HTTP (see apps/drive-server). */
export function driveHttp(url: string, token?: () => string | Promise<string>): DriveAdapter {
  const base = url.replace(/\/+$/, '');
  const authorization = async (): Promise<Record<string, string>> => {
    const value = token ? await token() : '';
    return value ? { authorization: `Bearer ${value}` } : {};
  };
  const call = async (path: string, init: RequestInit = {}): Promise<Record<string, unknown>> => {
    const response = await fetch(`${base}${path}`, {
      ...init,
      headers: { ...(await authorization()), ...(init.headers as Record<string, string>) },
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${response.status}`);
    }
    return body;
  };
  const post = (path: string, body: unknown) =>
    call(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const item = (body: Record<string, unknown>) => {
    const value = cleanItem(body.item);
    if (!value) throw new Error('The server answered without the item');
    return value;
  };
  const query = (path: string) => `path=${encodeURIComponent(path)}`;
  return {
    async list(path, search) {
      const q = search ? `&q=${encodeURIComponent(search)}` : '';
      return cleanListing(await call(`/api/list?${query(path)}${q}`));
    },
    // XMLHttpRequest: fetch can't report how much of a request has gone.
    async upload(folder, file, progress) {
      const headers = await authorization();
      return new Promise<DriveItem>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${base}/api/upload?${query(folder)}`);
        for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0)
            progress((event.loaded / event.total) * 100);
        };
        xhr.onload = () => {
          let body: Record<string, unknown> = {};
          try {
            body = JSON.parse(xhr.responseText) as Record<string, unknown>;
          } catch {
            // not JSON: the status says what happened
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            reject(new Error(typeof body.error === 'string' ? body.error : `HTTP ${xhr.status}`));
            return;
          }
          try {
            resolve(item(body));
          } catch (error) {
            reject(error);
          }
        };
        xhr.onerror = () => reject(new Error('The server could not be reached'));
        const form = new FormData();
        form.append('file', file, file.name || 'file');
        xhr.send(form);
      });
    },
    async createFolder(path) {
      return item(await post('/api/folder', { path }));
    },
    async move(from, to) {
      return item(await post('/api/move', { from, to }));
    },
    async remove(paths) {
      await post('/api/delete', { paths });
    },
  };
}

/** The adapter the options describe, or null when they don't. */
export function adapterOf(editor: Editor): DriveAdapter | null {
  const options = editor.options.pluginOptions?.drive as DriveOptions | undefined;
  if (options?.adapter) return options.adapter;
  if (typeof options?.url === 'string' && options.url) return driveHttp(options.url, options.token);
  return null;
}

const parentOf = (path: string) => path.replace(/\/[^/]+$/, '') || '/';
const childOf = (folder: string, name: string) => `${folder === '/' ? '' : folder}/${name}`;
const isImage = (item: DriveItem) => item.kind === 'file' && /^image\//.test(item.type ?? '');
const isMedia = (item: DriveItem) =>
  item.kind === 'file' && /^(?:video|audio)\//.test(item.type ?? '');

/** Whether a dialog's field takes this file: images for the image field, video and sound for video. */
export function fits(item: DriveItem, type: FilePickType | null): boolean {
  if (item.kind === 'folder') return true;
  if (type === 'image') return isImage(item);
  if (type === 'media') return isMedia(item);
  return true;
}

function sizeText(bytes: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  try {
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: units[unit],
      // Bytes in words ("10 bytes"), larger units short ("2 kB", "3.4 MB").
      unitDisplay: unit === 0 ? 'long' : 'short',
      maximumFractionDigits: unit === 0 ? 0 : 1,
    }).format(value);
  } catch {
    return `${Math.round(value)} ${['B', 'KB', 'MB', 'GB'][unit]}`;
  }
}

function dateText(iso: string | undefined, locale: string): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

interface OpenOptions {
  /** pick: a dialog's Browse (the result goes back to it); insert: the Files button. */
  mode: 'pick' | 'insert';
  type?: FilePickType;
}

let uid = 0;

/** Opens the files window; resolves with the chosen file, or null. */
export function openDrive(
  editor: Editor,
  adapter: DriveAdapter,
  { mode, type }: OpenOptions,
): Promise<DriveItem | null> {
  editor.ui.addStyles('nova-drive', css);
  const labels = pickLabels(editor, 'drive', LABELS);
  const t = (key: keyof Labels, params?: Record<string, string | number>) =>
    editor.ui.t(`drive.${key}`, params);
  const locale = editor.options.language ?? 'en';
  const id = `nova-drive-${++uid}`;
  const accept = type ?? null;

  let folder = '/';
  let query = '';
  let items: DriveItem[] = [];
  let active = -1;
  let loading = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let result: DriveItem | null = null;

  const crumbs = h('nav', { className: 'nova-drive-crumbs', 'aria-label': labels.folders });
  const search = h('input', {
    type: 'search',
    className: 'nova-input nova-drive-search',
    placeholder: labels.search,
    'aria-label': labels.search,
  });
  const fileInput = h('input', {
    type: 'file',
    multiple: true,
    hidden: true,
    tabIndex: -1,
    ...(accept === 'image'
      ? { accept: 'image/*' }
      : accept === 'media'
        ? { accept: 'video/*,audio/*' }
        : {}),
  });
  const uploadButton = h(
    'button',
    { type: 'button', className: 'nova-button nova-drive-tool' },
    icon(icons.upload, editor.ui.registry),
    labels.upload,
  );
  const folderButton = h(
    'button',
    { type: 'button', className: 'nova-button nova-drive-tool' },
    icon(icons.folderPlus, editor.ui.registry),
    labels.newFolder,
  );
  const list = h('div', {
    id: `${id}-list`,
    className: 'nova-drive-list',
    role: 'listbox',
    tabIndex: 0,
  });
  const note = h('p', { className: 'nova-drive-note', hidden: true });
  const actions = h('div', { className: 'nova-drive-actions' });
  const status = h('p', { className: 'nova-drive-status', role: 'status' });
  const usageLine = h('p', { className: 'nova-drive-usage' });
  const body = h(
    'div',
    { className: 'nova-drive' },
    h('div', { className: 'nova-drive-bar' }, search, uploadButton, folderButton, fileInput),
    crumbs,
    list,
    note,
    actions,
    h('div', { className: 'nova-drive-foot' }, status, usageLine),
  );

  const visible = () => items.filter((item) => fits(item, accept));

  /** The chosen file goes back: to the dialog that asked, or into the text. */
  function choose(item: DriveItem): boolean {
    if (item.kind !== 'file' || !item.url || !fits(item, accept)) return false;
    if (mode === 'insert') {
      const done =
        isImage(item) && isSafeImageUrl(item.url)
          ? editor.exec(insertImage(item.url))
          : isSafeLinkUrl(item.url) && editor.exec(applyLink({ href: item.url, text: item.name }));
      if (!done) return false;
    }
    result = item;
    return true;
  }

  const dialog: DialogHandle = editor.ui.openDialog({
    title: labels.files,
    body,
    size: 'large',
    submitLabel: mode === 'pick' ? labels.choose : labels.insert,
    initialFocus: list,
    stack: mode === 'pick',
    onSubmit: () => {
      const item = visible()[active];
      if (!item) return false;
      if (item.kind === 'folder') {
        void openFolder(item.path);
        return false;
      }
      return choose(item);
    },
    onClose: () => {
      clearTimeout(searchTimer);
      finish(result);
    },
  });

  let finish: (value: DriveItem | null) => void = () => {};
  const done = new Promise<DriveItem | null>((resolve) => (finish = resolve));

  function say(text: string) {
    status.textContent = text;
  }

  function renderCrumbs() {
    const parts = folder.split('/').filter(Boolean);
    const trail = [{ name: labels.root, path: '/' }];
    parts.forEach((name, i) => trail.push({ name, path: `/${parts.slice(0, i + 1).join('/')}` }));
    crumbs.replaceChildren(
      ...trail.flatMap((step, i) => {
        const last = i === trail.length - 1 && !query;
        const link = last
          ? h('span', { className: 'nova-drive-crumb', 'aria-current': 'location' }, step.name)
          : h(
              'button',
              {
                type: 'button',
                className: 'nova-drive-crumb',
                onClick: () => {
                  search.value = '';
                  void openFolder(step.path);
                },
              },
              step.name,
            );
        return i
          ? [h('span', { className: 'nova-drive-sep', 'aria-hidden': 'true' }, '/'), link]
          : [link];
      }),
    );
  }

  function optionId(index: number) {
    return `${id}-option-${index}`;
  }

  function setActive(index: number) {
    const shown = visible();
    active = shown.length ? Math.max(0, Math.min(index, shown.length - 1)) : -1;
    for (const [i, option] of [...list.children].entries()) {
      option.setAttribute('aria-selected', String(i === active));
    }
    if (active >= 0) {
      list.setAttribute('aria-activedescendant', optionId(active));
      list.children[active]?.scrollIntoView?.({ block: 'nearest' });
    } else list.removeAttribute('aria-activedescendant');
    renderActions();
  }

  function renderList() {
    const shown = visible();
    list.setAttribute(
      'aria-label',
      query
        ? t('results', { query })
        : t('list', { folder: folder === '/' ? labels.root : folder.split('/').pop()! }),
    );
    list.replaceChildren(
      ...shown.map((item, index) => {
        const thumb =
          isImage(item) && item.url && isSafeImageUrl(item.url)
            ? h('img', { src: item.url, alt: '', loading: 'lazy', decoding: 'async' })
            : icon(item.kind === 'folder' ? icons.folder : icons.file, editor.ui.registry);
        const meta =
          item.kind === 'folder'
            ? labels.folder
            : [
                query ? parentOf(item.path) : '',
                item.size !== undefined ? sizeText(item.size, locale) : '',
                dateText(item.modified, locale),
              ]
                .filter(Boolean)
                .join(' · ');
        const option = h(
          'div',
          {
            id: optionId(index),
            className: `nova-drive-item nova-drive-${item.kind}`,
            role: 'option',
            'aria-selected': 'false',
            onClick: () => {
              setActive(index);
              // A folder opens with one click (one tap on a phone); a file is chosen with two.
              if (item.kind === 'folder') void openFolder(item.path);
            },
            onDblclick: () => {
              if (item.kind === 'file' && choose(item)) dialog.close();
            },
          },
          h('span', { className: 'nova-drive-thumb', 'aria-hidden': 'true' }, thumb),
          h('span', { className: 'nova-drive-name' }, item.name),
          h('span', { className: 'nova-drive-meta' }, meta),
        );
        return option;
      }),
    );
    note.hidden = shown.length > 0 || loading > 0;
    note.textContent = query ? labels.noResults : labels.empty;
    setActive(active < 0 && shown.length ? 0 : active);
  }

  function renderActions(step?: 'rename' | 'folder' | 'confirm') {
    const item = visible()[active];
    const field = (value: string, label: string) =>
      h('input', { className: 'nova-input', value, 'aria-label': label });
    const row = (...children: HTMLElement[]) => actions.replaceChildren(...children);
    const button = (text: string, onClick: () => void, className = 'nova-button') =>
      h('button', { type: 'button', className, onClick }, text);
    // Enter and Escape in these fields belong to them, not to the dialog.
    const keys = (input: HTMLInputElement, commit: () => void) =>
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          renderActions();
          list.focus();
        }
      });

    if (step === 'folder') {
      const input = field('', labels.folderName);
      const create = async () => {
        const name = input.value.trim();
        if (!name) return input.focus();
        await run(async () => {
          const made = await adapter.createFolder(childOf(folder, name));
          await load(folder, made.path);
        });
      };
      keys(input, () => void create());
      row(
        input,
        button(labels.create, () => void create(), 'nova-button nova-button-primary'),
        button(labels.cancel, () => renderActions()),
      );
      input.focus();
      return;
    }
    if (!item) return row();
    if (step === 'rename') {
      const input = field(item.name, labels.newName);
      const rename = async () => {
        const name = input.value.trim();
        if (!name || name === item.name) return renderActions();
        await run(async () => {
          const moved = await adapter.move(item.path, childOf(parentOf(item.path), name));
          await load(folder, moved.path);
        });
        list.focus();
      };
      keys(input, () => void rename());
      row(
        input,
        button(labels.save, () => void rename(), 'nova-button nova-button-primary'),
        button(labels.cancel, () => renderActions()),
      );
      input.focus();
      input.select();
      return;
    }
    if (step === 'confirm') {
      const remove = async () => {
        await run(async () => {
          await adapter.remove([item.path]);
          say(t('removed', { name: item.name }));
          await load(folder);
        });
        list.focus();
      };
      const yes = button(labels.remove, () => void remove(), 'nova-button nova-drive-danger');
      row(
        h('span', { className: 'nova-drive-question' }, t('confirmRemove', { name: item.name })),
        yes,
        button(labels.cancel, () => {
          renderActions();
          list.focus();
        }),
      );
      yes.focus();
      return;
    }
    row(
      button(labels.rename, () => renderActions('rename')),
      button(labels.remove, () => renderActions('confirm')),
    );
  }

  /** Runs a change, showing what went wrong; the window stays usable either way. */
  async function run(change: () => Promise<void>) {
    dialog.setError(null);
    try {
      await change();
    } catch (error) {
      dialog.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** Shows a folder (or the search results under it), keeping an item active when given. */
  async function load(path: string, select?: string) {
    const ticket = ++loading;
    list.setAttribute('aria-busy', 'true');
    // The first load says so; a reload after a change keeps what the change said ("Uploaded …").
    if (!items.length && !status.textContent) say(labels.loading);
    try {
      const listing = await adapter.list(path, query || undefined);
      if (ticket !== loading) return;
      folder = path;
      items = listing.items;
      const index = select ? visible().findIndex((item) => item.path === select) : 0;
      active = index;
      usageLine.textContent = listing.usage
        ? t('usage', {
            used: sizeText(listing.usage.used, locale),
            limit: sizeText(listing.usage.limit, locale),
          })
        : '';
      if (status.textContent === labels.loading) say('');
      dialog.setError(null);
    } catch (error) {
      if (ticket !== loading) return;
      items = [];
      dialog.setError(
        t('failed', { error: error instanceof Error ? error.message : String(error) }),
      );
      say('');
    } finally {
      if (ticket === loading) {
        loading = 0;
        list.removeAttribute('aria-busy');
        renderCrumbs();
        renderList();
      }
    }
  }

  function openFolder(path: string) {
    query = '';
    search.value = '';
    say('');
    return load(path);
  }

  async function uploadAll(files: File[]) {
    let last: DriveItem | null = null;
    for (const file of files) {
      await run(async () => {
        say(t('uploading', { name: file.name, percent: 0 }));
        last = await adapter.upload(folder, file, (percent) =>
          say(t('uploading', { name: file.name, percent: Math.round(percent) })),
        );
        say(t('uploaded', { name: file.name }));
      });
    }
    query = '';
    search.value = '';
    await load(folder, (last as DriveItem | null)?.path);
    list.focus();
  }

  list.addEventListener('keydown', (event) => {
    const shown = visible();
    const item = shown[active];
    if (event.key === 'ArrowDown') setActive(active + 1);
    else if (event.key === 'ArrowUp') setActive(active - 1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(shown.length - 1);
    else if (event.key === 'Enter') {
      if (!item) return;
      if (item.kind === 'folder') void openFolder(item.path);
      else if (choose(item)) dialog.close();
    } else if ((event.key === 'Backspace' || (event.key === 'ArrowUp' && event.altKey)) && !query) {
      if (folder !== '/') void openFolder(parentOf(folder));
    } else if (event.key === 'Delete' && item) renderActions('confirm');
    else if (event.key === 'F2' && item) renderActions('rename');
    else return;
    event.preventDefault();
  });

  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = search.value.trim();
      void load(folder);
    }, 250);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      // Enter searches at once instead of choosing.
      event.preventDefault();
      clearTimeout(searchTimer);
      query = search.value.trim();
      void load(folder);
    }
  });
  uploadButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) void uploadAll(files);
  });
  folderButton.addEventListener('click', () => renderActions('folder'));
  body.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    body.classList.add('is-dragover');
  });
  body.addEventListener('dragleave', (event) => {
    if (!body.contains(event.relatedTarget as Node | null)) body.classList.remove('is-dragover');
  });
  body.addEventListener('drop', (event) => {
    body.classList.remove('is-dragover');
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    void uploadAll(files);
  });

  renderCrumbs();
  renderList();
  void load('/');
  return done;
}

function notConfigured(editor: Editor) {
  editor.ui.notify({ text: editor.ui.t('drive.notConfigured'), type: 'error' });
}

export default definePlugin({
  name: 'drive',
  toolbar: 'drive',
  setup(editor) {
    const labels = pickLabels(editor, 'drive', LABELS) as Labels;
    const options = (editor.options.pluginOptions?.drive ?? {}) as DriveOptions;
    const adapter = adapterOf(editor);
    const open = () => {
      if (!adapter) return notConfigured(editor);
      void openDrive(editor, adapter, { mode: 'insert' });
    };
    editor.ui.registry.addButton('drive', {
      icon: icons.browse,
      tooltip: labels.files,
      isEnabled: (e) => e.isEditable(),
      onAction: open,
    });
    editor.ui.registry.addMenuItem('drive', {
      text: labels.files,
      icon: icons.browse,
      onAction: open,
    });
    if (!adapter) return;
    const uploadFolder = options.uploadFolder === undefined ? '/Uploads' : options.uploadFolder;
    provideServices(editor, {
      // The Browse button of the link, image and video dialogs.
      filePicker: async ({ type }): Promise<FilePickResult | null> => {
        const item = await openDrive(editor, adapter, { mode: 'pick', type });
        return item?.url ? { url: item.url, text: item.name, title: item.name } : null;
      },
      // Images pasted, dropped or picked into the text go to a folder of the drive.
      ...(uploadFolder
        ? {
            uploadImage: async (file: File, progress: (percent: number) => void) => {
              const item = await adapter.upload(uploadFolder, file, progress);
              if (!item.url) throw new Error('The drive gave no address for the file');
              return item.url;
            },
          }
        : {}),
    });
    // Only its own offers: another plugin's (pagelayout's page for printing) stay.
    return () => provideServices(editor, { filePicker: undefined, uploadImage: undefined });
  },
});
