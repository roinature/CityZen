import { strToU8, unzipSync, zipSync } from 'fflate';
import type { CartFrame } from './frame.js';

/**
 * Reads and writes pngcart files (.cart.png): an ordinary PNG with a small web page and its
 * files in a private `caRt` chunk, which Cart Launcher opens. The payload is
 *
 *     "GCRT" | format u16 | manifest length u32 | manifest JSON | zip length u32 | zip | SHA-256 of all before it
 *
 * with big-endian numbers. The reference is internal/cart/cart.go and png.go in the pngcart repo.
 */

const CART_CHUNK = 'caRt';
const MAGIC = 'GCRT';
const FORMAT_PLAIN = 1;
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const CART_LAUNCHER_URL = 'https://roinature.github.io/carts-registry/';
export const CITYZEN_DLC_REGISTRY_URL = 'https://roinature.github.io/cityzen-carts/';

export interface CartManifest {
  id: string;
  title: string;
  author?: string;
  version?: string;
  kind?: string;
  extends?: string;
  entry: string;
  width: number;
  height: number;
  input?: string[];
  orientation?: string;
  /** The cartridge shell drawn into the picture, if any. */
  frame?: CartFrame;
}

/** What is wrong with a file, in words for the player. */
export class CartError extends Error {}

interface Chunk { type: string; data: Uint8Array }

const latin1 = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0));
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  viewOf(out).setUint32(0, value);
  return out;
}

function readChunks(png: Uint8Array): Chunk[] {
  if (!SIGNATURE.every((byte, i) => png[i] === byte)) throw new CartError('That file is not a cart. Carts are PNG pictures.');
  const view = viewOf(png);
  const chunks: Chunk[] = [];
  for (let at = SIGNATURE.length; at < png.length;) {
    if (at + 12 > png.length) throw new CartError('The cart is cut short');
    const length = view.getUint32(at);
    if (at + 12 + length > png.length) throw new CartError('The cart is cut short');
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (crc32(png.subarray(at + 4, at + 8 + length)) !== view.getUint32(at + 8 + length)) throw new CartError('The cart is damaged');
    chunks.push({ type, data: png.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
    if (type === 'IEND') return chunks;
  }
  throw new CartError('The cart is cut short');
}

function writeChunks(chunks: Chunk[]): Uint8Array {
  const parts: Uint8Array[] = [Uint8Array.from(SIGNATURE)];
  for (const { type, data } of chunks) {
    const body = concat([latin1(type), data]);
    parts.push(u32(data.length), body, u32(crc32(body)));
  }
  return concat(parts);
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
}

/** Packs `files` into the picture `cover`. `note` is the comment image tools show for the file. */
export async function encodeCart(
  cover: Uint8Array, manifest: CartManifest, files: Record<string, Uint8Array>, note: string,
): Promise<Uint8Array> {
  const json = strToU8(JSON.stringify(manifest));
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(
    ([name, data]) => [name, [data, { level: name.endsWith('.gz') ? 0 : 6 }]],
  )));
  const body = concat([latin1(MAGIC), Uint8Array.of(0, FORMAT_PLAIN), u32(json.length), json, u32(zip.length), zip]);
  const payload = concat([body, await sha256(body)]);

  const chunks: Chunk[] = [];
  for (const chunk of readChunks(cover)) {
    if (chunk.type === CART_CHUNK) continue;
    if (chunk.type === 'IEND') chunks.push({ type: CART_CHUNK, data: payload });
    chunks.push(chunk);
    if (chunk.type === 'IHDR') chunks.push({ type: 'tEXt', data: latin1(`Comment\0${note}`) });
  }
  return writeChunks(chunks);
}

export interface DecodedCartBundle {
  manifest: CartManifest;
  files: Record<string, Uint8Array>;
}

const DEFAULT_MAX_BUNDLE_BYTES = 120 << 20;

/** Decodes a pngcart payload into its verified header, manifest JSON bytes, and zip bytes. */
async function decodeCartPayload(png: Uint8Array): Promise<{ manifestBytes: Uint8Array; zipBytes: Uint8Array }> {
  const payload = readChunks(png).find(chunk => chunk.type === CART_CHUNK)?.data;
  if (!payload) {
    throw new CartError('This picture has no cart in it. Apps that re-encode pictures remove it: ask for the original file.');
  }
  const damaged = () => new CartError('The cart is damaged');
  if (payload.length < 46 || String.fromCharCode(...payload.subarray(0, 4)) !== MAGIC) throw damaged();
  const body = payload.subarray(0, -32);
  const sum = payload.subarray(-32);
  if (!(await sha256(body)).every((byte, i) => byte === sum[i])) throw damaged();

  const view = viewOf(body);
  if (view.getUint16(4) !== FORMAT_PLAIN) throw new CartError('This cart is locked. Unlock it in Cart Launcher first.');
  const manifestLen = view.getUint32(6);
  const zipAt = 10 + manifestLen;
  if (zipAt + 4 > body.length || zipAt + 4 + view.getUint32(zipAt) !== body.length) throw damaged();
  return {
    manifestBytes: body.subarray(10, zipAt),
    zipBytes: body.subarray(zipAt + 4),
  };
}

/** Reads the manifest and all bundled files from a .cart.png. Checks integrity and size. */
export async function readCartBundle(png: Uint8Array, maxBytes = DEFAULT_MAX_BUNDLE_BYTES): Promise<DecodedCartBundle> {
  const { manifestBytes, zipBytes } = await decodeCartPayload(png);
  let manifest: CartManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as CartManifest;
  } catch {
    throw new CartError('The cart is damaged');
  }
  if (!manifest || typeof manifest !== 'object' || typeof manifest.id !== 'string') {
    throw new CartError('The cart is damaged');
  }
  let total = 0;
  try {
    const files = unzipSync(zipBytes, {
      filter: file => {
        total += file.originalSize;
        if (total > maxBytes) throw new CartError('The cart is too large');
        return true;
      },
    });
    return { manifest, files };
  } catch (err) {
    throw err instanceof CartError ? err : new CartError('The cart is damaged');
  }
}

/** One file from a cart, or null if the cart has no such file. Checks that the cart is whole. */
export async function readCartFile(png: Uint8Array, name: string, maxBytes: number): Promise<Uint8Array | null> {
  const { zipBytes } = await decodeCartPayload(png);
  try {
    return unzipSync(zipBytes, {
      filter: file => {
        if (file.name !== name) return false;
        if (file.originalSize > maxBytes) throw new CartError('The cart is too large');
        return true;
      },
    })[name] ?? null;
  } catch (err) {
    throw err instanceof CartError ? err : new CartError('The cart is damaged');
  }
}

export async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Unpacks gzip, giving up once there is more than `maxBytes` of it. */
export async function gunzip(data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return concat(parts);
      size += value.length;
      if (size > maxBytes) throw new CartError('The cart is too large');
      parts.push(value);
    }
  } catch (err) {
    void reader.cancel().catch(() => {});
    throw err instanceof CartError ? err : new CartError('The cart is damaged');
  }
}
