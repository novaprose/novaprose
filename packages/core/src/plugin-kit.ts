/**
 * The plugin kit (`@novaprose/core/plugin-kit`): what a plugin needs beyond the main entry to look
 * and behave like a built-in one. Interface pieces built without innerHTML (`h`, `icon`), focus and
 * document events that work inside a shadow root (`activeElement`, `listenDocument`), labels that
 * go through the editor's translations (`pickLabels`), popovers, services other plugins use, the
 * document's HTML writer and the transaction markers.
 *
 * The built-in Pro plugins are written with exactly this kit. Write your own plugins with
 * `definePlugin` from the main entry and these helpers.
 *
 * ```ts
 * import { definePlugin } from '@novaprose/core';
 * import { h, icon, pickLabels } from '@novaprose/core/plugin-kit';
 * ```
 */
import type { Editor } from './editor';

// Building the interface: elements without innerHTML, icons, focus and events in a shadow root.
export {
  h,
  icon,
  activeElement,
  listenDocument,
  formatShortcut,
  uniqueId,
  type IconSource,
} from './ui/dom';
export { Popover } from './ui/popover';
export type { DialogHandle } from './ui/dialog';
export { addLinkNote } from './ui/link-bubble';

// Plugin helpers: labels through the editor's translations, typing text, symbol panels, services.
export {
  pickLabels,
  insertText,
  symbolPanel,
  openSymbolDialog,
  type SymbolGroup,
} from './plugins/shared';
export type { PluginLabels } from './i18n';
export { provideServices, servicesOf, type EditorServices } from './services';
export { isProPlugin } from './plugins';
export { setAltTextSuggester } from './image';
export { findMentionUsers } from './plugins/mentions';

/** Printing the editor's content: see `loadPrinting`. */
export interface Printing {
  /** Opens the browser's print dialog with the content (the sheet of page mode included). */
  print(editor: Editor): Promise<void>;
  /**
   * The same print document as one HTML string, for a server that makes PDF files from it (headless
   * Chrome); the sheet, margins, header and footer are in its @page rules.
   */
  printDocumentHtml(editor: Editor, title?: string): string;
}

/** Printing, a lazy part that loads on the first call (the exportpdf plugin uses it). */
export function loadPrinting(): Promise<Printing> {
  return import('./ui/print');
}

// Style sheets of the content (the email plugin puts them inline): loading and splitting CSS.
export { loadCss, scopeSelector, splitSelectors, splitTopLevel, type CssItem } from './content-css';

// The document: attributes plugins add to nodes, the HTML writer, parsing content, markers.
export type { NodeAttribute } from './schema';
export { htmlSerializer } from './document';
export { parseContent } from './editor';
export { languageTag } from './language';
export { SET_CONTENT_META } from './meta';

// Comments: the id format and limits every comment store follows.
export {
  COMMENT_ID_RE,
  COMMENT_MAX_LENGTH,
  COMMENT_NAME_MAX_LENGTH,
  newCommentId,
} from './comments';
