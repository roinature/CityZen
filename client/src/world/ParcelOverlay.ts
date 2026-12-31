import * as THREE from 'three';
import { CELL_SIZE, type Position, type HeightField } from '@cityzen/shared';
import { drapeGeometry } from './drape.js';

/** The same ownership polygon is used by saved zoning, the brush and selection. */
export function parcelOverlay(boundary: readonly Position[], color: number, opacity: number, ground?: HeightField | null, lift = .046 * CELL_SIZE): THREE.Group {
  const group = new THREE.Group(), points = boundary.map(p => new THREE.Vector2(p.x * CELL_SIZE, p.z * CELL_SIZE));
  const positions = THREE.ShapeUtils.triangulateShape(points, []).flatMap(face => [...face].reverse().flatMap(i => [points[i].x, lift, points[i].y]));
  const raw = new THREE.BufferGeometry(); raw.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); raw.computeVertexNormals();
  const geometry = drapeGeometry(raw, ground); if (geometry !== raw) raw.dispose();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  mesh.renderOrder = 10; group.add(mesh);
  const linePoints = [...boundary, boundary[0]].map(p => new THREE.Vector3(p.x * CELL_SIZE, lift + .004 * CELL_SIZE + (ground?.heightAt(p.x, p.z) ?? 0) * CELL_SIZE, p.z * CELL_SIZE));
  const lines = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePoints), new THREE.LineBasicMaterial({color, transparent: true, opacity: Math.min(1, opacity + .35), depthWrite: false}));
  lines.renderOrder = 11; group.add(lines); return group;
}

/** A level deck and terrain-height skirt contained entirely inside the owned property. */
export function parcelPad(boundary: readonly Position[], color: number, top: number, ground?: HeightField | null): THREE.Group {
  const group = new THREE.Group(), points = boundary.map(p => new THREE.Vector2(p.x * CELL_SIZE, p.z * CELL_SIZE));
  const positions = THREE.ShapeUtils.triangulateShape(points, []).flatMap(face => [...face].reverse().flatMap(i => [points[i].x, top, points[i].y]));
  for (let i=0;i<boundary.length;i++) {
    const a=boundary[i], b=boundary[(i+1)%boundary.length];
    const ay=(ground?.heightAt(a.x,a.z)??0)*CELL_SIZE-.01*CELL_SIZE, by=(ground?.heightAt(b.x,b.z)??0)*CELL_SIZE-.01*CELL_SIZE;
    positions.push(a.x*CELL_SIZE,top,a.z*CELL_SIZE,b.x*CELL_SIZE,top,b.z*CELL_SIZE,b.x*CELL_SIZE,by,b.z*CELL_SIZE,
      a.x*CELL_SIZE,top,a.z*CELL_SIZE,b.x*CELL_SIZE,by,b.z*CELL_SIZE,a.x*CELL_SIZE,ay,a.z*CELL_SIZE);
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.94,side:THREE.DoubleSide}));mesh.receiveShadow=true;mesh.castShadow=true;group.add(mesh);return group;
}
