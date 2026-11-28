import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import {
  AddMarkStep,
  AttrStep,
  DocAttrStep,
  Mapping,
  RemoveMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
} from 'prosemirror-transform';
import type { Editor } from '../editor';
import { REMOTE_CHANGE_META, SET_CONTENT_META } from '../meta';
import { definePlugin } from '../plugins';
import type { NodeAttribute } from '../schema';

/**
 * Unique ids for blocks (`plugins: ['uniqueid']`): every block of the chosen kinds carries an id in
 * `data-id` (by default) that stays with it through typing, moving, undo and collaboration. A new
 * block (Enter, paste, a converted list) gets a new id; a copy of a block in the same document gets
 * its own; a block whose kind changes (a paragraph becoming a heading) keeps its id. Use them to tie
 * your own data (comments in your backend, analytics, sync) to blocks.
 *
 * ```ts
 * createEditor({ element, plugins: ['uniqueid'] });
 * // <p data-id="3f2c…">…</p>; in getJSON(): attrs.blockId
 * ```
 */
export interface UniqueIdOptions {
  /** The HTML attribute: a `data-*` name. 'data-id' by default. */
  attribute?: string;
  /**
   * Which nodes get an id: node names, 'textblock' (every block that holds text: paragraphs,
   * headings, code blocks — the default) or 'all' (every node but the document and text).
   */
  types?: readonly string[] | 'textblock' | 'all';
  /** Makes a new id (crypto.randomUUID() by default). Letters, digits, `_ . -`, up to 64. */
  generateId?: () => string;
}

/** The model attribute (headings already have an `id` of their own for the table of contents). */
const ATTR = 'blockId';
// No colon: nothing that reads like an address ("javascript:…") ends up in the HTML.
const SAFE = /^[A-Za-z0-9_.-]{1,64}$/;
const DATA_ATTR = /^data-[a-z][a-z0-9-]*$/;

const valid = (value: unknown): value is string => typeof value === 'string' && SAFE.test(value);

