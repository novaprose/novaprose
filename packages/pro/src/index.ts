/**
 * NovaProse Pro (commercial license, see LICENSE.md): comments, suggested edits, version history,
 * Word and PDF, page layout with headers and footers, the AI assistant, the file manager, merge tags
 * and templates, email, and the accessibility, spelling and link checks. Importing it registers the
 * plugins by name, like the core's built-in ones:
 *
 * ```ts
 * import { createEditor } from '@novaprose/core';
 * import '@novaprose/pro';
 *
 * createEditor({ element, plugins: ['comments', 'suggestions'], licenseKey: 'NP1.…' });
 * ```
 *
 * On development addresses (localhost, `*.test`, `*.local`, online sandboxes) Pro works without a
 * key. Word files without an editor: `@novaprose/pro/docx`; email HTML: `@novaprose/pro/email`;
 * accessibility checks on a server: `@novaprose/pro/a11y`.
 */
import './register';
import type { AiOptions } from './plugins/ai-core';
import type { A11yCheckerOptions } from './plugins/a11ychecker';
import type { CommentsOptions } from './plugins/comments';
import type { DriveOptions } from './plugins/drive';
import type { EmailOptions } from './email';
import type { ExportPdfOptions } from './plugins/exportpdf';
import type { ExportWordOptions } from './plugins/exportword';
import type { ImportWordOptions } from './plugins/importword';
import type { LinkCheckerOptions } from './plugins/linkchecker';
import type { MergeTagsOptions } from './plugins/mergetags';
import type { PageLayoutOptions } from './plugins/pagelayout';
import type { RevisionHistoryOptions } from './plugins/revisionhistory';
import type { SpellCheckerOptions } from './plugins/spellchecker';
import type { SuggestionsOptions } from './plugins/suggestions';
import type { TemplateOptions } from './plugins/template';

export { getComments, type CommentsOptions, type CommentsController } from './plugins/comments';
export {
  listSuggestions,
  resolveSuggestions,
  suggestionsResult,
  isSuggesting,
  setSuggesting,
  type Suggestion,
  type SuggestionAuthor,
  type SuggestionsOptions,
} from './plugins/suggestions';
export type { Revision, RevisionHistoryOptions } from './plugins/revisionhistory';
export {
  pageLayout,
  PAGE_SIZES,
  type PageBand,
  type PageBandParts,
  type PageLayout,
  type PageLayoutController,
  type PageLayoutOptions,
  type PageMargins,
  type PageSizeName,
} from './plugins/pagelayout';
export type {
  AiAction,
  AiImage,
  AiMessage,
  AiOptions,
  AiRequest,
  AiShortcut,
} from './plugins/ai-core';
export type { ExportWordOptions } from './plugins/exportword';
export type { ImportWordOptions } from './plugins/importword';
export type { ExportPdfOptions, PdfRequest } from './plugins/exportpdf';
export type { DriveAdapter, DriveItem, DriveListing, DriveOptions } from './plugins/drive';
export type { MergeTag, MergeTagGroup, MergeTagsOptions } from './plugins/mergetags';
export type { TemplateOptions } from './plugins/template';
export type { EmailOptions } from './email';
export type { A11yCheckerOptions } from './plugins/a11ychecker';
export type { SpellCheckerOptions } from './plugins/spellchecker';
export type { LinkCheckerOptions, LinkStatus } from './plugins/linkchecker';
export {
  checkLicense,
  hostAllowed,
  isDevelopmentHost,
  type LicensePayload,
  type LicenseStatus,
} from './license';

// The options of the Pro plugins join the core's typed pluginOptions.
declare module '@novaprose/core' {
  interface PluginOptions {
    comments?: CommentsOptions;
    suggestions?: SuggestionsOptions;
    revisionhistory?: RevisionHistoryOptions;
    pagelayout?: PageLayoutOptions;
    exportword?: ExportWordOptions;
    importword?: ImportWordOptions;
    exportpdf?: ExportPdfOptions;
    ai?: AiOptions;
    /** Files and folders (Nova Drive): the server's url and token, or your own adapter. */
    drive?: DriveOptions;
    mergetags?: MergeTagsOptions;
    template?: TemplateOptions;
    /** The email plugin's options; emailHTML() from @novaprose/pro/email uses them too. */
    email?: EmailOptions;
    a11ychecker?: A11yCheckerOptions;
    spellchecker?: SpellCheckerOptions;
    linkchecker?: LinkCheckerOptions;
  }
}
