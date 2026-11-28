import fc from 'fast-check';
import { TextSelection } from 'prosemirror-state';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '../src';

/**
 * Block ids on random documents: whatever ids the HTML brings (none, copies, garbage, script) and
 * whatever is done to it, every block ends with a valid id of its own, the output stays safe, and a
 * round trip through setContent keeps the HTML as it is.
 */

const RUNS = Number(process.env.FC_RUNS) || 300;
/** About 3 ms a document alone; much more under the full suite's load and on CI machines. */
const TIMEOUT = Math.max(20_000, RUNS * 40);
const SAFE = /^[A-Za-z0-9_.:-]{1,64}$/;

let editor: Editor;
/** With rules that keep every attribute: the element's own copy of data-id meets the plugin's. */
let permissive: Editor;
beforeAll(() => {
  const make = (options: Record<string, unknown>) => {
    const element = document.createElement('div');
    document.body.append(element);
    return createEditor({ element, plugins: ['uniqueid'], ...options } as never);
  };
  editor = make({});
  permissive = make({ extendedValidElements: '@[*],section[*],div[*],span[*]' });
});
afterAll(() => {
  editor.destroy();
  permissive.destroy();
});

const idValue = fc.oneof(
  fc.constantFrom('a', 'b', 'dup', 'x-1', '"><script>alert(1)</script>', 'javascript:x', ''),
  fc.string({ maxLength: 80 }),
);
const idAttr = fc.option(
  idValue.map((value) => ` data-id="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`),
  { nil: '' },
);
const word = fc.constantFrom('one', 'two', '三つ', '😀', '<b>x</b>', 'a&amp;b');
const block: fc.Arbitrary<string> = fc.letrec((tie) => ({
  block: fc.oneof(
    { depthSize: 'small' },
    fc.tuple(idAttr, word).map(([a, w]) => `<p${a}>${w}</p>`),
    fc
      .tuple(fc.integer({ min: 1, max: 6 }), idAttr, word)
      .map(([n, a, w]) => `<h${n}${a}>${w}</h${n}>`),
    fc
      .tuple(idAttr, fc.array(tie('block'), { minLength: 1, maxLength: 3 }))
      .map(([a, items]) => `<blockquote${a}>${items.join('')}</blockquote>`),
    fc
      .tuple(idAttr, fc.array(word, { minLength: 1, maxLength: 3 }))
      .map(([a, items]) => `<ul>${items.map((w) => `<li${a}><p${a}>${w}</p></li>`).join('')}</ul>`),
    fc.tuple(idAttr, word).map(([a, w]) => `<section${a} style="color: red">${w}</section>`),
  ),
})).block;
const html = fc.array(block, { minLength: 1, maxLength: 6 }).map((blocks) => blocks.join(''));

function blockIds(target: Editor): unknown[] {
  const list: unknown[] = [];
  target.view.state.doc.descendants((node) => {
    if ('blockId' in node.attrs) list.push(node.attrs.blockId);
    return true;
  });
  return list;
}

function check(target: Editor, source: string) {
  target.setContent(source);
  const ids = blockIds(target);
  expect(ids.every((id) => typeof id === 'string' && SAFE.test(id))).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  const out = target.getHTML();
  expect(out).not.toMatch(/<script|javascript:|on\w+=/i);
  // A round trip keeps every id and every attribute in place.
  target.setContent(out);
  expect(target.getHTML()).toBe(out);
  // Splitting a block in the middle: the new half has its own id, the old ones stay.
  const before = new Set(blockIds(target) as string[]);
  let inside = -1;
  target.view.state.doc.descendants((node, pos) => {
    if (inside < 0 && node.isTextblock && node.content.size > 1) inside = pos + 2;
    return inside < 0;
  });
  if (inside > 0) {
    target.view.dispatch(
      target.view.state.tr.setSelection(TextSelection.create(target.view.state.doc, inside)),
    );
    target.view.dispatch(target.view.state.tr.split(inside));
    const after = blockIds(target) as string[];
    expect(new Set(after).size).toBe(after.length);
    expect([...before].every((id) => after.includes(id))).toBe(true);
  }
}

describe('uniqueid (property-based)', () => {
  it(
    'random HTML: valid ids of their own, safe output, a stable round trip',
    () => {
      fc.assert(
        fc.property(html, (source) => check(editor, source)),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );

  it(
    'the same with rules that keep every attribute',
    () => {
      fc.assert(
        fc.property(html, (source) => check(permissive, source)),
        { numRuns: RUNS },
      );
    },
    TIMEOUT,
  );
});
