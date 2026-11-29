import type { PageBandParts, PageLayout } from './pagelayout';

/**
 * The page rules of page mode for printing and PDF files: the sheet's size and margins in @page, the
 * header and footer as CSS page margin boxes (printed by Chromium and by headless Chrome into PDF
 * files). The pagelayout plugin offers them to printing (`printPage` of the editor's services).
 */

/**
 * Text as a CSS string. Quotes, backslashes and angle brackets become escapes, so the text can't end the
 * string or the <style> it sits in (the print document also goes to a server as HTML for PDF files).
 */
function cssString(text: string): string {
  const escaped = text
    .replace(/[\\"<>]/g, (ch) => `\\${ch.charCodeAt(0).toString(16)} `)
    .replace(/[\n\r\f]/g, ' ');
  return `"${escaped}"`;
}

/** A header or footer part → the CSS `content` value: text in quotes, {page} and {pages} as page counters. */
export function marginBoxContent(template: string): string {
  const parts = template.split(/(\{pages?\})/).filter((part) => part !== '');
  const tokens = parts.map((part) =>
    part === '{page}' ? 'counter(page)' : part === '{pages}' ? 'counter(pages)' : cssString(part),
  );
  return tokens.join(' ') || '""';
}

const SIDES = ['left', 'center', 'right'] as const;
/** Header and footer text: small, grey, in the system font, as in the editor's page view. */
const BAND_STYLE = "font: 9pt/1.3 system-ui, -apple-system, 'Segoe UI', sans-serif; color: #444;";

/** CSS page margin boxes (@top-left … @bottom-right) for the header and footer. */
function marginBoxes(band: PageBandParts | null, edge: 'top' | 'bottom'): string {
  if (!band) return '';
  return SIDES.filter((side) => band[side])
    .map((side) => `@${edge}-${side} { content: ${marginBoxContent(band[side])}; ${BAND_STYLE} }`)
    .join(' ');
}

/** The @page rules of a sheet: size, margins, header and footer; a title page without them. */
export function pagePrintCss(layout: PageLayout): string {
  const { margins } = layout;
  const page = `size: ${layout.width}mm ${layout.height}mm; margin: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;`;
  const bands =
    `${marginBoxes(layout.header, 'top')} ${marginBoxes(layout.footer, 'bottom')}`.trim();
  const titlePage =
    bands && layout.differentFirstPage
      ? `@page :first { ${(['top', 'bottom'] as const)
          .flatMap((edge) => SIDES.map((side) => `@${edge}-${side} { content: none; }`))
          .join(' ')} }`
      : '';
  return `@page { ${page}${bands ? ` ${bands}` : ''} }${titlePage ? `\n${titlePage}` : ''}`;
}
