// Platforma (kruh 2): SHA-256 z Web Crypto a kódovanie UTF-8 cez TextEncoder – rovnaké vo Workers aj v Node.js.
// Čítajú sa z globalThis s úzkym typom, aby balík nepotreboval typy DOM ani Node.js.
// Platform APIs (ring 2): Web Crypto SHA-256 and TextEncoder, read from globalThis through narrow types.

interface WebCrypto {
  readonly subtle: { digest(algorithm: 'SHA-256', data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> };
}
interface Encoder {
  encode(input: string): Uint8Array<ArrayBuffer>;
}

const prostredie = globalThis as unknown as { readonly crypto: WebCrypto; readonly TextEncoder: new () => Encoder };
const encoder = new prostredie.TextEncoder();

/** Text ako bajty UTF-8. / A string as UTF-8 bytes. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

/** SHA-256 ako 64 malých šestnástkových číslic. / SHA-256 as 64 lower-case hex digits. */
export async function sha256Hex(bajty: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await prostredie.crypto.subtle.digest('SHA-256', bajty));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
