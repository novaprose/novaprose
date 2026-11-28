import { useCallback, useSyncExternalStore } from 'react';

/**
 * Anything with a `state()` and a `subscribe()`, like the plugin from `collab()` in
 * `@novaprose/collab`. The React package doesn't depend on that package: any such source works.
 */
export interface CollabStateSource<S> {
  state(): S;
  subscribe(listener: (state: S) => void): () => void;
}

/**
 * The state of real-time collaboration for your own UI: the connection, whether every change has
 * reached the server, and who is in the document. The component re-renders when it changes (cursor
 * moves don't count). `undefined` while there is no source.
 *
 * ```tsx
 * const sync = useMemo(() => collab({ url, document: 'post-42', token, user }), []);
 * const state = useCollabState(sync);
 * // state?.status: 'connecting' | 'connected' | 'disconnected'
 * // state?.unsyncedChanges === 0: everything is saved
 * // state?.participants: [{ name, color, self }, …]
 * ```
 */
export function useCollabState<S>(source: CollabStateSource<S> | null | undefined): S | undefined {
  const subscribe = useCallback(
    (notify: () => void) => (source ? source.subscribe(() => notify()) : () => {}),
    [source],
  );
  const getSnapshot = useCallback(() => source?.state(), [source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
