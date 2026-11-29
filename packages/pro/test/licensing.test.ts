// @vitest-environment-options {"url":"https://app.example.com/editor"}
import { webcrypto } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor, type EditorOptions } from '@novaprose/core';
import '../src/register';
import { checkEditor } from '../src/licensing';

/**
 * The license check of an editor with Pro plugins, on a production address (this file's page is
 * https://app.example.com): without a valid key everything works and a small "Unlicensed" link
 * shows; with one, nothing shows.
 */

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mount(options: Partial<EditorOptions> = {}): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = createEditor({ element, ...options });
  editors.push(editor);
  return editor;
}

const badges = (e: Editor) => [...e.root.querySelectorAll<HTMLAnchorElement>('.nova-pro-badge')];

let publicKey = '';
let sign: (payload: unknown) => Promise<string>;
const b64url = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

beforeAll(async () => {
  if (!globalThis.crypto?.subtle)
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  const pair = (await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  publicKey = b64url(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey)));
  sign = async (payload) => {
    const body = `NP1.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
    const signature = new Uint8Array(
      await webcrypto.subtle.sign(
        { name: 'Ed25519' },
        pair.privateKey,
        new TextEncoder().encode(body),
      ),
    );
    return `${body}.${b64url(signature)}`;
  };
});

const payload = (domains: string[]) => ({
  v: 1,
  id: 'lic_test',
  customer: 'Example Ltd',
  plan: 'pro',
  domains,
  updatesUntil: '2099-12-31',
});

describe('an editor with Pro plugins on a production address', () => {
  it('no key: the editor works, one "Unlicensed" link to the prices, the console says why once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = mount({ content: '<p>Hi</p>', plugins: ['comments', 'mergetags', 'template'] });
    await e.ready;
    await vi.waitFor(() => expect(badges(e)).toHaveLength(1));
    const [badge] = badges(e);
    expect(badge!.textContent).toBe('Unlicensed NovaProse Pro');
    expect(badge!.href).toBe('https://novaprose.com/pricing/');
    expect(badge!.rel).toBe('noopener');
    expect(badge!.title).toContain('without a license key');
    // In the status bar (before the resize handle, which keeps the corner), not in the text.
    expect(badge!.closest('.nova-statusbar')).not.toBeNull();
    const handle = e.root.querySelector('.nova-statusbar > .nova-resize-handle');
    if (handle) expect(badge!.nextElementSibling).toBe(handle);
    expect(e.getHTML()).toBe('<p>Hi</p>');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('no license key (the licenseKey option)');
    // A second editor: its own link, no second warning.
    const second = mount({ plugins: ['comments'] });
    await vi.waitFor(() => expect(badges(second)).toHaveLength(1));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('without a status bar the link sits in the corner of the editor', async () => {
    const e = mount({ plugins: ['comments'], statusbar: false });
    await vi.waitFor(() => expect(badges(e)).toHaveLength(1));
    expect(badges(e)[0]!.parentElement).toBe(e.root);
  });

  it('a key for another address, or signed by someone else: the link stays, the reason is told', async () => {
    const other = mount({ licenseKey: await sign(payload(['other.example.com'])) });
    expect((await checkEditor(other, { publicKey })).reason).toBe('domain');
    expect(badges(other)).toHaveLength(1);
    const forged = mount({ licenseKey: await sign(payload(['app.example.com'])) });
    expect((await checkEditor(forged)).reason).toBe('signature');
    expect(badges(forged)).toHaveLength(1);
  });

  it('a good key for this address: nothing shows', async () => {
    const e = mount({ licenseKey: await sign(payload(['*.example.com'])) });
    expect(await checkEditor(e, { publicKey })).toMatchObject({ valid: true, reason: 'licensed' });
    expect(badges(e)).toHaveLength(0);
  });

  it('a development address needs no key', async () => {
    const e = mount();
    expect(await checkEditor(e, { hostname: 'localhost' })).toEqual({
      valid: true,
      reason: 'development',
    });
    expect(badges(e)).toHaveLength(0);
  });
});
