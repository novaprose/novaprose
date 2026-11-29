/**
 * NovaProse Pro for a <script> tag, without a build step. It loads after a NovaProse script
 * (novaprose.global.js of the web component, or the TinyMCE drop-in) and uses that script's core,
 * plugin kit and ProseMirror: its plugins register into the core already on the page, by name. Its
 * own lazy parts load from next to it. The global object `NovaProsePro` holds Pro's functions
 * (getComments, listSuggestions, pageLayout, checkLicense…).
 *
 * ```html
 * <script src="https://cdn.jsdelivr.net/npm/@novaprose/web-component/dist/novaprose.global.js"></script>
 * <script src="https://cdn.jsdelivr.net/npm/@novaprose/pro/dist/novaprose-pro.global.js"></script>
 * <novaprose-editor plugins="comments suggestions" license-key="NP1.…"></novaprose-editor>
 * ```
 */
export * from './index';
