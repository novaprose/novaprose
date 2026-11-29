import { registerPlugin, type NovaPlugin } from '@novaprose/core';
import { licensed, licensedLoader } from './licensing';
import comments from './plugins/comments';
import mergetags from './plugins/mergetags';
import pagelayout from './plugins/pagelayout';
import suggestions from './plugins/suggestions';

/**
 * The catalog of NovaProse Pro: each plugin is attached by name, like the core's built-in ones
 * (`plugins: ['comments']`). Importing `@novaprose/pro` or one of its entries registers them. Every
 * one of them starts the editor's license check when it is set up.
 */

// Plugins with document marks, nodes or attributes: the schema is created with the editor, so they
// aren't lazy (their interface is, through NovaPlugin.load).
registerPlugin('comments', licensed(comments));
registerPlugin('suggestions', licensed(suggestions));
registerPlugin('mergetags', licensed(mergetags));
registerPlugin('pagelayout', licensed(pagelayout));

// The others load as separate chunks after the editor is created (editor.ready).
const LAZY: Record<string, () => Promise<{ default: NovaPlugin }>> = {
  revisionhistory: () => import('./plugins/revisionhistory'),
  exportword: () => import('./plugins/exportword'),
  importword: () => import('./plugins/importword'),
  exportpdf: () => import('./plugins/exportpdf'),
  ai: () => import('./plugins/ai'),
  drive: () => import('./plugins/drive'),
  template: () => import('./plugins/template'),
  email: () => import('./plugins/email'),
  a11ychecker: () => import('./plugins/a11ychecker'),
  spellchecker: () => import('./plugins/spellchecker'),
  linkchecker: () => import('./plugins/linkchecker'),
};
for (const [name, load] of Object.entries(LAZY)) registerPlugin(name, licensedLoader(load));
