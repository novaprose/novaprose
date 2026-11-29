// Plugins by name (plugins: ['comments']) also when only this entry is imported (on the server): the
// Pro plugins here, the core's with its main entry.
import '../register';
import { createRenderer, type DocumentOptions, type Editor } from '@novaprose/core';
import { Node as PMNode } from 'prosemirror-model';
import { pageLayout } from '../plugins/pagelayout';
import { toDocx, type DocxExportOptions } from './export';
import { fromDocx, type DocxImportOptions, type DocxImportResult } from './import';

/**
 * Word (.docx): `@novaprose/pro/docx`. No third-party libraries and no DOM: export and parsing
 * work both in the browser and on the server (Node 18+). In the editor: the exportword and importword plugins.
 *
 *   const bytes = await exportDocx(editor);            // a Uint8Array of the .docx file
 *   await importDocx(editor, file);                    // a file from <input type="file">
 *   const bytes = await exportDocx(savedJson, { plugins: ['mentions'] }); // on the server
 */

export { fromDocx, toDocx };
export type { DocxExportOptions, DocxImportOptions, DocxImportResult };
export type { DocxImage } from './export';

function isEditor(source: unknown): source is Editor {
  return !!source && typeof source === 'object' && 'view' in source && 'getHTML' in source;
}

/**
 * A document → .docx. The source is an editor (the sheet and margins come from its page layout), a
 * ProseMirror document or saved JSON (with the options that shape the schema, as for an editor).
 */
export function exportDocx(
  source: Editor | PMNode | Record<string, unknown>,
  options: DocxExportOptions & DocumentOptions = {},
): Promise<Uint8Array> {
  if (isEditor(source))
    return toDocx(source.view.state.doc, { page: pageLayout(source)?.layout, ...options });
  if (source instanceof PMNode) return toDocx(source, options);
  return toDocx(createRenderer(options).doc(source), options);
}

export interface ImportDocxOptions {
  /** replace (default) — replace the content (Ctrl+Z brings it back); insert — insert at the cursor. */
  mode?: 'replace' | 'insert';
  /**
   * Tracked changes: kept as suggested edits when the editor has the suggestions plugin, accepted
   * otherwise. Set it to choose.
   */
  revisions?: DocxImportOptions['revisions'];
}

/** .docx → into the editor. The document's sheet and margins go to page layout (if it is active). */
export async function importDocx(
  editor: Editor,
  file: Blob | ArrayBuffer | Uint8Array,
  options: ImportDocxOptions = {},
): Promise<DocxImportResult> {
  const bytes =
    file instanceof Uint8Array
      ? file
      : new Uint8Array(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
  const result = await fromDocx(bytes, {
    revisions: options.revisions ?? (editor.hasPlugin('suggestions') ? 'suggestions' : 'accept'),
  });
  if (options.mode === 'insert') editor.insertContent(result.html);
  else editor.setContent(result.html);
  if (result.page) pageLayout(editor)?.set(result.page);
  return result;
}
