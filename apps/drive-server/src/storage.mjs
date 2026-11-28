// Files on a disk: one folder per root (what a token gives access to), the root's folders and files
// inside it. Every path is checked twice: names are valid (files.mjs) and the joined path stays inside
// the data folder. Symbolic links are neither listed nor followed.
import { createReadStream } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { joinPath, numbered, typeOf } from './files.mjs';

/** An error with the HTTP status it answers with. */
export class DriveError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** How many results a search returns at most, and how many entries it looks at. */
const SEARCH_LIMIT = 200;
const SEARCH_SCAN = 20_000;

export function diskStorage(dir) {
  const base = resolve(dir);

  /** The absolute path of names inside a root; never outside the data folder. */
  const full = (root, parts) => {
    const path = resolve(base, ...root, ...parts);
    if (path !== base && !path.startsWith(base + sep)) throw new DriveError(400, 'Bad path');
    return path;
  };

  const item = (root, parts, stats, fileUrl) => {
    const name = parts.at(-1) ?? '';
    const folder = stats.isDirectory();
    return {
      name,
      path: joinPath(parts),
      kind: folder ? 'folder' : 'file',
      ...(folder ? {} : { size: stats.size, type: typeOf(name), url: fileUrl(root, parts) }),
      modified: stats.mtime.toISOString(),
    };
  };

  async function entries(root, parts) {
    const path = full(root, parts);
    let names;
    try {
      names = await readdir(path, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      if (error.code === 'ENOTDIR') throw new DriveError(400, 'Not a folder');
      throw error;
    }
    return names.filter((entry) => entry.isDirectory() || entry.isFile());
  }

  return {
    /** The folder's folders (first) and files, each sorted by name. A missing root is empty. */
    async list(root, parts, fileUrl) {
      const items = [];
      for (const entry of await entries(root, parts)) {
        const childParts = [...parts, entry.name];
        items.push(item(root, childParts, await stat(full(root, childParts)), fileUrl));
      }
      return items.sort(
        (a, b) =>
          (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) ||
          a.name.localeCompare(b.name),
      );
    },

    /** Files and folders under a folder whose names contain the text (any case). */
    async search(root, parts, query, fileUrl) {
      const needle = query.toLocaleLowerCase();
      const found = [];
      let scanned = 0;
      const walk = async (at) => {
        for (const entry of await entries(root, at)) {
          if (found.length >= SEARCH_LIMIT || ++scanned > SEARCH_SCAN) return;
          const childParts = [...at, entry.name];
          if (entry.name.toLocaleLowerCase().includes(needle)) {
            found.push(item(root, childParts, await stat(full(root, childParts)), fileUrl));
          }
          if (entry.isDirectory()) await walk(childParts);
        }
      };
      await walk(parts);
      return found;
    },

    /**
     * A new file in a folder (created when missing). A taken name gets a number: "a (2).png". The
     * file is opened with "wx", so two uploads at once can't overwrite each other.
     */
    async save(root, folder, name, data, fileUrl) {
      await mkdir(full(root, folder), { recursive: true });
      for (let n = 1; n <= 1000; n++) {
        const candidate = n === 1 ? name : numbered(name, n);
        const parts = [...folder, candidate];
        let handle;
        try {
          handle = await open(full(root, parts), 'wx');
        } catch (error) {
          if (error.code === 'EEXIST') continue;
          throw error;
        }
        try {
          await handle.writeFile(data);
        } finally {
          await handle.close();
        }
        return item(root, parts, await stat(full(root, parts)), fileUrl);
      }
      throw new DriveError(409, 'Too many files with this name');
    },

    async createFolder(root, parts, fileUrl) {
      if (!parts.length) throw new DriveError(400, 'Bad path');
      await mkdir(full(root, parts.slice(0, -1)), { recursive: true });
      try {
        await mkdir(full(root, parts));
      } catch (error) {
        if (error.code === 'EEXIST') throw new DriveError(409, 'Already exists');
        throw error;
      }
      return item(root, parts, await stat(full(root, parts)), fileUrl);
    },

    /** Renames or moves; never over something that exists, never a folder into itself. */
    async move(root, from, to, fileUrl) {
      if (!from.length || !to.length) throw new DriveError(400, 'Bad path');
      const source = full(root, from);
      const target = full(root, to);
      if (target === source || target.startsWith(source + sep)) {
        throw new DriveError(400, 'A folder cannot go inside itself');
      }
      const stats = await lstat(source).catch(() => null);
      if (!stats || stats.isSymbolicLink()) throw new DriveError(404, 'Not found');
      if (stats.isFile() && !typeOf(to.at(-1))) {
        throw new DriveError(415, 'This type of file is not allowed');
      }
      if (await lstat(target).catch(() => null)) throw new DriveError(409, 'Already exists');
      await mkdir(full(root, to.slice(0, -1)), { recursive: true });
      await rename(source, target);
      return item(root, to, await stat(target), fileUrl);
    },

    async remove(root, parts) {
      if (!parts.length) throw new DriveError(400, 'The root cannot be deleted');
      const path = full(root, parts);
      const stats = await lstat(path).catch(() => null);
      if (!stats) return false;
      await rm(path, { recursive: true, force: true });
      return true;
    },

    /** The bytes a root takes (for the quota). */
    async usage(root) {
      let total = 0;
      const walk = async (at) => {
        for (const entry of await entries(root, at)) {
          const childParts = [...at, entry.name];
          if (entry.isDirectory()) await walk(childParts);
          else total += (await stat(full(root, childParts))).size;
        }
      };
      await walk([]);
      return total;
    },

    /** A file to serve: its size, and a stream of all of it or a range. Null when there is none. */
    async read(root, parts) {
      const path = full(root, parts);
      const stats = await lstat(path).catch(() => null);
      if (!stats?.isFile()) return null;
      return {
        size: stats.size,
        modified: stats.mtime,
        stream: (range) => createReadStream(path, range ?? {}),
      };
    },

    base,
  };
}
