import { describe, expect, it } from 'vitest';
import { Y, yCommentStore } from '../src';

/**
 * The comment store on top of a shared Y.Doc: threads reach every participant, simultaneous replies
 * merge. The comments plugin (NovaProse Pro) over it is tested in packages/pro.
 */

function linkedDocs() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on(
    'update',
    (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(b, u, 'remote'),
  );
  b.on(
    'update',
    (u: Uint8Array, origin: unknown) => origin !== 'remote' && Y.applyUpdate(a, u, 'remote'),
  );
  return [a, b] as const;
}

describe('the comment store in real-time collaboration', () => {
  it("simultaneous replies to one thread aren't lost", () => {
    const [docA, docB] = linkedDocs();
    const storeA = yCommentStore(docA);
    const storeB = yCommentStore(docB);
    const author = { id: 'u', name: 'U' };
    storeA.createThread({
      id: 't1',
      createdAt: 1,
      comments: [{ id: 'c0', author, text: 'Q', createdAt: 1 }],
    });
    // Cut the link, both reply, then they exchange state.
    const offlineA = new Y.Doc();
    const offlineB = new Y.Doc();
    Y.applyUpdate(offlineA, Y.encodeStateAsUpdate(docA));
    Y.applyUpdate(offlineB, Y.encodeStateAsUpdate(docB));
    yCommentStore(offlineA).reply('t1', { id: 'c1', author, text: 'A', createdAt: 2 });
    yCommentStore(offlineB).reply('t1', { id: 'c2', author, text: 'B', createdAt: 2 });
    Y.applyUpdate(offlineA, Y.encodeStateAsUpdate(offlineB));
    const texts = yCommentStore(offlineA)
      .threads()[0]!
      .comments.map((c) => c.text)
      .sort();
    expect(texts).toEqual(['A', 'B', 'Q']);
    expect(storeB.threads()[0]!.comments).toHaveLength(1);
  });

  it('a discussion of a suggestion reaches the other side linked to that suggestion', () => {
    const [docA, docB] = linkedDocs();
    const author = { id: 'u', name: 'U' };
    yCommentStore(docA).createThread({
      id: 't2',
      createdAt: 1,
      suggestion: 's1',
      comments: [{ id: 'c0', author, text: 'Why?', createdAt: 1 }],
    });
    expect(yCommentStore(docB).threads()).toMatchObject([{ id: 't2', suggestion: 's1' }]);
  });
});
