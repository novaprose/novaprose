# NovaProse drive server

Folders and files for the editor's `drive` plugin (Nova Drive): people upload images and documents,
sort them into folders, find them and insert them into the text. Files live on a disk you control;
the server doesn't know your users — your backend gives each one a signed token.

## Run

```bash
# Development: no tokens, one folder "dev". Never in production.
node src/server.mjs --dev

# Production
NOVA_DRIVE_SECRET=… NOVA_DRIVE_PUBLIC_URL=https://files.example.com node src/server.mjs

# Docker
docker build -t novaprose-drive apps/drive-server
docker run -p 1235:1235 -e NOVA_DRIVE_SECRET=… -e NOVA_DRIVE_PUBLIC_URL=https://files.example.com \
  -v novaprose-drive:/data novaprose-drive
```

| Variable                 | Meaning                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| `PORT`                   | the port, 1235 by default                                                |
| `NOVA_DRIVE_SECRET`      | the HS256 secret your backend signs tokens with (required in production) |
| `NOVA_DRIVE_DIR`         | where files are kept, `./data/files` by default                          |
| `NOVA_DRIVE_PUBLIC_URL`  | the address files are served from; by default the request's own host     |
| `NOVA_DRIVE_ORIGINS`     | the sites allowed to call the API, comma-separated; empty: any           |
| `NOVA_DRIVE_MAX_FILE_MB` | the largest file, 25 by default                                          |
| `NOVA_DRIVE_QUOTA_MB`    | the space one root may take, 1024 by default                             |
| `NOVA_DRIVE_DEV=1`       | development mode (same as `--dev`)                                       |

Put it behind HTTPS (a reverse proxy or a load balancer) and back up the data folder.

## Tokens

Your backend signs a short-lived JWT (HS256) for the signed-in user:

```js
import { SignJWT } from 'jose';

const token = await new SignJWT({ sub: user.id, root: team.driveId, role: 'editor' })
  .setProtectedHeader({ alg: 'HS256' })
  .setExpirationTime('1h')
  .sign(new TextEncoder().encode(process.env.NOVA_DRIVE_SECRET));
```

| Claim  | Meaning                                                                        |
| ------ | ------------------------------------------------------------------------------ |
| `sub`  | the user                                                                       |
| `root` | the folder the token opens: a team's or a person's (`team-7`, `acme/users/42`) |
| `role` | `editor` (the default) or `viewer`: sees and picks files, changes nothing      |
| `exp`  | the expiry (required)                                                          |

Files are served without a token, because their addresses go into documents that anyone with the
document can read; an address contains the root. Use roots no one can guess (a random id) when the
files mustn't be found by trying names.

## Protocol

Every `/api` request carries `Authorization: Bearer <token>`. Paths start at the token's root: `/`,
`/Reports/2026`. Answers are JSON; an error is `{ "error": "…" }` with its HTTP status.

| Request                         | Does                                                          | Answer                   |
| ------------------------------- | ------------------------------------------------------------- | ------------------------ |
| `GET /api/list?path=/a`         | the folders and files of a folder                             | `{ path, items, usage }` |
| `GET /api/list?path=/a&q=text`  | the files and folders under `/a` whose names contain the text | `{ path, items, usage }` |
| `POST /api/upload?path=/a`      | a file (`multipart/form-data`, field `file`)                  | `{ item }` (201)         |
| `POST /api/folder` `{ path }`   | a new folder                                                  | `{ item }` (201)         |
| `POST /api/move` `{ from, to }` | rename or move                                                | `{ item }`               |
| `POST /api/delete` `{ paths }`  | delete; a folder goes with everything in it                   | `{ deleted }`            |
| `GET /files/<root>/<path>`      | the file itself (no token; `Range` works)                     | the file                 |

An item is `{ name, path, kind: "folder" | "file", size, type, modified, url }` (`size`, `type`
and `url` for files); `usage` is `{ used, limit }` in bytes. A name that is taken gets a number
(`chart (2).png`); nothing is ever overwritten.

The editor speaks this protocol out of the box, and the same few calls are easy to serve from your
own backend: the `drive` plugin also takes your functions instead of an address.

## What it refuses

- **Paths outside the root**: `..`, backslashes, NUL, hidden names (a leading dot), names longer than
  200 characters, deeper than 32 folders.
- **Types not on the list**: images (PNG, JPEG, GIF, WebP, AVIF, BMP, SVG), PDF, text and CSV,
  Markdown, RTF, Word, Excel, PowerPoint, OpenDocument, MP4, WebM, MOV, MP3, WAV, OGG, M4A, ZIP. No HTML,
  scripts or programs — also not by renaming.
- **Running anything**: files are served with `X-Content-Type-Options: nosniff` and a sandboxing
  Content-Security-Policy; only images, video, sound and PDF open in place, the rest (SVG included)
  downloads.
- **Too much**: a file over `NOVA_DRIVE_MAX_FILE_MB` (413), a root over `NOVA_DRIVE_QUOTA_MB` (507).
- **Wrong tokens**: a missing, forged or expired token (401), one without a root (403); a viewer
  can't change anything (403).
