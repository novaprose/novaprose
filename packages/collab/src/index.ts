import { HocuspocusProvider } from '@hocuspocus/provider';
import {
  definePlugin,
  REMOTE_CHANGE_META,
  type CommentStore,
  type Editor,
  type NovaPlugin,
} from '@novaprose/core';
import {
  redoCommand,
  undoCommand,
  yCursorPlugin,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
} from 'y-prosemirror';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { yCommentStore } from './comments';
import {
  serverVersions,
  type ServerRequest,
  type VersionInfo,
  type VersionSource,
} from './versions';

/**
 * Real-time collaborative editing for NovaProse (Yjs, CRDT):
 * - the document syncs through a server (Hocuspocus-compatible, see apps/sync-server);
 * - other people's cursors and selections, with names;
 * - undo undoes only your own changes (Ctrl+Z never rolls back someone else's).
 *
 * ```ts
 * createEditor({
 *   element,
 *   plugins: [collab({ url: 'wss://sync.example.com', document: 'post-42', token, user: { name: 'Anna' } })],
 * });
 * ```
 */

export type CollabStatus = 'connecting' | 'connected' | 'disconnected';

export interface CollabUser {
  name: string;
  /** Cursor color (any CSS color). By default one from the palette, picked by name. */
  color?: string;
}

/** A participant of the document (from presence, "awareness"). */
export interface CollabParticipant {
  /** The Yjs client ID: one person in two tabs is two participants. */
  clientId: number;
  name: string;
  color: string;
  /** This is the current editor. */
  self: boolean;
}

/** What the plugin knows about the connection and the people in the document, for your own UI. */
export interface CollabState {
  /**
   * The connection to the sync server. With your own `ydoc` the plugin can't see your transport:
   * it says 'connected' while the editor exists.
   */
  status: CollabStatus;
  /** The document is in sync with the server since the last (re)connection. */
  synced: boolean;
  /** Local changes the server hasn't confirmed yet: 0 means everything is saved. */
  unsyncedChanges: number;
  /** Who is in the document now; your own client comes first. */
  participants: readonly CollabParticipant[];
}

export interface CollabOptions {
  /** Address of the sync server (wss://…). */
  url?: string;
  /** The document's ID on the server. */
  document?: string;
  /** A JWT from your backend (or a function that gets one): the server checks access to the document. */
  token?: string | (() => string) | (() => Promise<string>);
  /** Who is editing: the name and cursor color others see. */
  user?: CollabUser;
  /**
   * Your own Y.Doc and Awareness instead of the built-in connection (your own transport: WebRTC,
   * y-websocket, tests). url/document/token are then unused, and your code manages the connection.
   */
  ydoc?: Y.Doc;
  awareness?: Awareness;
  /** Name of the shared fragment in the Y.Doc ('prosemirror' by default). */
  field?: string;
  onStatus?: (status: CollabStatus) => void;
  /** The document has loaded from the server (first sync). */
  onSynced?: () => void;
  onAuthenticationFailed?: (reason: string) => void;
  /** The participants changed (someone joined, left or changed their name). Your own client comes first. */
  onUsers?: (users: CollabParticipant[]) => void;
}

// Dark enough for the white name label on a cursor: at least 4.5:1 (WCAG 1.4.3).
const PALETTE = [
  '#1d4ed8',
  '#be185d',
  '#15803d',
  '#c2410c',
  '#6d28d9',
  '#0e7490',
  '#a16207',
  '#b91c1c',
];

/** Black or white, whichever reads better on a #rgb / #rrggbb(aa) color (your own cursor colors too). */
export function labelColorOn(color: string): '#ffffff' | '#111111' {
  const hex = color.slice(1);
  const full = hex.length <= 4 ? [...hex.slice(0, 3)].map((c) => c + c).join('') : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.05 ? '#ffffff' : '#111111';
}

/** A stable color for a name: one person gets the same color in every tab. */
export function colorFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length]!;
}

/** A participant's cursor: a bar and a name label. No innerHTML: the name comes from other clients. */
function cursorBuilder(user: { name?: string; color?: string }): HTMLElement {
  const color =
    typeof user.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(user.color) ? user.color : '#64748b';
  const caret = document.createElement('span');
  caret.className = 'nova-collab-caret';
  caret.style.borderColor = color;
  // The caret sits inside the editable text: without this, screen readers read the name as document text.
  caret.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'nova-collab-label';
  label.style.backgroundColor = color;
  label.style.color = labelColorOn(color);
  label.textContent = String(user.name ?? '').slice(0, 40) || '…';
  caret.append(label);
  return caret;
}

