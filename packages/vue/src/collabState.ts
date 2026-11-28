import { shallowRef, toValue, watch, type MaybeRefOrGetter, type ShallowRef } from 'vue';

/**
 * Anything with a `state()` and a `subscribe()`, like the plugin from `collab()` in
 * `@novaprose/collab`. The Vue package doesn't depend on that package: any such source works.
 */
export interface CollabStateSource<S> {
  state(): S;
  subscribe(listener: (state: S) => void): () => void;
}

/**
 * The state of real-time collaboration for your own UI: the connection, whether every change has
 * reached the server, and who is in the document. The ref changes when it does (cursor moves don't
 * count); `undefined` while there is no source. The source can be a ref or a getter.
 *
 * ```ts
 * const sync = collab({ url, document: 'post-42', token, user });
 * const state = useCollabState(sync);
 * // state.value?.status, state.value?.unsyncedChanges === 0, state.value?.participants
 * ```
 */
export function useCollabState<S>(
  source: MaybeRefOrGetter<CollabStateSource<S> | null | undefined>,
): Readonly<ShallowRef<S | undefined>> {
  const state = shallowRef<S | undefined>();
  watch(
    () => toValue(source),
    (value, _old, onCleanup) => {
      state.value = value?.state();
      if (!value) return;
      onCleanup(value.subscribe((next) => (state.value = next)));
    },
    { immediate: true },
  );
  return state;
}
