/** Compression and share-string helpers. Works in browsers, workers and Node 18+. */

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export const deflate = (data: Uint8Array) => pipe(data, new CompressionStream("deflate-raw"));
export const inflate = (data: Uint8Array) => pipe(data, new DecompressionStream("deflate-raw"));

export const SHARE_PREFIX = "AEON1:";

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compressed snapshot bytes → shareable text. */
export function toShareString(compressed: Uint8Array): string {
  return SHARE_PREFIX + toBase64Url(compressed);
}

/** Shareable text → compressed snapshot bytes. Whitespace (from chat apps) is ignored. */
export function fromShareString(s: string): Uint8Array {
  const t = s.replace(/\s+/g, "");
  if (!t.startsWith(SHARE_PREFIX)) throw new Error("That doesn't look like an AEONFALL world string (it should start with AEON1:)");
  return fromBase64Url(t.slice(SHARE_PREFIX.length));
}
