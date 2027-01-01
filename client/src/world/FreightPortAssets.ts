import * as THREE from 'three';

export const FREIGHT_PORT_ASSETS = [
  ['control-tower', 'Port office and control tower', 'Buildings', 'The office and lookout overlooking the freight port.'],
  ['yard-gantry', 'Container yard gantry', 'Infrastructure', 'A rail-mounted gantry spanning the freight port’s container stacks.'],
  ['quay-gantry', 'Ship-to-shore gantry', 'Infrastructure', 'A blue quay crane that reaches over the ships at the freight port. User-supplied Tripo model.'],
  ['container-20', '20-ft ISO shipping container', 'Props', 'A detailed dry cargo container with corrugated panels and locking doors.'],
  ['container-40', '40-ft shipping container', 'Props', 'A long steel container from the freight yard stacks.'],
  ['container-45', '45-ft shipping container', 'Props', 'An extended-length freight container.'],
  ['reach-stacker', 'Reach stacker', 'Vehicles', 'A wheeled container handler staged in the freight yard.'],
  ['reach-stacker-loaded', 'Reach stacker with container', 'Vehicles', 'A freight yard handler carrying a shipping container.'],
] as const;

/** The harbor's own crane, which the freight port has no use for. */
export const DOCKYARD_CRANE = ['dockyard-crane', 'Dockyard crane', 'Infrastructure', 'A blue luffing crane on four legs that works the harbor quay. User-supplied Tripo model.'] as const;

const ASSET_IDS = [...FREIGHT_PORT_ASSETS.map(([id]) => id), 'reach-stacker-chassis-1', 'reach-stacker-chassis-2'] as const;
export type FreightPortAsset = typeof ASSET_IDS[number] | typeof DOCKYARD_CRANE[0];

interface AssetPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

interface PortPlacement {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  scale?: readonly [number, number, number];
}

const templates = new Map<FreightPortAsset, AssetPart[]>();

export const hasFreightPortAssets = () => ASSET_IDS.every(id => templates.has(id));
export const hasDockyardCrane = () => templates.has(DOCKYARD_CRANE[0]);

export const loadFreightPortAssets = (): Promise<void> => loadAssets(ASSET_IDS);
export const loadDockyardCrane = (): Promise<void> => loadAssets([DOCKYARD_CRANE[0]]);

async function loadAssets(ids: readonly FreightPortAsset[]): Promise<void> {
  if (ids.every(id => templates.has(id))) return;
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(ids.map(async id => {
    if (templates.has(id)) return;
    const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}models/freight-port/${id}.glb`);
    scene.updateMatrixWorld(true);
    const parts: AssetPart[] = [];
    scene.traverse(child => {
      if (child instanceof THREE.Mesh) {
        parts.push({ geometry: child.geometry.clone().applyMatrix4(child.matrixWorld), material: child.material });
        child.geometry.dispose();
      }
    });
    if (parts.length === 0) throw new Error(`Empty freight port asset: ${id}`);
    templates.set(id, parts);
  }));
}

/** Batch repeat props by model primitive. Each port owns its geometry and material clones. */
export function addFreightPortAsset(port: THREE.Group, id: FreightPortAsset, placements: readonly PortPlacement[]): void {
  const parts = templates.get(id);
  if (!parts || placements.length === 0) return;
  const batch = new THREE.Group();
  batch.name = `freight-port-${id}`;
  const matrices = placements.map(({ x, y, z, yaw = 0, scale }) => {
    const matrix = new THREE.Matrix4().makeRotationY(yaw);
    if (scale) matrix.scale(new THREE.Vector3(...scale));
    return matrix.setPosition(x, y, z);
  });
  for (const { geometry, material } of parts) {
    const copies = Array.isArray(material) ? material.map(item => item.clone()) : material.clone();
    const mesh = new THREE.InstancedMesh(geometry.clone(), copies, matrices.length);
    for (const [index, matrix] of matrices.entries()) mesh.setMatrixAt(index, matrix);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    batch.add(mesh);
  }
  port.add(batch);
}
