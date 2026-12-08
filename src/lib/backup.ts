// A restore link: the whole setup packed into a web address, so it can be kept somewhere the
// browser can't clear (your own email). Like the codes link, it travels after the "#", which
// browsers never send to a server. Receipts are not in it.
import type { Setup } from './model';
import { blankSetup, DEFAULT_CATEGORIES } from './model';

const sameAsDefault = (s: Setup) => JSON.stringify(s.categories) === JSON.stringify(DEFAULT_CATEGORIES);

/** What goes in the link: the setup, leaving out the standard list of types when it hasn't been changed. */
function payload(s: Setup) {
  const { backedUp, ...rest } = s;
  return sameAsDefault(s) ? { ...rest, categories: undefined } : rest;
}

const toB64url = (bytes: Uint8Array) => {
  let bin = ''; bytes.forEach(b => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (s: string): Uint8Array<ArrayBuffer> => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64 + '==='.slice((b64.length + 3) % 4)), c => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** z1. = gzip-compressed, r1. = plain (browsers without compression). */
export async function encodeSetup(s: Setup): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(payload(s)));
  if (typeof CompressionStream !== 'undefined') return 'z1.' + toB64url(await pipe(json, new CompressionStream('gzip')));
  return 'r1.' + toB64url(json);
}

export async function decodeSetup(code: string): Promise<Setup> {
  const [tag, body] = [code.slice(0, 3), code.slice(3)];
  let bytes = fromB64url(body);
  if (tag === 'z1.') bytes = await pipe(bytes, new DecompressionStream('gzip'));
  else if (tag !== 'r1.') throw new Error('This restore link is not one Claim Prep understands.');
  const s = JSON.parse(new TextDecoder().decode(bytes));
  if (!s || !s.profile || !Array.isArray(s.accounts)) throw new Error('This restore link is damaged.');
  const b = blankSetup();
  return { ...b, ...s, categories: s.categories || b.categories, profile: { ...b.profile, ...s.profile }, done: true };
}

export async function restoreLink(base: string, s: Setup): Promise<string> {
  return base.replace(/#.*$/, '') + '#setup=' + (await encodeSetup(s));
}

export const setupCodeFromHash = (hash: string): string | null => hash.match(/[#&]setup=([A-Za-z0-9_.-]+)/)?.[1] || null;

/**
 * Changes that would be a nuisance to type in again: your details, accounts, projects, types and
 * your own supplier rules. Learnt rules and trips change all the time and are left out, so the
 * reminder doesn't come back after every receipt.
 */
export function fingerprint(s: Setup): string {
  const keep = {
    p: { ...s.profile }, a: s.accounts, j: s.projects, c: sameAsDefault(s) ? 0 : s.categories,
    r: s.rules.filter(r => !r.learned), d: s.defaultCharge,
  };
  const t = JSON.stringify(keep);
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export const needsBackup = (s: Setup) => s.done && (s.accounts.length + s.projects.length > 0) && s.backedUp !== fingerprint(s);
export const markBackedUp = (s: Setup): Setup => ({ ...s, backedUp: fingerprint(s) });

/** Opens the email app with the restore link addressed to yourself. */
export function emailLink(to: string, link: string) {
  const body = [
    'This link puts your Claim Prep settings back (your details, accounts, projects, types and supplier rules).',
    'Use it if your phone browser clears the app, or on a new phone. Open it on the phone in the browser you use for Claim Prep.',
    '', link, '',
    'Keep this email. Receipts are not in the link.',
  ].join('\n');
  location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent('Claim Prep restore link')}&body=${encodeURIComponent(body)}`;
}
