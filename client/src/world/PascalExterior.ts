import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { INTERIOR_FRONT, type PascalBuilding } from './explore/PascalInterior.js';
import { prepareResidentialModel, type ResidentialModel } from './ResidentialModels.js';

export function buildPascalExterior(plan: PascalBuilding): ResidentialModel[] {
  const group = new THREE.Group();
  const materials = new Map<number, THREE.MeshStandardMaterial>();
  function paint(color: number) {
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
      materials.set(color, material);
    }
    return material;
  }
  for (const floor of plan.floors) {
    const centerZ = floor.frontZ - (INTERIOR_FRONT - floor.back) / 2;
    // Floor plates close the top of each shell, including setback terraces.
    const top = floor.elevation + Math.max(...floor.facades.map(facade => facade.h));
    for (const r of floor.outline) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0, 0.015, r.z1 - r.z0), paint(0xa49c8e));
      plate.position.set(floor.centerX + (r.x0 + r.x1) / 2, top, floor.frontZ + (r.z0 + r.z1) / 2 - INTERIOR_FRONT);
      group.add(plate);
    }
    for (const facade of floor.facades) {
      const across = facade.side === 'front' || facade.side === 'back';
      const sign = facade.side === 'front' || facade.side === 'right' ? 1 : -1;
      const face = (x: number, y: number, w: number, h: number, d: number, color: number, offset = 0) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(across ? w : d, h, across ? d : w), paint(color));
        const outer = facade.at + sign * offset;
        mesh.position.set(floor.centerX + (across ? x : outer), floor.elevation + y + h / 2, centerZ + (across ? outer : x));
        group.add(mesh);
      };
      face(facade.center, 0, facade.length, facade.h, 0.025, facade.color ?? 0xd8c7a9);
      for (const opening of facade.openings) {
        const door = opening.type === 'door';
        face(opening.x, opening.y, opening.w, opening.h, 0.012, opening.color ?? 0xf3eddb, 0.018);
        if (!door) face(opening.x, opening.y + 0.01, Math.max(0.003, opening.w - 0.02),
          Math.max(0.003, opening.h - 0.02), 0.006, 0x7596a2, 0.027);
      }
    }
  }
  for (const roof of plan.roofs) {
    const w = roof.w / 2 + roof.overhang;
    const d = roof.d / 2 + roof.overhang;
    const rise = Math.tan(roof.pitch) * d;
    const left = -w;
    const right = w;
    const back = -d;
    const front = d;
    const ridge = roof.kind === 'hip' ? Math.max(0, w - d) : w;
    const points = [
      [left, 0, back], [right, 0, back], [right, 0, front], [left, 0, front],
      [-ridge, rise, 0], [ridge, rise, 0],
    ];
    let faces = [0, 4, 1, 1, 4, 5, 3, 2, 4, 2, 5, 4, 0, 3, 4, 1, 5, 2];
    if (roof.kind === 'flat' || roof.pitch === 0) faces = [0, 3, 1, 1, 3, 2];
    if (roof.kind === 'shed') {
      points[0][1] = points[1][1] = rise;
      points.push([left, 0, back], [right, 0, back]);
      faces = [0, 3, 1, 1, 3, 2, 6, 3, 0, 7, 1, 2, 6, 0, 1, 6, 1, 7];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(i => points[i]), 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: roof.color ?? 0x3f5959, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.y = roof.angle;
    mesh.position.set(roof.x, roof.y, roof.z);
    group.add(mesh);
  }

  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const mesh of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
    mesh.updateMatrix();
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.deleteAttribute('uv');
    geometry.applyMatrix4(mesh.matrix);
    const entries = batches.get(mesh.material) ?? [];
    entries.push(geometry);
    batches.set(mesh.material, entries);
    mesh.geometry.dispose();
  }
  group.clear();
  for (const [material, geometries] of batches) {
    const geometry = mergeGeometries(geometries);
    geometries.forEach(value => value.dispose());
    if (geometry) group.add(new THREE.Mesh(geometry, material));
  }
  try {
    const entry = new THREE.Vector3(plan.ground.centerX + plan.ground.door.x, 0, plan.ground.frontZ);
    return [0, 1, 2, 3].map(facing => prepareResidentialModel(group, facing, entry));
  } finally {
    for (const mesh of group.children as THREE.Mesh[]) mesh.geometry.dispose();
  }
}

export function disposePascalExterior(models: ResidentialModel[]): void {
  const materials = new Set<THREE.Material>();
  for (const model of models) for (const part of model.parts) {
    part.geometry.dispose();
    materials.add(part.material);
  }
  for (const material of materials) material.dispose();
}