function selectionBuilder(user: { color?: string }) {
  const color =
    typeof user.color === 'string' && /^#[0-9a-f]{6}$/i.test(user.color) ? user.color : '#64748b';
  // Transparency through an 8-digit hex: the selection shows and the text under it stays readable.
  return { class: 'nova-collab-selection', style: `background-color: ${color}33;` };
}

const SAFE_COLOR = /^#[0-9a-f]{3,8}$/i;

function participants(awareness: Awareness): CollabParticipant[] {
  const list: CollabParticipant[] = [];
  awareness.getStates().forEach((state, clientId) => {
    const user = (state as { user?: { name?: unknown; color?: unknown } }).user;
    if (!user) return;
    const name = String(user.name ?? '').slice(0, 40) || '…';
    const color =
      typeof user.color === 'string' && SAFE_COLOR.test(user.color) ? user.color : '#64748b';
    list.push({ clientId, name, color, self: clientId === awareness.clientID });
  });
  return list.sort((a, b) => Number(b.self) - Number(a.self) || a.name.localeCompare(b.name));
}

interface Connection {
  ydoc: Y.Doc;
  awareness: Awareness;
  destroy(): void;
  /** Requests to the server (only when connected to a sync server). */
  request?: ServerRequest;
}

/** How long to wait for the server's answer to a request. */
const REQUEST_TIMEOUT = 15_000;

function connect(
  options: CollabOptions,
  report: (change: Partial<CollabState>) => void,
): Connection {
  if (options.ydoc) {
    const awareness = options.awareness ?? new Awareness(options.ydoc);
    return { ydoc: options.ydoc, awareness, destroy: () => {} };
  }
  if (!options.url || !options.document) {
    throw new Error('[nova] collab: pass url and document, or your own ydoc');
  }
  const ydoc = new Y.Doc();
  // Server answers to requests (version history), matched by the request number rid.
  const waiting = new Map<
    number,
    { resolve: (reply: Record<string, unknown>) => void; timer: ReturnType<typeof setTimeout> }
  >();
  let requestId = 0;
  const provider = new HocuspocusProvider({
    url: options.url,
    name: options.document,
    document: ydoc,
    ...(options.token !== undefined ? { token: options.token } : {}),
    onStatus: ({ status }) => {
      const value = status as CollabStatus;
      // Not connected means not in sync: the provider says "synced" again after the next handshake.
      report(value === 'connected' ? { status: value } : { status: value, synced: false });
      options.onStatus?.(value);
    },
    onSynced: () => {
      report({ synced: true });
      options.onSynced?.();
    },
    onUnsyncedChanges: ({ number }) => report({ unsyncedChanges: number }),
    onAuthenticationFailed: ({ reason }) => options.onAuthenticationFailed?.(reason),
    onStateless: ({ payload }) => {
      let reply: Record<string, unknown>;
      try {
        reply = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        return;
      }
      const entry = waiting.get(reply.rid as number);
      if (!entry) return;
      clearTimeout(entry.timer);
      waiting.delete(reply.rid as number);
      entry.resolve(reply);
    },
  });
  return {
    ydoc,
    awareness: provider.awareness!,
    request: (message) =>
      new Promise((resolve, reject) => {
        const id = ++requestId;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error('[nova] sync server did not answer'));
        }, REQUEST_TIMEOUT);
        waiting.set(id, { resolve, timer });
        provider.sendStateless(JSON.stringify({ ...message, rid: id }));
      }),
    destroy: () => {
      waiting.forEach(({ timer }) => clearTimeout(timer));
      waiting.clear();
      provider.destroy();
      ydoc.destroy();
    },
  };
}

