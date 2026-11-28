/**
 * License keys of NovaProse Pro. A key is `NP1.<payload>.<signature>`: the payload is JSON in
 * base64url, the signature is Ed25519 over `NP1.<payload>`, checked here with the public key. No
 * server and no network request: the editor never calls home.
 */

/** What a key says. */
export interface LicensePayload {
  /** The key format. */
  v: 1;
  /** The license's id, for support. */
  id: string;
  /** Who the license is for. */
  customer: string;
  plan: 'starter' | 'pro' | 'enterprise';
  /** Host names the key works on; `*.example.com` covers the subdomains of example.com. */
  domains: string[];
  /**
   * The last day (YYYY-MM-DD) of updates: every version released up to that day is licensed and
   * keeps working with this key after the paid term ends.
   */
  updatesUntil: string;
}

export type LicenseStatus =
  | {
      valid: true;
      /** licensed: a good key for this address; development: an address that needs no key. */
      reason: 'licensed' | 'development';
      payload?: LicensePayload;
    }
  | {
      valid: false;
      /**
       * missing: no key; malformed: not a key; signature: not signed by NovaProse; domain: not for
       * this address; expired: this version came out after the key's updates ended.
       */
      reason: 'missing' | 'malformed' | 'signature' | 'domain' | 'expired';
      payload?: LicensePayload;
    };

/** The public half of NovaProse's signing key (base64url, 32 bytes); set before the first release. */
const PUBLIC_KEY = '';

declare const __NOVA_PRO_RELEASE__: string | undefined;
/** The day this build was released (YYYY-MM-DD), set by the build. */
const RELEASE_DATE = typeof __NOVA_PRO_RELEASE__ === 'string' ? __NOVA_PRO_RELEASE__ : '1970-01-01';

const PREFIX = 'NP1.';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLANS = new Set(['starter', 'pro', 'enterprise']);

/** Addresses where Pro is tried and built: no key needed. */
export function isDevelopmentHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1')
    return true;
  return (
    /\.(localhost|local|test)$/.test(host) ||
    /(^|\.)(webcontainer\.io|webcontainer-api\.io|stackblitz\.io|csb\.app)$/.test(host)
  );
}

/** Whether a host name is one the key lists (`*.example.com`: any subdomain of example.com). */
export function hostAllowed(hostname: string, domains: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return domains.some((entry) => {
    const domain = entry.toLowerCase().replace(/\.$/, '');
    if (domain.startsWith('*.'))
      return host.endsWith(domain.slice(1)) && host.length > domain.length - 1;
    return host === domain;
  });
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const base64 =
    text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(base64);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The payload, if it has every field the right way (a key can be anything). */
function readPayload(bytes: Uint8Array): LicensePayload | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const p = data as Record<string, unknown>;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.length > 0 && value.length <= max;
  if (
    p.v !== 1 ||
    !text(p.id, 64) ||
    !text(p.customer, 200) ||
    typeof p.plan !== 'string' ||
    !PLANS.has(p.plan) ||
    !Array.isArray(p.domains) ||
    p.domains.length === 0 ||
    p.domains.length > 50 ||
    !p.domains.every((d) => text(d, 253)) ||
    typeof p.updatesUntil !== 'string' ||
    !DAY.test(p.updatesUntil)
  ) {
    return null;
  }
  return {
    v: 1,
    id: p.id as string,
    customer: p.customer as string,
    plan: p.plan as LicensePayload['plan'],
    domains: p.domains as string[],
    updatesUntil: p.updatesUntil,
  };
}

/** true: signed by the key; false: not; null: this browser can't check Ed25519 signatures. */
async function signedBy(
  publicKey: string,
  data: string,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean | null> {
  const raw = fromBase64Url(publicKey);
  if (!raw || raw.length !== 32) return false;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  let key: CryptoKey;
  try {
    key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return null;
  }
  try {
    return await subtle.verify({ name: 'Ed25519' }, key, signature, new TextEncoder().encode(data));
  } catch {
    return false;
  }
}

/**
 * Checks a license key for a host name. On development addresses no key is needed. The signature
 * is checked in the browser; where the browser can't check Ed25519 (old versions), a well-formed key
 * for the right address is taken as it is.
 */
export async function checkLicense(
  key: string | null | undefined,
  hostname: string,
  options: { publicKey?: string; releaseDate?: string } = {},
): Promise<LicenseStatus> {
  if (isDevelopmentHost(hostname)) return { valid: true, reason: 'development' };
  if (typeof key !== 'string' || !key.trim()) return { valid: false, reason: 'missing' };
  const parts = key.trim().split('.');
  if (parts.length !== 3 || `${parts[0]}.` !== PREFIX) return { valid: false, reason: 'malformed' };
  const bytes = fromBase64Url(parts[1]!);
  const signature = fromBase64Url(parts[2]!);
  const payload = bytes && readPayload(bytes);
  if (!payload || !signature || signature.length !== 64)
    return { valid: false, reason: 'malformed' };
  const signed = await signedBy(options.publicKey ?? PUBLIC_KEY, `${PREFIX}${parts[1]}`, signature);
  if (signed === false) return { valid: false, reason: 'signature', payload };
  if (!hostAllowed(hostname, payload.domains)) return { valid: false, reason: 'domain', payload };
  if ((options.releaseDate ?? RELEASE_DATE) > payload.updatesUntil)
    return { valid: false, reason: 'expired', payload };
  return { valid: true, reason: 'licensed', payload };
}
