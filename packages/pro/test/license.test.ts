import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkLicense, hostAllowed, isDevelopmentHost, type LicensePayload } from '../src';

/** Keys signed in the test with a key pair made for it: no secret in the repository. */
let sign: (payload: unknown) => Promise<string>;
let publicKey: string;
let otherPublicKey: string;

const b64url = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

beforeAll(async () => {
  const subtle = webcrypto.subtle;
  const pair = (await subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const other = (await subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  publicKey = b64url(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)));
  otherPublicKey = b64url(new Uint8Array(await subtle.exportKey('raw', other.publicKey)));
  sign = async (payload) => {
    const body = `NP1.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
    const signature = new Uint8Array(
      await subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(body)),
    );
    return `${body}.${b64url(signature)}`;
  };
  // The browser's crypto in jsdom: the same Web Crypto the module uses.
  if (!globalThis.crypto?.subtle)
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

const payload: LicensePayload = {
  v: 1,
  id: 'lic_1',
  customer: 'Example Ltd',
  plan: 'pro',
  domains: ['app.example.com', '*.example.org'],
  updatesUntil: '2027-12-31',
};

describe('checkLicense', () => {
  it('a good key for its address', async () => {
    const key = await sign(payload);
    const status = await checkLicense(key, 'app.example.com', {
      publicKey,
      releaseDate: '2027-06-01',
    });
    expect(status).toEqual({ valid: true, reason: 'licensed', payload });
    expect((await checkLicense(key, 'eu.example.org', { publicKey })).valid).toBe(true);
  });

  it('development addresses need no key', async () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      'app.localhost',
      'nova.test',
      'box.local',
      'x.webcontainer.io',
    ])
      expect(await checkLicense(undefined, host)).toEqual({ valid: true, reason: 'development' });
  });

  it('missing, malformed, signed by someone else, another address, a version after the updates ended', async () => {
    const key = await sign(payload);
    expect((await checkLicense('', 'app.example.com', { publicKey })).reason).toBe('missing');
    expect((await checkLicense('hello', 'app.example.com', { publicKey })).reason).toBe(
      'malformed',
    );
    expect((await checkLicense(`${key}x`, 'app.example.com', { publicKey })).reason).toBe(
      'malformed',
    );
    expect((await checkLicense(key, 'app.example.com', { publicKey: otherPublicKey })).reason).toBe(
      'signature',
    );
    expect((await checkLicense(key, 'evil.com', { publicKey })).reason).toBe('domain');
    expect((await checkLicense(key, 'example.org', { publicKey })).reason).toBe('domain');
    expect(
      (await checkLicense(key, 'app.example.com', { publicKey, releaseDate: '2028-01-01' })).reason,
    ).toBe('expired');
  });

  it('a payload changed after signing fails the signature', async () => {
    const key = await sign(payload);
    const [prefix, , signature] = key.split('.');
    const forged = b64url(
      new TextEncoder().encode(JSON.stringify({ ...payload, domains: ['evil.com'] })),
    );
    expect(
      (await checkLicense(`${prefix}.${forged}.${signature}`, 'evil.com', { publicKey })).reason,
    ).toBe('signature');
  });

  it('payloads with wrong fields are malformed, whatever they hold', async () => {
    for (const bad of [
      { ...payload, v: 2 },
      { ...payload, plan: 'free' },
      { ...payload, domains: [] },
      { ...payload, domains: 'app.example.com' },
      { ...payload, updatesUntil: 'soon' },
      { ...payload, customer: 'x'.repeat(201) },
      null,
      [1, 2],
    ])
      expect((await checkLicense(await sign(bad), 'app.example.com', { publicKey })).reason).toBe(
        'malformed',
      );
  });

  it('without the public key set, no key passes (before the first release)', async () => {
    const key = await sign(payload);
    expect((await checkLicense(key, 'app.example.com')).reason).toBe('signature');
  });
});

describe('host names', () => {
  it('a wildcard covers subdomains, not the domain itself; case and a trailing dot do not matter', () => {
    expect(hostAllowed('A.Example.ORG.', ['*.example.org'])).toBe(true);
    expect(hostAllowed('a.b.example.org', ['*.example.org'])).toBe(true);
    expect(hostAllowed('example.org', ['*.example.org'])).toBe(false);
    expect(hostAllowed('notexample.org', ['*.example.org'])).toBe(false);
    expect(hostAllowed('example.org.evil.com', ['example.org'])).toBe(false);
  });

  it('production addresses are not development ones', () => {
    for (const host of ['example.com', 'localhost.example.com', 'test.example.com', 'my-local.com'])
      expect(isDevelopmentHost(host)).toBe(false);
  });
});
