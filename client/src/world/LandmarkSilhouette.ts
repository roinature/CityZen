import * as THREE from 'three';
import { simplifyBlocks } from './SimpleMesh.js';

/**
 * A DLC's landmarks as seen from afar. Each is made from the pack's own model the
 * first time it is needed, so a temple keeps the outline of a temple and the game
 * ships nothing extra for it.
 */

/** Most triangles a landmark aims to keep: enough for a spire or a colonnade, which finer cuts would lose. */
const TRIANGLE_BUDGET = 1500;
/** How many steps the longest side is gathered onto, finest first, until the budget is met. */
const STEPS = [48, 40, 32, 26, 20, 16, 12, 9];
/** Pictures are read at this size: one colour per triangle needs no more. */
const PICTURE_SIZE = 32;

/** Copies of a pack's model share its geometry, so its silhouette is made once for all of them, and goes when the pack does. */
const silhouettes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry | null>();

/** The pack's model within a service building, if it is drawn with one (see createDLCBuildingModel). */
export function dlcModelOf(building: THREE.Object3D): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  building.traverse(part => { if (!found && part.name.startsWith('dlc-building-')) found = part.children[0]; });
  return found;
}

/** The model in few triangles, each of one colour, in the model's own space. Null when it has nothing solid to show. */
export function landmarkSilhouette(model: THREE.Object3D): THREE.BufferGeometry | null {
  model.updateWorldMatrix(true, true);
  const meshes: THREE.Mesh[] = [];
  model.traverse(part => { if (part instanceof THREE.Mesh && !(part instanceof THREE.InstancedMesh)) meshes.push(part); });
  if (!meshes.length) return null;
  const known = silhouettes.get(meshes[0].geometry);
  if (known !== undefined) return known;
  const made = simplify(gather(model, meshes));
  silhouettes.set(meshes[0].geometry, made);
  return made;
}

/** Landmarks merged into one geometry, each placed by its matrix. */
export function mergeLandmarks(landmarks: readonly { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): THREE.BufferGeometry | null {
  const total = landmarks.reduce((sum, { geometry }) => sum + geometry.getAttribute('position').count, 0);
  if (!total) return null;
  const merged = new THREE.BufferGeometry();
  const arrays = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), color: new Float32Array(total * 3) };
  let at = 0;
  for (const { geometry, matrix } of landmarks) {
    const placed = geometry.clone().applyMatrix4(matrix);
    for (const name of ['position', 'normal', 'color'] as const) arrays[name].set(placed.getAttribute(name).array, at);
    at += placed.getAttribute('position').count * 3;
  }
  for (const [name, array] of Object.entries(arrays)) merged.setAttribute(name, new THREE.BufferAttribute(array, 3));
  return merged;
}

/** Every triangle of the model with corners of its own, coloured as its material and picture are at its middle. */
function gather(model: THREE.Object3D, meshes: readonly THREE.Mesh[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const toModel = new THREE.Matrix4();
  const inverse = model.matrixWorld.clone().invert();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const uv = new THREE.Vector2();
  const color = new THREE.Color();
  const texel = new THREE.Color();
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const position = geometry.getAttribute('position');
    if (!position) continue;
    toModel.multiplyMatrices(inverse, mesh.matrixWorld);
    const mirrored = toModel.determinant() < 0;
    const count = geometry.index?.count ?? position.count;
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      const material = (Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
      if (!material || material.visible === false) continue;
      const map = material.map ?? null;
      const picture = map && readPicture(map);
      const uvs = map && geometry.getAttribute(map.channel ? `uv${map.channel}` : 'uv');
      const painted = material.vertexColors ? geometry.getAttribute('color') : undefined;
      if (map?.matrixAutoUpdate) map.updateMatrix();
      const end = Math.min(count, group.start + group.count);
      for (let i = group.start; i + 2 < end; i += 3) {
        const at = [0, 1, 2].map(k => geometry.index?.getX(i + k) ?? i + k);
        at.forEach((vertex, k) => corners[k].fromBufferAttribute(position, vertex).applyMatrix4(toModel));
        for (const k of mirrored ? [0, 2, 1] : [0, 1, 2]) positions.push(corners[k].x, corners[k].y, corners[k].z);
        color.copy(material.color ?? texel.set(0xffffff));
        if (painted) color.multiply(texel.setRGB(
          (painted.getX(at[0]) + painted.getX(at[1]) + painted.getX(at[2])) / 3,
          (painted.getY(at[0]) + painted.getY(at[1]) + painted.getY(at[2])) / 3,
          (painted.getZ(at[0]) + painted.getZ(at[1]) + painted.getZ(at[2])) / 3,
        ));
        if (map && picture && uvs) {
          uv.set((uvs.getX(at[0]) + uvs.getX(at[1]) + uvs.getX(at[2])) / 3, (uvs.getY(at[0]) + uvs.getY(at[1]) + uvs.getY(at[2])) / 3);
          map.transformUv(uv);
          const column = Math.max(0, Math.min(PICTURE_SIZE - 1, Math.floor(uv.x * PICTURE_SIZE)));
          const row = Math.max(0, Math.min(PICTURE_SIZE - 1, Math.floor(uv.y * PICTURE_SIZE)));
          const p = (row * PICTURE_SIZE + column) * 4;
          color.multiply(texel.setRGB(picture[p] / 255, picture[p + 1] / 255, picture[p + 2] / 255, THREE.SRGBColorSpace));
        }
        for (let k = 0; k < 3; k++) colors.push(color.r, color.g, color.b);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return out;
}

function simplify(source: THREE.BufferGeometry): THREE.BufferGeometry | null {
  if (!source.getAttribute('position').count) return null;
  source.computeVertexNormals();
  source.computeBoundingBox();
  const size = source.boundingBox!.getSize(new THREE.Vector3());
  const middle = source.boundingBox!.getCenter(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (!(longest > 0)) return null;
  // The grid simplifyBlocks gathers corners onto is laid about the origin.
  source.translate(-middle.x, -middle.y, -middle.z);
  const triangles = (geometry: THREE.BufferGeometry) => geometry.getAttribute('position').count / 3;
  let best = source;
  for (const steps of STEPS) {
    if (triangles(best) <= TRIANGLE_BUDGET) break;
    // From the last try rather than the whole model, which would be read through again each time.
    best = simplifyBlocks(best, new THREE.Vector3().setScalar(longest / steps)) ?? best;
  }
  return best.translate(middle.x, middle.y, middle.z);
}

const pictures = new WeakMap<THREE.Texture, Uint8ClampedArray | null>();

/** A texture's picture in small, or null where it cannot be read: its material's plain colour is used then. */
function readPicture(map: THREE.Texture): Uint8ClampedArray | null {
  const known = pictures.get(map);
  if (known !== undefined) return known;
  let data: Uint8ClampedArray | null = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PICTURE_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context && map.image) {
      context.drawImage(map.image as CanvasImageSource, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
      data = context.getImageData(0, 0, PICTURE_SIZE, PICTURE_SIZE).data;
    }
  } catch {
    // No canvas, or a compressed picture.
  }
  pictures.set(map, data);
  return data;
}
