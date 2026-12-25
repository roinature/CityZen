import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, type TerrainEditorMode } from '@cityzen/shared';
import { getGround } from './ground.js';

const RING_SEGMENTS = 72;
const INNER_RING_RATIO = 0.42;

const MODE_COLORS: Record<TerrainEditorMode, number> = {
  raise: 0x34d399,  // emerald
  lower: 0x38bdf8,  // sky blue
  smooth: 0xcbd5e1, // soft slate
  plant: 0x22c55e,  // forest green
  clear: 0xf97316,  // warm orange-red
};

/**
 * High-visibility 3D circular brush marker draped directly onto the live terrain
 * at any continuous (x, z) world coordinate (never snapped to grid tiles).
 */
export class TerrainBrushMarker {
  readonly group = new THREE.Group();
  private outerLine: THREE.LineLoop;
  private innerLine: THREE.LineLoop;
  private fillMesh: THREE.Mesh;
  private centerDot: THREE.Mesh;

  private outerMat: THREE.LineBasicMaterial;
  private innerMat: THREE.LineBasicMaterial;
  private fillMat: THREE.MeshBasicMaterial;
  private dotMat: THREE.MeshBasicMaterial;

  private lastX = -1;
  private lastZ = -1;
  private lastRadius = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'terrain-brush-marker';
    this.group.visible = false;

    this.outerMat = new THREE.LineBasicMaterial({
      color: MODE_COLORS.raise,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
    });
    this.innerMat = new THREE.LineBasicMaterial({
      color: MODE_COLORS.raise,
      transparent: true,
      opacity: 0.45,
      depthTest: true,
    });
    this.fillMat = new THREE.MeshBasicMaterial({
      color: MODE_COLORS.raise,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.dotMat = new THREE.MeshBasicMaterial({
      color: MODE_COLORS.raise,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });

    const outerGeo = new THREE.BufferGeometry();
    outerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING_SEGMENTS * 3), 3));
    this.outerLine = new THREE.LineLoop(outerGeo, this.outerMat);
    this.outerLine.renderOrder = 22;

    const innerGeo = new THREE.BufferGeometry();
    innerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RING_SEGMENTS * 3), 3));
    this.innerLine = new THREE.LineLoop(innerGeo, this.innerMat);
    this.innerLine.renderOrder = 21;

    // Fan mesh: center vertex + RING_SEGMENTS perimeter vertices.
    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_SEGMENTS + 1) * 3), 3));
    const indices: number[] = [];
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const next = (i + 1) % RING_SEGMENTS;
      indices.push(0, 1 + i, 1 + next);
    }
    fillGeo.setIndex(indices);
    this.fillMesh = new THREE.Mesh(fillGeo, this.fillMat);
    this.fillMesh.renderOrder = 20;

    const dotGeo = new THREE.CircleGeometry(0.18 * CELL_SIZE, 16);
    dotGeo.rotateX(-Math.PI / 2);
    this.centerDot = new THREE.Mesh(dotGeo, this.dotMat);
    this.centerDot.renderOrder = 23;

    this.group.add(this.fillMesh, this.innerLine, this.outerLine, this.centerDot);
    scene.add(this.group);
  }

  setMode(mode: TerrainEditorMode): void {
    const color = MODE_COLORS[mode];
    this.outerMat.color.setHex(color);
    this.innerMat.color.setHex(color);
    this.fillMat.color.setHex(color);
    this.dotMat.color.setHex(color);
  }

  /** Drape the circular marker onto the live terrain at continuous (x, z) with given radius. */
  update(x: number, z: number, radius: number, mode: TerrainEditorMode): void {
    this.setMode(mode);
    this.lastX = x;
    this.lastZ = z;
    this.lastRadius = radius;
    this.group.visible = true;
    this.drape(x, z, radius);
  }

  /** Re-drape at the last hovered position (e.g. while terrain rises/falls beneath the cursor). */
  refreshHeight(): void {
    if (!this.group.visible || this.lastRadius <= 0) return;
    this.drape(this.lastX, this.lastZ, this.lastRadius);
  }

  hide(): void {
    this.group.visible = false;
  }

  private drape(cx: number, cz: number, radius: number): void {
    const field = getGround();
    const maxCoord = DEFAULT_GRID_SIZE * CELL_SIZE;
    const heightAt = (px: number, pz: number) => {
      if (!field) return 0;
      const clampedX = Math.max(0, Math.min(maxCoord, px));
      const clampedZ = Math.max(0, Math.min(maxCoord, pz));
      return field.heightAt(clampedX, clampedZ);
    };

    const centerY = heightAt(cx, cz);
    this.centerDot.position.set(cx, centerY + 0.1, cz);

    const outerPos = this.outerLine.geometry.attributes.position as THREE.BufferAttribute;
    const innerPos = this.innerLine.geometry.attributes.position as THREE.BufferAttribute;
    const fillPos = this.fillMesh.geometry.attributes.position as THREE.BufferAttribute;

    fillPos.setXYZ(0, cx, centerY + 0.05, cz);

    const innerR = radius * INNER_RING_RATIO;
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);

      const ox = cx + cos * radius;
      const oz = cz + sin * radius;
      const oy = heightAt(ox, oz);
      outerPos.setXYZ(i, ox, oy + 0.09, oz);
      fillPos.setXYZ(i + 1, ox, oy + 0.05, oz);

      const ix = cx + cos * innerR;
      const iz = cz + sin * innerR;
      const iy = heightAt(ix, iz);
      innerPos.setXYZ(i, ix, iy + 0.08, iz);
    }

    outerPos.needsUpdate = true;
    innerPos.needsUpdate = true;
    fillPos.needsUpdate = true;
    this.outerLine.geometry.computeBoundingSphere();
    this.innerLine.geometry.computeBoundingSphere();
    this.fillMesh.geometry.computeBoundingSphere();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.outerLine.geometry.dispose();
    this.innerLine.geometry.dispose();
    this.fillMesh.geometry.dispose();
    this.centerDot.geometry.dispose();
    this.outerMat.dispose();
    this.innerMat.dispose();
    this.fillMat.dispose();
    this.dotMat.dispose();
  }
}
