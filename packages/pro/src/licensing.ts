import type { Editor, NovaPlugin } from '@novaprose/core';
import { h, pickLabels } from '@novaprose/core/plugin-kit';
import { checkLicense, type LicenseStatus } from './license';

/**
 * The license check of an editor with Pro plugins. It runs once per editor, when the first Pro
 * plugin is set up, offline (the key is checked in the browser). Without a valid key on an address
 * that isn't a development one, everything keeps working: the editor shows a small "Unlicensed"
 * link to the pricing page, and the console says why.
 */

export const LABELS = {
  en: {
    unlicensed: 'Unlicensed NovaProse Pro',
    unlicensedTitle: 'This editor uses NovaProse Pro without a license key for this address',
  },
};

const PRICING = 'https://novaprose.com/pricing/';

const CSS = `
.nova-pro-badge { position: absolute; right: 6px; bottom: 6px; z-index: 2; padding: 2px 8px;
  border: 1px solid var(--nova-control-border); border-radius: 999px; background: var(--nova-bg);
  color: var(--nova-muted); font: 12px/1.5 var(--nova-font);
  text-decoration: none; }
.nova-pro-badge:hover { color: var(--nova-fg); text-decoration: underline; }
.nova-pro-badge:focus-visible { outline: 2px solid var(--nova-focus); outline-offset: 2px; }
.nova-statusbar .nova-pro-badge { position: static; margin-inline-start: 8px; }
@media (forced-colors: active) { .nova-pro-badge { border-color: LinkText; color: LinkText; } }
`;

/** Why the key didn't pass, for the console. */
function reasonText(status: LicenseStatus, hostname: string): string {
  switch (status.reason) {
    case 'missing':
      return 'no license key (the licenseKey option)';
    case 'malformed':
      return 'the license key is not a NovaProse key';
    case 'signature':
      return 'the license key is not signed by NovaProse';
    case 'domain':
      return `the license key is not for this address (${hostname})`;
    case 'expired':
      return `this version came out after the key's updates ended (${status.payload?.updatesUntil}); a version released before then works with it`;
    default:
      return 'the license key did not pass';
  }
}

let warned = false;
const checked = new WeakSet<Editor>();

/** The badge, in the status bar when there is one, else in the corner of the editor. */
function showBadge(editor: Editor): void {
  if (!editor.root.isConnected || editor.root.querySelector('.nova-pro-badge')) return;
  editor.ui.addStyles('nova-pro', CSS);
  const labels = pickLabels(editor, 'pro', LABELS);
  const badge = h(
    'a',
    {
      className: 'nova-pro-badge',
      href: PRICING,
      target: '_blank',
      rel: 'noopener',
      title: labels.unlicensedTitle,
    },
    labels.unlicensed,
  );
  const statusbar = editor.root.querySelector('.nova-statusbar');
  if (!statusbar) return void editor.root.append(badge);
  // Before the resize handle, which stays in the corner.
  const handle = statusbar.querySelector(':scope > .nova-resize-handle');
  statusbar.insertBefore(badge, handle);
}

/** The editor's address: where the license key has to be valid. */
function hostnameOf(editor: Editor): string {
  return editor.root.ownerDocument.defaultView?.location.hostname ?? '';
}

/** Checks the editor's license key (the options are for tests: another address or signing key). */
export async function checkEditor(
  editor: Editor,
  options: { hostname?: string; publicKey?: string } = {},
): Promise<LicenseStatus> {
  checked.add(editor);
  const hostname = options.hostname ?? hostnameOf(editor);
  const status = await checkLicense(editor.options.licenseKey, hostname, {
    publicKey: options.publicKey,
  });
  if (status.valid) return status;
  if (!warned) {
    warned = true;
    console.warn(
      `[nova] NovaProse Pro: ${reasonText(status, hostname)}. The Pro plugins keep working and the editor shows "Unlicensed". Keys: ${PRICING}`,
    );
  }
  showBadge(editor);
  return status;
}

/** A Pro plugin whose setup also starts the editor's license check (once per editor). */
export function licensed(plugin: NovaPlugin): NovaPlugin {
  const setup = plugin.setup;
  return {
    ...plugin,
    setup(editor) {
      if (!checked.has(editor)) void checkEditor(editor);
      return setup?.(editor);
    },
  };
}

/** The same for a lazy plugin: the check starts when its module has loaded and it is set up. */
export function licensedLoader(
  load: () => Promise<{ default: NovaPlugin }>,
): () => Promise<NovaPlugin> {
  return () => load().then((module) => licensed(module.default));
}
