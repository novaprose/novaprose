import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor } from '@novaprose/core';
import { applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import type { Doc } from 'yjs';

/** The provider's callbacks, as the plugin passed them: the test plays the server. */
type Config = {
  onStatus(data: { status: string }): void;
  onSynced(data: { state: boolean }): void;
  onUnsyncedChanges(data: { number: number }): void;
};
const providers: { config: Config; destroyed: boolean }[] = [];

vi.mock('@hocuspocus/provider', async () => {
  const { Awareness } = await import('y-protocols/awareness');
  class HocuspocusProvider {
    awareness: InstanceType<typeof Awareness>;
    private entry: { config: Config; destroyed: boolean };
    constructor(config: Config & { document: Doc }) {
      this.awareness = new Awareness(config.document);
      this.entry = { config, destroyed: false };
      providers.push(this.entry);
    }
    sendStateless() {}
    destroy() {
      this.entry.destroyed = true;
      this.entry.config.onStatus({ status: 'disconnected' });
    }
  }
  return { HocuspocusProvider };
});

const { Awareness, collab, Y } = await import('../src');

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  providers.length = 0;
  document.body.innerHTML = '';
});

function mount(plugin: ReturnType<typeof collab>): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createEditor({ element, plugins: [plugin] });
  editors.push(editor);
  return editor;
}

describe('collab state()', () => {
  it('follows the sync server: connecting, connected, synced, unsaved changes, reconnecting', () => {
    const onStatus = vi.fn();
    const onSynced = vi.fn();
    const sync = collab({
      url: 'wss://sync.test',
      document: 'doc',
      user: { name: 'Anna' },
      onStatus,
      onSynced,
    });
    expect(sync.state()).toMatchObject({ status: 'connecting', synced: false, unsyncedChanges: 0 });
    const seen: string[] = [];
    sync.subscribe((s) => seen.push(`${s.status}/${s.synced}/${s.unsyncedChanges}`));
    mount(sync);
    const { config } = providers[0]!;

    config.onStatus({ status: 'connected' });
    config.onUnsyncedChanges({ number: 1 });
    config.onSynced({ state: true });
    config.onUnsyncedChanges({ number: 0 });
    expect(sync.state()).toMatchObject({ status: 'connected', synced: true, unsyncedChanges: 0 });

    config.onStatus({ status: 'connecting' });
    expect(sync.state()).toMatchObject({ status: 'connecting', synced: false });
    expect(seen).toEqual([
      'connecting/false/0', // our own name joined the participants
      'connected/false/0',
      'connected/false/1',
      'connected/true/1',
      'connected/true/0',
      'connecting/false/0',
    ]);
    // The callbacks from the options still work.
    expect(onStatus.mock.calls.map(([s]) => s)).toEqual(['connected', 'connecting']);
    expect(onSynced).toHaveBeenCalledOnce();
  });

  it('a new object after each change, the same one in between', () => {
    const sync = collab({ url: 'wss://sync.test', document: 'doc' });
    mount(sync);
    const before = sync.state();
    expect(sync.state()).toBe(before);
    providers[0]!.config.onStatus({ status: 'connected' });
    expect(sync.state()).not.toBe(before);
  });

  it('after destroy: disconnected, nobody in the document, the connection closed', () => {
    const sync = collab({ url: 'wss://sync.test', document: 'doc', user: { name: 'Anna' } });
    const editor = mount(sync);
    providers[0]!.config.onStatus({ status: 'connected' });
    expect(sync.state().participants).toHaveLength(1);
    editor.destroy();
    editors.length = 0;
    expect(providers[0]!.destroyed).toBe(true);
    expect(sync.state()).toMatchObject({ status: 'disconnected', synced: false, participants: [] });
  });

  it('with your own Y.Doc: connected, participants without cursor-move noise, unsubscribing works', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.on('update', (u: Uint8Array, o: unknown) => o !== 'r' && Y.applyUpdate(docB, u, 'r'));
    docB.on('update', (u: Uint8Array, o: unknown) => o !== 'r' && Y.applyUpdate(docA, u, 'r'));
    const awA = new Awareness(docA);
    const awB = new Awareness(docB);
    for (const [from, to] of [
      [awA, awB],
      [awB, awA],
    ] as const) {
      from.on('update', ({ added, updated, removed }: Record<string, number[]>) =>
        applyAwarenessUpdate(
          to,
          encodeAwarenessUpdate(from, [...added!, ...updated!, ...removed!]),
          'r',
        ),
      );
    }
    const syncA = collab({ ydoc: docA, awareness: awA, user: { name: 'Anna' } });
    expect(syncA.state()).toMatchObject({ status: 'connected', synced: true });
    const a = mount(syncA);
    const listener = vi.fn();
    const stop = syncA.subscribe(listener);
    mount(collab({ ydoc: docB, awareness: awB, user: { name: 'Boris' } }));
    expect(syncA.state().participants.map((p) => [p.name, p.self])).toEqual([
      ['Anna', true],
      ['Boris', false],
    ]);
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    // Typing and moving the cursor change the awareness (as y-prosemirror does), not the participants.
    a.view.dispatch(a.view.state.tr.insertText('hi', 1));
    a.view.dispatch(a.view.state.tr.setSelection(TextSelection.create(a.view.state.doc, 2)));
    const changes = vi.fn();
    awA.on('change', changes);
    awA.setLocalStateField('cursor', { anchor: 1, head: 2 });
    awB.setLocalStateField('cursor', { anchor: 2, head: 2 });
    expect(changes).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(calls);

    stop();
    syncA.setUser({ name: 'Anya' });
    expect(listener).toHaveBeenCalledTimes(calls);
    expect(syncA.state().participants[0]!.name).toBe('Anya');
  });
});
