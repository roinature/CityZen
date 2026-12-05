import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setSiteRegionLoader } from '@cityzen/shared';

// The region files the client serves from client/public/terrain; the server reads
// the same copies from disk. The path is the same from src/ and dist/.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TERRAIN_DIR = path.resolve(__dirname, '../../../client/public/terrain');

/** Let shared terrain code read region elevation files from disk. */
export function installTerrainRegionLoader(): void {
  setSiteRegionLoader(async id => new Uint8Array(await readFile(path.join(TERRAIN_DIR, `${id}.bin`))));
}
