import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import {
  TUNNEL_CLEARANCE,
  TUNNEL_SHELL_THICKNESS,
  TUNNEL_SPRING_HEIGHT as SPRING_Y,
  TUNNEL_WALL_INSET,
  tunnelFloorAt,
  type TunnelRun,
} from './bridgeDeck.js';
import type { Obstacle } from './explore/ObstacleMap.js';

const PORTAL_DEPTH = 0.22;
const PORTAL_SHOULDER = 0.34;
/** Number of arch segments around the semicircular vault. */
const ARCH_SEGMENTS = 10;

/**
 * Renders 3D hill tunnel structures for every auto-detected TunnelRun:
 * - Stone/concrete arched portal headwalls with coping cornice & flared wing walls
 * - Dark vaulted interior barrel lining + concrete safety curbs + outer seal shell
 * - Spaced warm emissive ceiling light strips (brighter at night, always softly lit)
 */
export class TunnelStructures {
  readonly group = new THREE.Group();
  readonly obstacles: Obstacle[] = [];
  private lightMats: THREE.MeshStandardMaterial[] = [];
  private night = 0;

  constructor() {
    this.group.name = 'tunnel-structures';
  }

  rebuild(runs: readonly TunnelRun[], baseTerrain: HeightField | null): void {
    this.clear();
    if (!runs.length) return;

    const portalMat = new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.88, metalness: 0.04 });
    const copingMat = new THREE.MeshStandardMaterial({ color: 0xb6b0a4, roughness: 0.82, metalness: 0.04 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x87837a, roughness: 0.9, metalness: 0.04 });
    const linerMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
    const outerShellMat = new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.95, metalness: 0.03 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x7c8085, roughness: 0.88 });
    const markerMat = new THREE.MeshStandardMaterial({ color: 0xf0be32, roughness: 0.5, metalness: 0.1 });
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffd78c,
      emissiveIntensity: 0.95 + this.night * 0.9,
      roughness: 0.35,
    });
    lightMat.name = 'tunnel-light';
    this.lightMats.push(lightMat);

    const terrainAt = (x: number, z: number) => (baseTerrain ? baseTerrain.heightAt(x, z) : 0);

    for (const run of runs) {
      const tunnelGroup = new THREE.Group();
      const halfLen = run.length * 0.5;
      const halfW = run.width * 0.5;
      const innerW = halfW - TUNNEL_WALL_INSET;
      const crownY = TUNNEL_CLEARANCE;
      const archRise = crownY - SPRING_Y;

      const midX = run.alongX ? run.start + halfLen : run.across + halfW;
      const midZ = run.alongX ? run.across + halfW : run.start + halfLen;
      const midY = (run.startY + run.endY) * 0.5;

      tunnelGroup.position.set(midX * CELL_SIZE, midY, midZ * CELL_SIZE);
      if (!run.alongX) tunnelGroup.rotation.y = -Math.PI / 2;

      const barrelLen = run.length * CELL_SIZE;
      const slope = (run.endY - run.startY) / barrelLen;

      // Shear in Y so the bore follows the floor while the portal planes stay vertical.
      const barrel = new THREE.Group();
      barrel.matrixAutoUpdate = false;
      barrel.matrix.set(1, 0, 0, 0, slope, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

      const outerW = innerW + TUNNEL_SHELL_THICKNESS;
      const outerTop = crownY + TUNNEL_SHELL_THICKNESS;

      const barrelShape = new THREE.Shape();
      // Outer rectangle-plus-arch profile (in Z-Y plane; ExtrudeGeometry extrudes along +Z, then we rotate to X).
      barrelShape.moveTo(-outerW, -0.06);
      barrelShape.lineTo(outerW, -0.06);
      barrelShape.lineTo(outerW, SPRING_Y);
      for (let i = 0; i <= ARCH_SEGMENTS; i++) {
        const theta = (i / ARCH_SEGMENTS) * Math.PI;
        barrelShape.lineTo(
          Math.cos(theta) * outerW,
          SPRING_Y + Math.sin(theta) * (outerTop - SPRING_Y),
        );
      }
      barrelShape.lineTo(-outerW, -0.06);

      // Inner hollow arch cutout
      const hole = new THREE.Path();
      hole.moveTo(-innerW, -0.02);
      hole.lineTo(-innerW, SPRING_Y);
      for (let i = ARCH_SEGMENTS; i >= 0; i--) {
        const theta = (i / ARCH_SEGMENTS) * Math.PI;
        hole.lineTo(
          Math.cos(theta) * innerW,
          SPRING_Y + Math.sin(theta) * archRise,
        );
      }
      hole.lineTo(innerW, -0.02);
      hole.lineTo(-innerW, -0.02);
      barrelShape.holes.push(hole);

      const barrelGeo = new THREE.ExtrudeGeometry(barrelShape, {
        depth: barrelLen,
        bevelEnabled: false,
        curveSegments: 1,
      });
      // Center along extrusion axis, then rotate so extrusion runs along local X.
      barrelGeo.translate(0, 0, -barrelLen / 2);
      barrelGeo.rotateY(Math.PI / 2);
      const barrelMesh = new THREE.Mesh(barrelGeo, outerShellMat);
      barrelMesh.castShadow = true;
      barrelMesh.receiveShadow = true;
      barrel.add(barrelMesh);

      // Dark inner liner ribbon just inside the vault so the interior looks like lined concrete.
      const linerGeo = this.buildVaultLinerGeometry(barrelLen, innerW - 0.002, SPRING_Y, archRise);
      const linerMesh = new THREE.Mesh(linerGeo, linerMat);
      linerMesh.receiveShadow = true;
      barrel.add(linerMesh);

      // Sidewalk safety curbs along both inner walls.
      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(barrelLen, 0.036, 0.055), curbMat);
        curb.position.set(0, 0.018, side * (innerW - 0.028));
        curb.receiveShadow = true;
        barrel.add(curb);
      }

      // ── 2. Spaced Warm Ceiling Light Strips ──────────────────────────
      const lightSpacing = 1.4;
      const lightCount = Math.max(1, Math.floor(barrelLen / lightSpacing));
      for (let i = 0; i < lightCount; i++) {
        const lx = -barrelLen / 2 + ((i + 0.5) / lightCount) * barrelLen;
        const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.075), lightMat);
        fixture.position.set(lx, crownY - 0.016, 0);
        barrel.add(fixture);
      }

      tunnelGroup.add(barrel);

      // Both portal openings meet the ends of the lined bore.
      for (const end of [-1, 1] as const) {
        const alongEdge = end === -1 ? run.start : run.start + run.length;
        const floorY = tunnelFloorAt(run, alongEdge);
        const sampleX = run.alongX ? alongEdge : run.across + halfW;
        const sampleZ = run.alongX ? run.across + halfW : alongEdge;
        const hillAbove = Math.max(0, terrainAt(sampleX, sampleZ) - floorY);
        const headwallTop = Math.max(crownY + 0.24, Math.min(crownY + 0.65, hillAbove + 0.16));
        const headHalfW = halfW + PORTAL_SHOULDER;
        const headDepth = PORTAL_DEPTH;

        const portalGroup = new THREE.Group();
        portalGroup.position.x = end * halfLen * CELL_SIZE;

        // The passage opens through the bottom edge of the headwall contour.
        const faceShape = new THREE.Shape();
        faceShape.moveTo(-headHalfW, -0.08);
        faceShape.lineTo(-innerW, -0.08);
        faceShape.lineTo(-innerW, SPRING_Y);
        for (let i = ARCH_SEGMENTS - 1; i > 0; i--) {
          const theta = (i / ARCH_SEGMENTS) * Math.PI;
          faceShape.lineTo(Math.cos(theta) * innerW, SPRING_Y + Math.sin(theta) * archRise);
        }
        faceShape.lineTo(innerW, SPRING_Y);
        faceShape.lineTo(innerW, -0.08);
        faceShape.lineTo(headHalfW, -0.08);
        faceShape.lineTo(headHalfW, headwallTop);
        faceShape.lineTo(-headHalfW, headwallTop);
        faceShape.closePath();

        const faceGeo = new THREE.ExtrudeGeometry(faceShape, {
          depth: headDepth,
          bevelEnabled: false,
          curveSegments: 1,
        });
        faceGeo.translate(0, 0, -headDepth / 2);
        faceGeo.rotateY(Math.PI / 2);
        const faceMesh = new THREE.Mesh(faceGeo, portalMat);
        faceMesh.castShadow = true;
        faceMesh.receiveShadow = true;
        portalGroup.add(faceMesh);

        // Top stone coping cornice beam across the portal headwall
        const coping = new THREE.Mesh(
          new THREE.BoxGeometry(headDepth + 0.06, 0.055, headHalfW * 2 + 0.08),
          copingMat,
        );
        coping.position.set(0, headwallTop + 0.025, 0);
        coping.castShadow = true;
        coping.receiveShadow = true;
        portalGroup.add(coping);

        // Reflective yellow safety markers on the portal pilasters
        for (const side of [-1, 1]) {
          const marker = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.03), markerMat);
          marker.position.set(end * (headDepth / 2 + 0.012), 0.11, side * (innerW + 0.055));
          portalGroup.add(marker);
        }

        // Retaining cut walls along both sides of the portal approach, sealing the hillside cut cleanly
        const wingLen = 0.7;
        const wingH0 = headwallTop * 0.96;
        const wingH1 = 0.08;
        for (const side of [-1, 1]) {
          const wingShape = new THREE.Shape();
          wingShape.moveTo(0, -0.08);
          wingShape.lineTo(wingLen, -0.08);
          wingShape.lineTo(wingLen, wingH1);
          wingShape.lineTo(0, wingH0);
          wingShape.closePath();

          const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
            depth: 0.14,
            bevelEnabled: false,
          });
          wingGeo.translate(0, 0, -0.07);
          const wing = new THREE.Mesh(wingGeo, wingMat);
          wing.position.set(end * (headDepth / 2 - 0.04), 0, side * (halfW + 0.05));
          wing.rotation.y = end === 1 ? 0 : Math.PI;
          wing.castShadow = true;
          wing.receiveShadow = true;
          portalGroup.add(wing);
        }

        barrel.add(portalGroup);
        this.addSideObstacles(run, alongEdge - headDepth / 2, alongEdge + headDepth / 2, headHalfW, headwallTop);
      }

      for (let along = run.start; along < run.start + run.length; along++) {
        this.addSideObstacles(run, along, along + 1, outerW, crownY);
      }

      this.group.add(tunnelGroup);
    }
  }

  private addSideObstacles(run: TunnelRun, start: number, end: number, outerHalfWidth: number, height: number): void {
    const center = run.across + run.width / 2;
    const innerHalfWidth = run.width / 2 - TUNNEL_WALL_INSET;
    const y0 = tunnelFloorAt(run, start);
    const y1 = tunnelFloorAt(run, end);
    const bottom = (Math.min(y0, y1) - 0.08) / CELL_SIZE;
    const top = (Math.max(y0, y1) + height) / CELL_SIZE;
    for (const [lo, hi] of [
      [center - outerHalfWidth, center - innerHalfWidth],
      [center + innerHalfWidth, center + outerHalfWidth],
    ]) {
      this.obstacles.push(run.alongX
        ? { x0: start, x1: end, z0: lo, z1: hi, bottom, base: bottom, top: top - bottom }
        : { x0: lo, x1: hi, z0: start, z1: end, bottom, base: bottom, top: top - bottom });
    }
  }

  /** Builds a clean vaulted inner liner mesh spanning local X ∈ [-len/2, +len/2]. */
  private buildVaultLinerGeometry(
    len: number,
    halfW: number,
    springY: number,
    archRise: number,
  ): THREE.BufferGeometry {
    const profile: [number, number][] = [
      [-halfW, 0],
      [-halfW, springY],
    ];
    for (let i = ARCH_SEGMENTS - 1; i >= 1; i--) {
      const theta = (i / ARCH_SEGMENTS) * Math.PI;
      profile.push([Math.cos(theta) * halfW, springY + Math.sin(theta) * archRise]);
    }
    profile.push([halfW, springY], [halfW, 0]);

    const verts: number[] = [];
    const x0 = -len / 2;
    const x1 = len / 2;
    for (let i = 0; i < profile.length - 1; i++) {
      const [z0, y0] = profile[i];
      const [z1, y1] = profile[i + 1];
      verts.push(
        x0, y0, z0, x1, y0, z0, x1, y1, z1,
        x0, y0, z0, x1, y1, z1, x0, y1, z1,
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    return geo;
  }

  setNight(night: number): void {
    this.night = night;
    for (const mat of this.lightMats) {
      mat.emissiveIntensity = 0.95 + night * 0.9;
    }
  }

  clear(): void {
    this.obstacles.length = 0;
    this.lightMats = [];
    const materials = new Set<THREE.Material>();
    this.group.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) materials.add(m);
      }
    });
    for (const m of materials) m.dispose();
    this.group.clear();
  }

  dispose(): void {
    this.clear();
  }
}
