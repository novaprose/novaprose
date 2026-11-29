import type { Editor } from './editor';
import type { UploadImageHandler } from './image';
import type { FilePicker } from './ui/file-picker';

/**
 * What a plugin offers when the options don't say: the drive plugin uploads images into its folder
 * and is the file picker of the link, image and video dialogs. The options always come first.
 */
export interface EditorServices {
  uploadImage?: UploadImageHandler;
  filePicker?: FilePicker;
  /**
   * The page rules of a printed copy and of PDF files (`@page`: the sheet, margins, headers and
   * footers), read when printing starts: the pagelayout plugin offers its page. Without it, the
   * browser's sheet with 20 mm margins.
   */
  printPage?: () => string;
  /**
   * The content with its styles put inline, as email clients need: the email plugin (NovaProse Pro)
   * offers it, the compatibility layer's inlinecss plugin reads it. `document: false` gives the
   * content without a whole page around it.
   */
  emailHTML?: (options?: { document?: boolean }) => Promise<string>;
}

const provided = new WeakMap<Editor, EditorServices>();

/**
 * A plugin's offer, merged with the other plugins' offers: a key replaces the earlier offer of the
 * same service, a key set to `undefined` withdraws it. `undefined` alone withdraws every offer.
 */
export function provideServices(editor: Editor, services: EditorServices | undefined): void {
  if (services) provided.set(editor, { ...provided.get(editor), ...services });
  else provided.delete(editor);
}

/** What the plugins offer this editor (the options are not applied here). */
export function servicesOf(editor: Editor): Readonly<EditorServices> {
  return provided.get(editor) ?? {};
}

/** uploadImage from the options, or the one a plugin offers. */
export function uploadImageOf(editor: Editor): UploadImageHandler | undefined {
  return editor.options.uploadImage ?? provided.get(editor)?.uploadImage;
}

/** filePicker from the options, or the one a plugin offers. */
export function filePickerOf(editor: Editor): FilePicker | undefined {
  return editor.options.filePicker ?? provided.get(editor)?.filePicker;
}

/** The page rules a plugin offers for printing (pagelayout); undefined when none does. */
export function printPageOf(editor: Editor): string | undefined {
  try {
    return provided.get(editor)?.printPage?.() || undefined;
  } catch (error) {
    console.error('[nova] print: the page rules failed', error);
    return undefined;
  }
}