/** The collaboration plugin; `setUser` changes your name and color for others without reconnecting. */
export type CollabPlugin = NovaPlugin & {
  setUser(user: CollabUser): void;
  /** Comments in the shared document, for `pluginOptions.comments.store` (the comments plugin). */
  commentStore(): CommentStore;
  /**
   * Version history from the sync server, for `pluginOptions.revisionhistory` (the revisionhistory
   * plugin). Only when connected by url (there are no versions with your own ydoc).
   */
  versions(): VersionSource;
  /** The current state: a new object after every change, so it can be compared by reference. */
  state(): CollabState;
  /**
   * Calls `listener` with the new state after every change and returns a function that stops it.
   * The React, Vue and Angular packages wrap it (`useCollabState`, `collabState`).
   */
  subscribe(listener: (state: CollabState) => void): () => void;
};

function sameParticipants(a: readonly CollabParticipant[], b: readonly CollabParticipant[]) {
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const q = b[i]!;
      return (
        p.clientId === q.clientId && p.name === q.name && p.color === q.color && p.self === q.self
      );
    })
  );
}

/** The collaboration plugin. Passed as an object in `plugins` (not by name and not lazily). */
export function collab(options: CollabOptions): CollabPlugin {
  let connection: Connection | null = null;
  let state: CollabState = {
    status: options.ydoc ? 'connected' : 'connecting',
    synced: Boolean(options.ydoc),
    unsyncedChanges: 0,
    participants: [],
  };
  const listeners = new Set<(state: CollabState) => void>();
  // Cursor moves change the awareness too: listeners hear only about changes they can show.
  const report = (change: Partial<CollabState>) => {
    const next = { ...state, ...change };
    if (
      next.status === state.status &&
      next.synced === state.synced &&
      next.unsyncedChanges === state.unsyncedChanges &&
      sameParticipants(next.participants, state.participants)
    ) {
      return;
    }
    state = next;
    listeners.forEach((listener) => listener(next));
  };
  const get = () => {
    if (!connection) {
      connection = connect(options, report);
      // A plugin reused after destroy (React StrictMode mounts twice): your own transport is back.
      if (options.ydoc) report({ status: 'connected', synced: true });
    }
    return connection;
  };

  const publishUser = (user: CollabUser) =>
    get().awareness.setLocalStateField('user', {
      name: user.name,
      color: user.color ?? colorFor(user.name),
    });

  const plugin = definePlugin({
    name: 'collab',
    // Its own history: Ctrl+Z undoes only your own edits, not other people's.
    replaceHistory: true,
    commands: { undo: undoCommand, redo: redoCommand },
    // Co-authors' edits are not this user's input: the input event doesn't fire for them.
    transformTransaction: (tr) =>
      (tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin
        ? tr.setMeta(REMOTE_CHANGE_META, true)
        : tr,
    prosemirrorPlugins: () => {
      const { ydoc, awareness } = get();
      const fragment = ydoc.getXmlFragment(options.field ?? 'prosemirror');
      return [
        // y-prosemirror views aren't ready to be recreated; the core keeps them when lazy parts
        // load (see plugin-views.ts in @novaprose/core).
        ySyncPlugin(fragment),
        yCursorPlugin(awareness, { cursorBuilder, selectionBuilder }),
        yUndoPlugin(),
      ];
    },
    setup(editor: Editor) {
      const { awareness } = get();
      if (options.user) publishUser(options.user);
      editor.root.classList.add('nova-collab');
      const reportUsers = () => {
        const list = participants(awareness);
        report({ participants: list });
        options.onUsers?.(list);
      };
      awareness.on('change', reportUsers);
      reportUsers();
      return () => {
        awareness.off('change', reportUsers);
        editor.root.classList.remove('nova-collab');
        awareness.setLocalState(null);
        connection?.destroy();
        connection = null;
        report({ status: 'disconnected', synced: false, unsyncedChanges: 0, participants: [] });
      };
    },
  });
  let comments: CommentStore | null = null;
  return Object.assign(plugin, {
    setUser: publishUser,
    commentStore: () => (comments ??= yCommentStore(get().ydoc)),
    versions: () => {
      // The current connection (after the editor is destroyed there is none, and no new one is opened).
      const request: ServerRequest = (message) => {
        const current = connection?.request;
        if (!current) {
          return Promise.reject(new Error('[nova] versions need a sync server (url + document)'));
        }
        return current(message);
      };
      return serverVersions(request, options.field ?? 'prosemirror');
    },
    state: () => state,
    subscribe: (listener: (state: CollabState) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
}

export { Y, Awareness, yCommentStore, serverVersions };
export type { VersionInfo, VersionSource, ServerRequest };
