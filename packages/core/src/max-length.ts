import type { Fragment, Node as PMNode } from 'prosemirror-model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import { REMOTE_CHANGE_META, SET_CONTENT_META } from './meta';

/**
 * The character limit (`maxLength`): typing and other edits that would make the text longer than the
 * limit are refused; a paste or a drop is cut at the limit. Loading a document (setContent) and
 * collaborators' edits are never refused, so a longer document can arrive; then it can only shrink.
 */

/** Characters of text (code points; images and other non-text nodes don't count). */
export function textLength(content: PMNode | Fragment): number {
  let length = 0;
  content.descendants((node) => {
    if (!node.isText) return true;
    const text = node.text!;
    length += text.length;
    // A pair of UTF-16 units (an emoji, a rare ideograph) is one character.
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      if (unit >= 0xd800 && unit <= 0xdbff) length--;
    }
    return false;
  });
  return length;
}

/** The limit from the options: a whole number above zero, or none. */
export function limitOf(value: unknown): number | undefined {
  const max = typeof value === 'number' ? Math.floor(value) : NaN;
  return Number.isFinite(max) && max > 0 ? max : undefined;
}

const exempt = (tr: Transaction) =>
  !!(tr.getMeta(SET_CONTENT_META) || tr.getMeta(REMOTE_CHANGE_META));
const isPaste = (tr: Transaction) => ['paste', 'drop'].includes(tr.getMeta('uiEvent') as string);

/** Where to start deleting so that `chars` characters before `end` (but not before `start`) go. */
function cutStart(doc: PMNode, start: number, end: number, chars: number): number {
  const pieces: { from: number; text: string }[] = [];
  doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isText) return true;
    const from = Math.max(pos, start);
    pieces.push({
      from,
      text: node.text!.slice(from - pos, Math.min(pos + node.nodeSize, end) - pos),
    });
    return false;
  });
  let left = chars;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const { from, text } = pieces[i]!;
    const points = [...text];
    if (points.length >= left) return from + points.slice(0, points.length - left).join('').length;
    left -= points.length;
  }
  return pieces[0]?.from ?? end;
}

export function maxLengthPlugin(max: number, onRefused: () => void): Plugin {
  return new Plugin({
    filterTransaction(tr: Transaction, state: EditorState) {
      if (!tr.docChanged || exempt(tr) || isPaste(tr)) return true;
      const length = textLength(tr.doc);
      if (length <= max || length <= textLength(state.doc)) return true;
      onRefused();
      return false;
    },
    // A paste or a drop that went past the limit loses its end: what didn't fit.
    appendTransaction(trs, oldState, newState) {
      const paste = trs.find((tr) => tr.docChanged && isPaste(tr) && !exempt(tr));
      if (!paste) return null;
      const allowed = Math.max(max, textLength(oldState.doc));
      const excess = textLength(newState.doc) - allowed;
      if (excess <= 0) return null;
      // The pasted text ends at the cursor; it starts where the selection was before the paste.
      const end = newState.selection.from;
      const start = trs.reduce((pos, tr) => tr.mapping.map(pos, -1), oldState.selection.from);
      onRefused();
      return newState.tr.delete(cutStart(newState.doc, Math.min(start, end), end, excess), end);
    },
  });
}
