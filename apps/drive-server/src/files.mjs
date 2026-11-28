// What the drive accepts and how it serves it: names and paths that stay inside their root, an
// allowlist of file types, and headers under which a file can't run anything in a browser.

export const MAX_NAME = 200;
export const MAX_DEPTH = 32;

/**
 * Whether a file or folder name is allowed: not empty, no path separators or characters some file
 * systems refuse, no control characters, not hidden (a leading dot), no dot or space at the end.
 */
export function validName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= MAX_NAME &&
    !name.startsWith('.') &&
    !/[.\s]$/.test(name) &&
    !/^\s/.test(name) &&
    // eslint-disable-next-line no-control-regex
    !/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(name)
  );
}

/** A path from a client ('/a/b', 'a/b', '/' or '') → its names, or null when it isn't allowed. */
export function parsePath(path) {
  if (typeof path !== 'string' || path.length > 4096) return null;
  const parts = path.split('/').filter((part) => part !== '');
  if (parts.length > MAX_DEPTH || !parts.every(validName)) return null;
  return parts;
}

/** The names → the path the client sees: '/a/b', '/' for the root. */
export const joinPath = (parts) => `/${parts.join('/')}`;

/** Types by extension. Anything else (HTML, scripts, programs) can't be uploaded. */
export const TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  rtf: 'application/rtf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  zip: 'application/zip',
};

/** The type of a file name, or null when the drive doesn't take such files. */
export function typeOf(name) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name);
  return (match && TYPES[match[1].toLowerCase()]) || null;
}

/** Shown in place (images, video, sound, PDF); anything else downloads. */
const INLINE = /^(?:image\/(?!svg)|video\/|audio\/|application\/pdf$)/;

/**
 * Headers for serving a file. nosniff and a sandboxing CSP: nothing in a file runs as a page of this
 * origin (an SVG's script, an HTML document disguised as text). Other sites may embed it (CORP, CORS).
 */
export function fileHeaders(name, type, size) {
  const disposition = INLINE.test(type) ? 'inline' : 'attachment';
  return {
    'Content-Type': type,
    'Content-Length': String(size),
    'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300',
  };
}

/** "Report.pdf" taken → "Report (2).pdf", "Report (3).pdf"… */
export function numbered(name, n) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}
