import { DestroyRef, inject, signal, type Injector, type Signal } from '@angular/core';

/**
 * Anything with a `state()` and a `subscribe()`, like the plugin from `collab()` in
 * `@novaprose/collab`. The Angular package doesn't depend on that package: any such source works.
 */
export interface CollabStateSource<S> {
  state(): S;
  subscribe(listener: (state: S) => void): () => void;
}

/**
 * The state of real-time collaboration as a signal: the connection, whether every change has
 * reached the server, and who is in the document (cursor moves don't change it). Call it in an
 * injection context (a constructor or a field initializer) or pass an `injector`; it stops
 * listening when that context is destroyed.
 *
 * ```ts
 * readonly sync = collab({ url, document: 'post-42', token, user });
 * readonly state = collabState(this.sync);
 * // state().status, state().unsyncedChanges === 0, state().participants
 * ```
 */
export function collabState<S>(
  source: CollabStateSource<S>,
  options: { injector?: Injector } = {},
): Signal<S> {
  const destroyRef = options.injector ? options.injector.get(DestroyRef) : inject(DestroyRef);
  const state = signal(source.state());
  destroyRef.onDestroy(source.subscribe((next) => state.set(next)));
  return state.asReadonly();
}
