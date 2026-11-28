// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanName, createDriveServer } from '../src/server.mjs';
import { parsePath, typeOf, validName } from '../src/files.mjs';

/** The drive server over real HTTP: a folder's life, serving files safely, tokens, limits, CORS. */

const SECRET = 'test-secret-that-is-long-enough-for-hs256';
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// 1×1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function start(options: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'novaprose-drive-'));
  const server = createDriveServer({ secret: SECRET, dir, ...options });
  const { port } = await server.listen(0, '127.0.0.1');
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => server.close());
  return { url: `http://127.0.0.1:${port}`, dir };
}

function token(claims: Record<string, unknown>, expiresIn: string | number = '1h') {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(SECRET));
}

function client(url: string, tokenValue: string | null) {
  const auth: Record<string, string> = tokenValue ? { authorization: `Bearer ${tokenValue}` } : {};
  return {
    list: (path = '/', q?: string) =>
      fetch(
        `${url}/api/list?path=${encodeURIComponent(path)}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
        {
          headers: auth,
        },
      ),
    upload: (
      path: string,
      name: string,
      data: Uint8Array | string,
      type = 'application/octet-stream',
    ) => {
      const form = new FormData();
      form.append('file', new Blob([data], { type }), name);
      return fetch(`${url}/api/upload?path=${encodeURIComponent(path)}`, {
        method: 'POST',
        headers: auth,
        body: form,
      });
    },
    post: (route: string, body: unknown) =>
      fetch(`${url}/api/${route}`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}

const json = async (response: Response) => ({
  status: response.status,
  body: await response.json(),
});

describe('names, paths and types', () => {
  it('names stay names; paths stay inside their root', () => {
    expect(['report.pdf', '報告 2026.docx', 'a (2).png'].every(validName)).toBe(true);
    for (const bad of [
      '',
      '.env',
      '..',
      'a/b',
      'a\\b',
      'a:b',
      'tail.',
      'tail ',
      ' lead',
      'x\u0000y',
      'a'.repeat(201),
    ]) {
      expect(validName(bad), bad).toBe(false);
    }
    expect(parsePath('/a/b')).toEqual(['a', 'b']);
    expect(parsePath('')).toEqual([]);
    expect(parsePath('/a/../b')).toBeNull();
    expect(parsePath('/'.concat('a/'.repeat(40)))).toBeNull();
    expect(cleanName('../../etc/passwd.png')).toBe('-..-etc-passwd.png');
    expect(cleanName('  my: photo?.jpg. ')).toBe('my- photo-.jpg');
    expect(cleanName('...')).toBeNull();
    expect([typeOf('a.PNG'), typeOf('a.html'), typeOf('a'), typeOf('a.exe')]).toEqual([
      'image/png',
      null,
      null,
      null,
    ]);
  });
});

describe('a folder in use', () => {
  it('upload, list, a new folder, move, search, delete', async () => {
    const { url } = await start();
    const api = client(url, await token({ sub: 'u1', root: 'team-7' }));
    const uploaded = await json(await api.upload('/', 'chart.png', PNG, 'image/png'));
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.item).toMatchObject({
      name: 'chart.png',
      path: '/chart.png',
      kind: 'file',
      size: PNG.length,
      type: 'image/png',
      url: `${url}/files/team-7/chart.png`,
    });
    // A name taken: a number, never an overwrite.
    expect((await json(await api.upload('/', 'chart.png', PNG))).body.item.name).toBe(
      'chart (2).png',
    );

    expect((await json(await api.post('folder', { path: '/Reports/2026' }))).status).toBe(201);
    expect((await json(await api.post('folder', { path: '/Reports/2026' }))).status).toBe(409);
    const moved = await json(
      await api.post('move', { from: '/chart.png', to: '/Reports/2026/q4.png' }),
    );
    expect(moved.body.item).toMatchObject({
      path: '/Reports/2026/q4.png',
      url: `${url}/files/team-7/Reports/2026/q4.png`,
    });

    const root = await json(await api.list('/'));
    expect(
      root.body.items.map((item: { name: string; kind: string }) => [item.kind, item.name]),
    ).toEqual([
      ['folder', 'Reports'],
      ['file', 'chart (2).png'],
    ]);
    expect(root.body.usage).toEqual({ used: PNG.length * 2, limit: 1024 * 1024 * 1024 });

    const found = await json(await api.list('/', 'Q4'));
    expect(found.body.items.map((item: { path: string }) => item.path)).toEqual([
      '/Reports/2026/q4.png',
    ]);

    expect((await json(await api.post('delete', { paths: ['/Reports'] }))).body).toEqual({
      deleted: 1,
    });
    expect((await json(await api.list('/Reports'))).body.items).toEqual([]);
    expect((await json(await api.post('delete', { paths: ['/'] }))).status).toBe(400);
  });

  it('moving: never over a file, never a folder into itself, never to a type not allowed', async () => {
    const { url } = await start();
    const api = client(url, await token({ root: 'r' }));
    await api.upload('/', 'a.png', PNG);
    await api.upload('/', 'b.png', PNG);
    await api.post('folder', { path: '/F' });
    expect((await api.post('move', { from: '/a.png', to: '/b.png' })).status).toBe(409);
    expect((await api.post('move', { from: '/F', to: '/F/inner' })).status).toBe(400);
    expect((await api.post('move', { from: '/a.png', to: '/a.html' })).status).toBe(415);
    expect((await api.post('move', { from: '/a.png', to: '/../a.png' })).status).toBe(400);
    expect((await api.post('move', { from: '/none.png', to: '/x.png' })).status).toBe(404);
  });
});

describe('serving files', () => {
  it('without a token, under headers that let nothing run', async () => {
    const { url } = await start();
    const api = client(url, await token({ root: 'r' }));
    const png = (await json(await api.upload('/', 'a.png', PNG))).body.item;
    const image = await fetch(png.url);
    expect(image.status).toBe(200);
    expect(Buffer.from(await image.arrayBuffer()).equals(PNG)).toBe(true);
    expect(Object.fromEntries(image.headers)).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'content-disposition': "inline; filename*=UTF-8''a.png",
      'access-control-allow-origin': '*',
    });
    // An SVG with a script inside: downloaded when opened, and sandboxed anyway.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const svgItem = (await json(await api.upload('/', 'x.svg', svg))).body.item;
    const served = await fetch(svgItem.url);
    expect(served.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(served.headers.get('content-security-policy')).toContain('sandbox');
    // A document downloads.
    const doc = (await json(await api.upload('/', 'notes.txt', 'hello'))).body.item;
    expect((await fetch(doc.url)).headers.get('content-disposition')).toMatch(/^attachment/);
    // Whatever isn't a stored file of an allowed type is 404.
    for (const path of [
      '/files/r/missing.png',
      '/files/r/../../etc/passwd',
      '/files/r/a.html',
      '/files/a.png',
    ]) {
      expect((await fetch(`${url}${path}`)).status, path).toBe(404);
    }
  });

  it('ranges (video seeks with them) and HEAD', async () => {
    const { url } = await start();
    const api = client(url, await token({ root: 'r' }));
    const item = (await json(await api.upload('/', 'clip.mp4', '0123456789'))).body.item;
    const part = await fetch(item.url, { headers: { range: 'bytes=2-5' } });
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([
      206,
      'bytes 2-5/10',
      '2345',
    ]);
    const tail = await fetch(item.url, { headers: { range: 'bytes=-3' } });
    expect(await tail.text()).toBe('789');
    expect((await fetch(item.url, { headers: { range: 'bytes=20-30' } })).status).toBe(416);
    const head = await fetch(item.url, { method: 'HEAD' });
    expect([head.status, head.headers.get('content-length'), await head.text()]).toEqual([
      200,
      '10',
      '',
    ]);
  });
});

describe('tokens and rights', () => {
  it('no token, a bad one, an expired one, one without a root', async () => {
    const { url } = await start();
    expect((await client(url, null).list()).status).toBe(401);
    expect((await client(url, 'not-a-jwt').list()).status).toBe(401);
    const forged = await new SignJWT({ root: 'r' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('another-secret-that-is-long-enough'));
    expect((await client(url, forged).list()).status).toBe(401);
    expect(
      (await client(url, await token({ root: 'r' }, Math.floor(Date.now() / 1000) - 10)).list())
        .status,
    ).toBe(401);
    expect((await client(url, await token({ sub: 'u' })).list()).status).toBe(403);
    expect((await client(url, await token({ root: '../other' })).list()).status).toBe(403);
  });

  it('a viewer lists but changes nothing; one root never sees another', async () => {
    const { url } = await start();
    const editor = client(url, await token({ root: 'acme/a' }));
    await editor.upload('/', 'secret.pdf', '%PDF-1.4');
    const viewer = client(url, await token({ root: 'acme/a', role: 'viewer' }));
    expect((await json(await viewer.list())).body.items).toHaveLength(1);
    expect((await viewer.upload('/', 'x.png', PNG)).status).toBe(403);
    expect((await viewer.post('delete', { paths: ['/secret.pdf'] })).status).toBe(403);
    const other = client(url, await token({ root: 'acme/b' }));
    expect((await json(await other.list())).body.items).toEqual([]);
    expect((await json(await other.list('/', 'secret'))).body.items).toEqual([]);
  });

  it('development mode: no token, one root', async () => {
    const { url } = await start({ secret: undefined, dev: true });
    const api = client(url, null);
    expect((await json(await api.upload('/', 'a.png', PNG))).body.item.url).toBe(
      `${url}/files/dev/a.png`,
    );
    expect(() => createDriveServer({ dir: '.' })).toThrow(/secret/);
  });
});

describe('limits', () => {
  it('a file too large, the space used up, a type not allowed, a bad request', async () => {
    const { url } = await start({ maxFileSize: 1000, quota: 1500 });
    const api = client(url, await token({ root: 'r' }));
    expect((await api.upload('/', 'big.png', new Uint8Array(5000))).status).toBe(413);
    expect((await api.upload('/', 'a.png', new Uint8Array(900))).status).toBe(201);
    expect((await api.upload('/', 'b.png', new Uint8Array(900))).status).toBe(507);
    expect((await api.upload('/', 'page.html', '<script>')).status).toBe(415);
    expect((await api.upload('/', '...', PNG)).status).toBe(400);
    const notForm = await fetch(`${url}/api/upload?path=/`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await token({ root: 'r' })}`,
        'content-type': 'text/plain',
      },
      body: 'x',
    });
    expect(notForm.status).toBe(400);
    expect((await api.post('folder', 'not an object')).status).toBe(400);
    expect(
      (
        await fetch(`${url}/api/nothing`, {
          headers: { authorization: `Bearer ${await token({ root: 'r' })}` },
        })
      ).status,
    ).toBe(404);
  });

  it('a file lying in the data folder itself is not served: a file is always inside a root', async () => {
    const { url, dir } = await start();
    writeFileSync(join(dir, 'stray.png'), PNG);
    expect((await fetch(`${url}/files/stray.png`)).status).toBe(404);
  });

  it('raw paths that climb out (fetch would tidy them up first) get nothing', async () => {
    const { url, dir } = await start();
    writeFileSync(join(dir, '..', 'outside-drive.png'), PNG);
    cleanups.push(() => rmSync(join(dir, '..', 'outside-drive.png'), { force: true }));
    const { port } = new URL(url);
    const raw = (path: string) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
      });
    // The same way of asking serves a file that is inside: the 404s below are the checks at work.
    await client(url, await token({ root: 'r' })).upload('/', 'inside.png', PNG);
    expect(await raw('/files/r/inside.png')).toBe(200);
    for (const path of [
      '/files/r/../../outside-drive.png',
      '/files/r/%2e%2e/%2e%2e/outside-drive.png',
      '/files/r/..%2F..%2Foutside-drive.png',
      '/files/r/%5c..%5c..%5coutside-drive.png',
      '/files/r/%00.png',
      '/files/r/%E0%A4%A.png',
    ]) {
      expect(await raw(path), path).toBe(404);
    }
  });
});

describe('CORS', () => {
  it('only the listed sites, with a preflight', async () => {
    const { url } = await start({ origins: ['https://app.example.com'] });
    const preflight = await fetch(`${url}/api/list`, {
      method: 'OPTIONS',
      headers: { origin: 'https://app.example.com', 'access-control-request-method': 'POST' },
    });
    expect([preflight.status, preflight.headers.get('access-control-allow-origin')]).toEqual([
      204,
      'https://app.example.com',
    ]);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
    const other = await fetch(`${url}/health`, { headers: { origin: 'https://evil.example' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
