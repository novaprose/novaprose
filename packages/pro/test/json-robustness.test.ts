import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '@novaprose/core';
import '../src/register';
import { listSuggestions, resolveSuggestions } from '../src';
import {
  CORE_JSON_PLUGINS,
  CORE_NODES,
  attrsWith,
  jsonRobustness,
  para,
  text,
  type NodeMaker,
} from '../../core/test/suites/json-robustness';

/**
 * JSON with attributes of the wrong type never crashes an editor with the NovaProse Pro plugins:
 * the core's suite with Pro's nodes and marks (merge tags, comments, suggestions), and a suggestion
 * of any shape on any node.
 */

const PLUGINS = [...CORE_JSON_PLUGINS, 'comments', 'mergetags', 'suggestions'];
const NODES: Record<string, NodeMaker> = {
  ...CORE_NODES,
  mergetag: (attrs) => para({ type: 'mergetag', attrs }),
};

jsonRobustness({ plugins: PLUGINS, nodes: NODES });

describe('external JSON: suggestions', () => {
  let editor: Editor;
  beforeAll(() => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    editor = createEditor({ element, plugins: PLUGINS });
    return editor.ready;
  });
  afterAll(() => editor.destroy());

  it('a suggestion any node carries can be anything: listing, accepting, rejecting and HTML stay safe', () => {
    const hostile: unknown[] = [
      {
        id: 's1',
        change: 'insert',
        author: '"><img src=x onerror=alert(1)>',
        name: '<script>alert(1)</script>',
        time: 'soon',
      },
      { id: 's2', change: 'delete', author: 'bob', name: 'Bob', time: 1 },
      { id: 's3', change: 'wrap', depth: 1e9 },
      { id: 's4', change: 'unwrap', depth: -5 },
      { id: 's5', change: 'block', before: { type: 'heading', attrs: { level: '"><x' } } },
      { id: 's6', change: 'block', before: '{"type":"table_cell","attrs":{"colspan":"x"}}' },
      { id: '<bad id>', change: 'insert' },
      { id: 's7', change: 'teleport' },
    ];
    for (const [name, make] of Object.entries(NODES)) {
      for (const suggestion of hostile) {
        const label = `${name}: ${JSON.stringify(suggestion)}`;
        expect(() => {
          editor.setContent({
            type: 'doc',
            content: [para(text), make({ ...attrsWith(null), suggestion })],
          });
          const html = editor.getHTML();
          expect(html, label).not.toMatch(/<script|<img src=x|onerror=/i);
          listSuggestions(editor.view.state.doc);
          for (const action of ['accept', 'reject'] as const)
            editor.view.state.apply(resolveSuggestions(editor.view.state, action));
        }, label).not.toThrow();
      }
    }
  });
});
