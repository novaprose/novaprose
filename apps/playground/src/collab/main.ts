import '@novaprose/core/style.css';
import '@novaprose/collab/style.css';
import '../playground.css';
import { createEditor, type Editor } from '@novaprose/core';
import { collab } from '@novaprose/collab';
// Comments, suggestions and version history are NovaProse Pro plugins.
import '@novaprose/pro';

/**
 * The collaboration playground: two editors in one room.
 * ?room=name picks your own room (e2e tests take a random one so they don't get in each other's way).
 * ?sync=ws://… points to another sync server.
 */
const params = new URLSearchParams(location.search);
const room = params.get('room') ?? 'playground';
const url = params.get('sync') ?? 'ws://localhost:1234';
document.getElementById('room')!.textContent = room;
const status = document.getElementById('status')!;
const synced = document.getElementById('synced')!;
let syncedCount = 0;

/** Every unconfirmed-changes count each editor went through (e2e checks "saving" came and went). */
const unsynced: Record<string, number[]> = {};

function mount(id: string, name: string): Editor {
  const sync = collab({
    url,
    document: room,
    user: { name },
    onStatus: (value) => (status.textContent = value),
    onSynced: () => (synced.textContent = String(++syncedCount)),
  });
  // The plugin's state for the page: whether this editor's changes are saved, and who is in the room.
  const saved = document.getElementById(`${id}-saved`)!;
  const people = document.getElementById(`${id}-people`)!;
  unsynced[id] = [];
  sync.subscribe(({ status, unsyncedChanges, participants }) => {
    unsynced[id]!.push(unsyncedChanges);
    saved.textContent = status !== 'connected' ? status : unsyncedChanges > 0 ? 'saving' : 'saved';
    people.textContent = participants.map((p) => p.name + (p.self ? ' (you)' : '')).join(', ');
  });
  return createEditor({
    element: document.getElementById(id)!,
    toolbar:
      'undo redo | blocks | bold italic | bullist numlist | link | addcomment showcomments | revisionhistory | suggestions reviewsuggestions',
    plugins: [sync, 'comments', 'revisionhistory', 'suggestions'],
    // Comments live in the shared document: both editors and every tab see them.
    pluginOptions: {
      comments: { author: { id: name, name }, store: sync.commentStore() },
      // Version history: snapshots on the sync server.
      revisionhistory: sync.versions(),
      suggestions: { author: { id: name, name } },
    },
  });
}

const editors = { anna: mount('anna', 'Anna'), boris: mount('boris', 'Boris') };
Object.assign(window, { editors, unsynced });
