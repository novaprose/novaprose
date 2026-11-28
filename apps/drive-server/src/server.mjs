// The NovaProse file server (Nova Drive): folders and files for the editor's `drive` plugin.
//
// Protocol (JSON over HTTP; every /api request has `Authorization: Bearer <JWT>`):
//   GET  /api/list?path=/a[&q=text]   a folder's content, or a search by name under it
//   POST /api/upload?path=/a          a file (multipart/form-data, field "file")
//   POST /api/folder  { path }        a new folder
//   POST /api/move    { from, to }    rename or move
//   POST /api/delete  { paths }       delete (folders with everything in them)
//   GET  /files/<root>/<path>         the file itself, without a token: its address goes into documents
//   GET  /health                      a liveness check
//
// Authorization: a JWT from your backend (HS256): the server doesn't know your users, it trusts the
// signature. Claims: sub (the user), root (the folder the token opens: "team-7", "acme/users/42"; use
// ids no one can guess, since file addresses contain it), role ("editor" by default, or "viewer":
// list only), exp (required).
//
// Environment variables:
//   PORT                     the port (1235 by default)
//   NOVA_DRIVE_SECRET        the HS256 secret for checking JWTs (required, except in development mode)
//   NOVA_DRIVE_DIR           where files are kept (./data/files by default)
//   NOVA_DRIVE_DEV=1         development mode (or --dev): no tokens, one root "dev". Never in production.
//   NOVA_DRIVE_ORIGINS       the sites allowed to call the API, comma-separated Origin values. Empty: any
//                            (the API needs a token, so no cookies are at stake).
//   NOVA_DRIVE_PUBLIC_URL    the address files are served from (https://files.example.com); by
//                            default the request's own host
//   NOVA_DRIVE_MAX_FILE_MB   the largest file (25 by default)
//   NOVA_DRIVE_QUOTA_MB      the space of one root (1024 by default)

import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { jwtVerify } from 'jose';
import { fileHeaders, joinPath, parsePath, typeOf, validName } from './files.mjs';
import { diskStorage, DriveError } from './storage.mjs';

const MB = 1024 * 1024;
const JSON_LIMIT = 64 * 1024;
/** A multipart body is the file and a little around it. */
const MULTIPART_SLACK = 64 * 1024;

/** A name from a browser made acceptable: forbidden characters become "-", edges trimmed. */
export function cleanName(name) {
  const cleaned = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')
    .slice(-200);
  return validName(cleaned) ? cleaned : null;
}

function send(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(text);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > JSON_LIMIT) throw new DriveError(413, 'Too large');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    throw new DriveError(400, 'Bad JSON');
  }
}

/** The uploaded file of a multipart request, never reading more than the limit allows. */
async function readUpload(req, limit) {
  const type = String(req.headers['content-type'] ?? '');
  if (!/^multipart\/form-data/i.test(type))
    throw new DriveError(400, 'Expected multipart/form-data');
  const length = Number(req.headers['content-length']);
  if (Number.isFinite(length) && length > limit + MULTIPART_SLACK) {
    throw new DriveError(413, 'The file is too large');
  }
  let size = 0;
  let tooLarge = false;
  const counted = Readable.toWeb(req).pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > limit + MULTIPART_SLACK) {
          tooLarge = true;
          controller.error(new DriveError(413, 'The file is too large'));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  let form;
  try {
    form = await new Request('http://drive.local/upload', {
      method: 'POST',
      headers: { 'content-type': type },
      body: counted,
      duplex: 'half',
    }).formData();
  } catch {
    throw tooLarge
      ? new DriveError(413, 'The file is too large')
      : new DriveError(400, 'Bad upload');
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new DriveError(400, 'No file');
  if (file.size > limit) throw new DriveError(413, 'The file is too large');
  return { name: file.name, data: new Uint8Array(await file.arrayBuffer()) };
}

/** "bytes=0-99" → { start, end }; null for no range; false when it can't be served. */
function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!match || (!match[1] && !match[2])) return false;
  let start;
  let end;
  if (!match[1]) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  return start <= end && start < size ? { start, end } : false;
}

