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
}

const provided = new WeakMap<Editor, EditorServices>();

/** A plugin's offer (replacing its earlier one); `undefined` withdraws it. */
export function provideServices(editor: Editor, services: EditorServices | undefined): void {
  if (services) provided.set(editor, { ...provided.get(editor), ...services });
  else provided.delete(editor);
}

/** uploadImage from the options, or the one a plugin offers. */
export function uploadImageOf(editor: Editor): UploadImageHandler | undefined {
  return editor.options.uploadImage ?? provided.get(editor)?.uploadImage;
}

/** filePicker from the options, or the one a plugin offers. */
export function filePickerOf(editor: Editor): FilePicker | undefined {
  return editor.options.filePicker ?? provided.get(editor)?.filePicker;
}
