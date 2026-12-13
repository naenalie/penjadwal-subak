// Small byte helpers that work the same in Node 22 and in the browser.
export function randomBytes(n) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export function toB64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(text) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function shortId(len = 8) {
  const b = randomBytes(len);
  let s = '';
  for (const x of b) s += ALPHABET[x % ALPHABET.length];
  return s;
}