export function createDriveServer({
  secret,
  dev = false,
  dir = './data/files',
  origins = [],
  publicUrl = '',
  maxFileSize = 25 * MB,
  quota = 1024 * MB,
  quiet = true,
} = {}) {
  if (!secret && !dev)
    throw new Error('A secret is required (NOVA_DRIVE_SECRET), or development mode');
  const key = secret ? new TextEncoder().encode(secret) : null;
  const storage = diskStorage(dir);
  /** Bytes each root takes, counted when needed and forgotten on every change. */
  const usageCache = new Map();
  const usage = async (root) => {
    const id = root.join('/');
    if (!usageCache.has(id)) usageCache.set(id, await storage.usage(root));
    return usageCache.get(id);
  };
  const changed = (root) => usageCache.delete(root.join('/'));

  const corsHeaders = (req) => {
    const origin = req.headers.origin;
    if (!origin) return {};
    if (origins.length && !origins.includes(origin)) return {};
    return {
      'Access-Control-Allow-Origin': origins.length ? origin : '*',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      Vary: 'Origin',
    };
  };

  async function authorize(req) {
    if (!key) return { root: ['dev'], role: 'editor', user: 'dev' };
    const match = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ''));
    if (!match) throw new DriveError(401, 'Token required');
    let payload;
    try {
      ({ payload } = await jwtVerify(match[1], key, {
        algorithms: ['HS256'],
        requiredClaims: ['exp'],
      }));
    } catch {
      throw new DriveError(401, 'Invalid token');
    }
    const root = parsePath(typeof payload.root === 'string' ? payload.root : '');
    if (!root?.length) throw new DriveError(403, 'The token gives no folder (root)');
    return {
      root,
      role: payload.role === 'viewer' ? 'viewer' : 'editor',
      user: String(payload.sub ?? ''),
    };
  }

  function pathParam(value) {
    const parts = parsePath(value ?? '/');
    if (!parts) throw new DriveError(400, 'Bad path');
    return parts;
  }

  async function serveFile(req, res, url) {
    let parts;
    try {
      parts = parsePath(
        url.pathname.slice('/files/'.length).split('/').map(decodeURIComponent).join('/'),
      );
    } catch {
      parts = null;
    }
    const type = parts && parts.length >= 2 ? typeOf(parts.at(-1)) : null;
    const file = type ? await storage.read([], parts) : null;
    if (!file) return send(res, 404, { error: 'Not found' });
    const range = parseRange(req.headers.range, file.size);
    if (range === false) {
      res.writeHead(416, { 'Content-Range': `bytes */${file.size}` });
      return res.end();
    }
    const length = range ? range.end - range.start + 1 : file.size;
    const headers = {
      ...fileHeaders(parts.at(-1), type, length),
      'Last-Modified': file.modified.toUTCString(),
      ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${file.size}` } : {}),
    };
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = file.stream(range ?? undefined);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://drive.local');
    const cors = corsHeaders(req);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    if (url.pathname === '/health') return send(res, 200, { ok: true }, cors);
    if (url.pathname.startsWith('/files/') && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveFile(req, res, url);
    }
    if (!url.pathname.startsWith('/api/')) throw new DriveError(404, 'Not found');

    const auth = await authorize(req);
    const base = publicUrl || `http://${req.headers.host ?? 'localhost'}`;
    const fileUrl = (root, parts) =>
      `${base.replace(/\/+$/, '')}/files/${[...root, ...parts].map(encodeURIComponent).join('/')}`;
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/list') {
      const parts = pathParam(url.searchParams.get('path'));
      const query = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
      const items = query
        ? await storage.search(auth.root, parts, query, fileUrl)
        : await storage.list(auth.root, parts, fileUrl);
      return send(
        res,
        200,
        { path: joinPath(parts), items, usage: { used: await usage(auth.root), limit: quota } },
        cors,
      );
    }
    if (req.method === 'POST' && auth.role !== 'editor') throw new DriveError(403, 'Read only');
    if (route === 'POST /api/upload') {
      const folder = pathParam(url.searchParams.get('path'));
      const upload = await readUpload(req, maxFileSize);
      const name = cleanName(upload.name);
      if (!name) throw new DriveError(400, 'Bad file name');
      if (!typeOf(name)) throw new DriveError(415, 'This type of file is not allowed');
      if ((await usage(auth.root)) + upload.data.byteLength > quota) {
        throw new DriveError(507, 'Out of space');
      }
      const item = await storage.save(auth.root, folder, name, upload.data, fileUrl);
      changed(auth.root);
      return send(res, 201, { item }, cors);
    }
    if (route === 'POST /api/folder') {
      const body = await readJson(req);
      const item = await storage.createFolder(auth.root, pathParam(body.path), fileUrl);
      return send(res, 201, { item }, cors);
    }
    if (route === 'POST /api/move') {
      const body = await readJson(req);
      const item = await storage.move(auth.root, pathParam(body.from), pathParam(body.to), fileUrl);
      changed(auth.root);
      return send(res, 200, { item }, cors);
    }
    if (route === 'POST /api/delete') {
      const body = await readJson(req);
      const paths = Array.isArray(body.paths) ? body.paths.slice(0, 100) : [];
      let deleted = 0;
      for (const path of paths) if (await storage.remove(auth.root, pathParam(path))) deleted++;
      changed(auth.root);
      return send(res, 200, { deleted }, cors);
    }
    throw new DriveError(404, 'Not found');
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      const status = error instanceof DriveError ? error.status : 500;
      if (status === 500 && !quiet) console.error('[drive]', error);
      if (res.headersSent) return res.destroy();
      // A request body we didn't read: the client may still be sending it.
      if (status === 413) res.setHeader('Connection', 'close');
      send(
        res,
        status,
        { error: status === 500 ? 'Server error' : error.message },
        corsHeaders(req),
      );
    });
  });

  return {
    listen: (port, host) =>
      new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () => new Promise((resolve) => server.close(() => resolve())),
    get address() {
      return server.address();
    },
    storage,
  };
}

// Run as a program: node src/server.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dev = process.env.NOVA_DRIVE_DEV === '1' || process.argv.includes('--dev');
  const port = Number(process.env.PORT ?? 1235);
  const server = createDriveServer({
    secret: process.env.NOVA_DRIVE_SECRET,
    dev,
    dir: process.env.NOVA_DRIVE_DIR ?? './data/files',
    origins: (process.env.NOVA_DRIVE_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    publicUrl: process.env.NOVA_DRIVE_PUBLIC_URL ?? '',
    maxFileSize: Number(process.env.NOVA_DRIVE_MAX_FILE_MB ?? 25) * MB,
    quota: Number(process.env.NOVA_DRIVE_QUOTA_MB ?? 1024) * MB,
    quiet: false,
  });
  await server.listen(port);
  console.log(`NovaProse drive server on http://localhost:${port}${dev ? ' (DEV: no auth)' : ''}`);
}