function randomId(): string {
  const crypto = globalThis.crypto as Crypto | undefined;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function optionsOf(editor: Editor) {
  const raw = (editor.options.pluginOptions?.uniqueid ?? {}) as UniqueIdOptions;
  const attribute =
    typeof raw.attribute === 'string' && DATA_ATTR.test(raw.attribute) ? raw.attribute : 'data-id';
  const types =
    raw.types === 'all' || raw.types === 'textblock'
      ? raw.types
      : Array.isArray(raw.types)
        ? raw.types.filter((name): name is string => typeof name === 'string')
        : 'textblock';
  const generate = typeof raw.generateId === 'function' ? raw.generateId : randomId;
  return { attribute, types, generate };
}

function attribute(attr: string, types: UniqueIdOptions['types'] & {}): NodeAttribute {
  return {
    nodes: types,
    default: null,
    parse: (dom) => {
      const value = dom.getAttribute(attr);
      return valid(value) ? value : null;
    },
    render: (value): Record<string, string> => (valid(value) ? { [attr]: value } : {}),
  };
}

/**
 * Whether the transactions could have made or changed blocks. Typing, marks and attribute changes
 * (ours among them) don't; a node replaced around its content (a new block type) does.
 */
function structural(trs: readonly Transaction[]): boolean {
  return trs.some((tr) =>
    tr.steps.some((step) => {
      if (
        step instanceof AddMarkStep ||
        step instanceof RemoveMarkStep ||
        step instanceof AttrStep ||
        step instanceof DocAttrStep
      ) {
        return false;
      }
      if (!(step instanceof ReplaceStep)) return true;
      let blocks = false;
      step.slice.content.forEach((node) => {
        if (!node.isInline) blocks = true;
      });
      return blocks;
    }),
  );
}

/**
 * Where the transactions changed the document (only steps `only` accepts, when given), in the new
 * document's positions.
 */
function changedRanges(
  trs: readonly Transaction[],
  only?: (step: Transaction['steps'][number]) => boolean,
): [number, number][] {
  let ranges: [number, number][] = [];
  for (const tr of trs) {
    tr.steps.forEach((step, index) => {
      const map = tr.mapping.maps[index]!;
      ranges = ranges.map(([from, to]) => [map.map(from, -1), map.map(to, 1)]);
      if (!only || only(step)) map.forEach((_from, _to, start, end) => ranges.push([start, end]));
    });
  }
  return ranges;
}

const overlaps = (ranges: [number, number][], pos: number, node: PMNode) =>
  ranges.some(([from, to]) => pos <= to && pos + node.nodeSize >= from);

/**
 * Gives an id to every node that needs one and a new id to every copy. Nodes outside the changed
 * ranges keep theirs first; a node that lost its id (its kind changed) gets back the one it had.
 */
export function assignIds(
  state: EditorState,
  has: (node: PMNode) => boolean,
  generate: () => string,
  change?: { trs: readonly Transaction[]; before: EditorState },
): Transaction | null {
  const doc = state.doc;
  const ranges = change ? changedRanges(change.trs) : null;
  const touched = (pos: number, node: PMNode) => !ranges || overlaps(ranges, pos, node);
  // Where a node was rebuilt around its content (a new block type, put into a list or taken out):
  // only there does a node without an id get back the one it had. A loaded document never does.
  const loaded = change?.trs.some((tr) => tr.getMeta(SET_CONTENT_META));
  const rebuilt =
    change && !loaded ? changedRanges(change.trs, (step) => step instanceof ReplaceAroundStep) : [];
  const present = new Set<string>();
  const kept = new Set<string>();
  const nodes: { pos: number; node: PMNode; changed: boolean }[] = [];
  doc.descendants((node, pos) => {
    if (!has(node)) return true;
    const id = node.attrs[ATTR] as unknown;
    const changed = touched(pos, node);
    if (valid(id)) {
      present.add(id);
      if (!changed) kept.add(id);
    }
    nodes.push({ pos, node, changed });
    return true;
  });

  const back = rebuilt.length
    ? new Mapping(change!.trs.flatMap((tr) => tr.mapping.maps)).invert()
    : null;
  const fresh = () => {
    for (let i = 0; i < 5; i++) {
      const id = generate();
      if (valid(id) && !present.has(id) && !kept.has(id)) return id;
    }
    // A generator that keeps repeating itself or returns unusable ids: ours.
    let id = randomId();
    while (present.has(id) || kept.has(id)) id = randomId();
    return id;
  };

  const tr = state.tr;
  const seen = new Set(kept);
  for (const { pos, node, changed } of nodes) {
    const id = node.attrs[ATTR] as unknown;
    if (!changed) continue;
    if (valid(id) && !seen.has(id)) {
      seen.add(id);
      continue;
    }
    let next: string | undefined;
    // A node whose kind changed (setBlockType) comes without an id: the one it had, if it is gone.
    if (!valid(id) && back && change && overlaps(rebuilt, pos, node)) {
      const old = change.before.doc.nodeAt(back.map(pos, 1));
      const oldId = old?.attrs[ATTR] as unknown;
      if (valid(oldId) && !present.has(oldId) && !seen.has(oldId)) next = oldId;
    }
    next ??= fresh();
    seen.add(next);
    present.add(next);
    tr.setNodeAttribute(pos, ATTR, next);
  }
  // Not an edit of the user: suggesting mode and undo history leave it out.
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
}

function idsPlugin(has: (node: PMNode) => boolean, generate: () => string): Plugin {
  // Once per edit: another plugin that rebuilds blocks without the attribute (content rules that
  // don't allow it) would otherwise take it away and get it back forever. Its rules win.
  const done = new WeakSet<Transaction>();
  return new Plugin({
    appendTransaction(trs, before, state) {
      const root = (trs[0]?.getMeta('appendedTransaction') as Transaction | undefined) ?? trs[0];
      if (!root || done.has(root)) return null;
      // Collaborators' editors give ids to their own blocks; this one gives them to its own edits.
      const local = trs.filter((tr) => tr.docChanged && !tr.getMeta(REMOTE_CHANGE_META));
      if (!local.length || !structural(local)) return null;
      const tr = assignIds(state, has, generate, { trs, before });
      if (tr) done.add(root);
      return tr;
    },
  });
}

export default definePlugin({
  name: 'uniqueid',
  nodeAttributes: (editor) => {
    const { attribute: attr, types } = optionsOf(editor);
    return { [ATTR]: attribute(attr, types) };
  },
  prosemirrorPlugins: (editor) => {
    const { generate } = optionsOf(editor);
    return [idsPlugin((node) => ATTR in node.attrs, generate)];
  },
  setup(editor) {
    // The document the editor opens with: ids for every block that has none (and for copies).
    const { generate } = optionsOf(editor);
    const tr = assignIds(editor.view.state, (node) => ATTR in node.attrs, generate);
    if (tr) editor.view.dispatch(tr);
  },
});
