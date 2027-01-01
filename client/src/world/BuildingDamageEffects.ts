import * as THREE from 'three';
import { buildingFootprint, BUILDING_COLLAPSE_SECONDS, CELL_SIZE, type PlacedBuilding } from '@cityzen/shared';
import { VehicleFire } from './VehicleFire.js';

interface Mark {
  group: THREE.Group; debris: THREE.Group; back: THREE.Sprite; fill: THREE.Sprite; dust: THREE.Sprite[];
  fire: VehicleFire | null; phase: 'damaged' | 'burning' | 'collapsing' | 'ruin'; age: number;
  site: string; x: number; z: number; w: number; d: number; y: number; height: number; damage: number;
}
/** Damage/fire are authoritative; the flame, collapse dust and temporary rubble are scenery. */
export class BuildingDamageEffects {
  readonly group = new THREE.Group();
  private marks = new Map<string, Mark>();
  private debris = new THREE.BoxGeometry(1, 1, 1);
  private soot = new THREE.MeshBasicMaterial({ color: 0x302c27, transparent: true, opacity: .7, depthWrite: false });
  private stone = new THREE.MeshStandardMaterial({ color: 0x514c43, roughness: 1 });
  private dustTexture: THREE.CanvasTexture | null = null;
  constructor() { this.group.name = 'building-blast-damage'; }

  sync(buildings: readonly PlacedBuilding[], ground: (x: number, z: number) => number, roof: (x: number, z: number) => number, boundsOf?: (b: PlacedBuilding) => THREE.Box3 | null): void {
    const keep = new Set<string>();
    for (const b of buildings) {
      if (!b.blastDamage) continue;
      keep.add(b.id);
      const f = buildingFootprint(b), site = `${f.x},${f.z},${f.w},${f.d}`;
      let mark = this.marks.get(b.id);
      if (mark && (mark.site !== site || mark.phase === 'ruin')) { this.remove(b.id); mark = undefined; }
      if (!mark) {
        // Imported buildings can stand away from their logical cell centre; use their drawn geometry, never a yard tree's collider.
        const bounds = boundsOf?.(b), centre = bounds?.getCenter(new THREE.Vector3()), size = bounds?.getSize(new THREE.Vector3());
        const x = centre ? centre.x / CELL_SIZE : f.x + f.w / 2, z = centre ? centre.z / CELL_SIZE : f.z + f.d / 2;
        const w = size ? size.x / CELL_SIZE : f.w, d = size ? size.z / CELL_SIZE : f.d;
        const group = new THREE.Group(), debris = new THREE.Group(), y = ground(x, z), height = Math.max(.2, (bounds ? bounds.max.y : roof(x, z)) - y);
        group.name = `damage-${b.id}`; group.position.set(x * CELL_SIZE, y, z * CELL_SIZE);
        const stain = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * .46 * CELL_SIZE, 16), this.soot);
        stain.rotation.x = -Math.PI / 2; stain.position.y = .045; group.add(stain, debris);
        for (let i = 0; i < 30; i++) {
          const piece = new THREE.Mesh(this.debris, this.stone); piece.rotation.set(i * .3, i * 2.39996, .2); debris.add(piece);
        }
        const back = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x171a17 })); back.position.y = height + .12; back.scale.set(.44, .055, 1); group.add(back);
        const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe6b54c })); fill.position.set(0, height + .12, .001); fill.renderOrder = 1; group.add(fill);
        mark = { group, debris, back, fill, dust: [], fire: null, phase: 'damaged', age: 0, site, x, z, w, d, y, height, damage: b.blastDamage };
        this.marks.set(b.id, mark); this.group.add(group);
      }
      mark.damage = b.blastDamage;
      mark.fill.scale.set(.4 * Math.max(0, 1 - b.blastDamage), .03, 1);
      mark.fill.material.color.setHex(b.blastDamage >= .65 ? 0xe35438 : 0xe6b54c);
      if (b.blastFire && mark.phase === 'damaged') {
        // A temporary bounds mesh places flames across the facade/roof, then is freed immediately.
        const bounds = new THREE.Mesh(new THREE.BoxGeometry(mark.w * CELL_SIZE, mark.height, mark.d * CELL_SIZE), this.soot);
        const host = new THREE.Group(); bounds.position.y = mark.height / 2; host.add(bounds); mark.group.add(host);
        mark.fire = new VehicleFire(host); mark.fire.group.name = 'building-fire';
        host.remove(bounds); bounds.geometry.dispose(); mark.phase = 'burning';
      }
      if (b.blastFire?.collapsing && mark.phase !== 'collapsing') {
        mark.phase = 'collapsing'; mark.age = Math.max(0, BUILDING_COLLAPSE_SECONDS - b.blastFire.remaining); this.addDust(mark);
      }
      if (!b.blastFire && mark.phase !== 'damaged') {
        mark.fire?.dispose(); mark.fire = null; mark.phase = 'damaged'; mark.age = 0;
        for (const s of mark.dust) { s.removeFromParent(); s.material.dispose(); } mark.dust = [];
      }
    }
    for (const [id, mark] of this.marks) {
      if (keep.has(id) || mark.phase === 'ruin') continue;
      if (mark.phase === 'damaged') this.remove(id);
      else { mark.phase = 'ruin'; mark.age = 0; mark.fire?.dispose(); mark.fire = null; mark.back.visible = mark.fill.visible = false; this.addDust(mark); }
    }
    // Ruins are temporary cosmetic scenery and never become new obstacles.
    const ruins = [...this.marks].filter(([, m]) => m.phase === 'ruin');
    for (const [id] of ruins.slice(0, Math.max(0, ruins.length - 32))) this.remove(id);
  }

  collapseProgress(id: string): number { const m = this.marks.get(id); return m?.phase === 'collapsing' ? Math.min(1, m.age / BUILDING_COLLAPSE_SECONDS) : 0; }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const [id, m] of this.marks) {
      m.age += dt; m.fire?.update(dt);
      const collapsing = m.phase === 'collapsing', ruin = m.phase === 'ruin';
      const p = collapsing ? this.collapseProgress(id) : ruin ? 1 : 0;
      if (m.fire) m.fire.group.position.y = m.height * .65 * (1 - p * .9);
      m.debris.children.forEach((o, i) => {
        const piece = o as THREE.Mesh, angle = i * 2.39996;
        piece.visible = p > 0 || i < Math.ceil(m.damage * 18);
        const radius = p ? .12 + (i % 7) / 9 : .5;
        piece.position.set(Math.cos(angle) * m.w * radius, .045 + p * (.025 + (i % 4) * .018), Math.sin(angle) * m.d * radius);
        const size = p ? .07 + (i % 4) * .025 : .04 + (i % 3) * .012;
        piece.scale.set(size * Math.min(2, m.w), size * .65, size * Math.min(2, m.d));
      });
      m.dust.forEach((s, i) => {
        const t = collapsing ? m.age : m.age + BUILDING_COLLAPSE_SECONDS;
        const angle = i * 2.39996, size = Math.max(m.w, m.d) * .2;
        s.position.set(Math.cos(angle) * (size + t * .1), .08 + t * .16 + (i % 3) * .04, Math.sin(angle) * (size + t * .1));
        s.scale.setScalar(size + t * .25);
        s.material.opacity = Math.max(0, 1 - t / 5) * Math.min(1, t * 4) * .4;
        s.visible = s.material.opacity > 0;
      });
      if (ruin && m.age > 42) m.group.scale.y = Math.max(0, (45 - m.age) / 3);
      if (ruin && m.age >= 45) this.remove(id);
    }
  }

  private addDust(m: Mark): void {
    if (m.dust.length) return;
    if (!this.dustTexture) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32; const ctx = canvas.getContext('2d')!;
      const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 16); g.addColorStop(0, 'white'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
      this.dustTexture = new THREE.CanvasTexture(canvas);
    }
    for (let i = 0; i < 14; i++) { const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dustTexture, color: 0xaaa08b, transparent: true, opacity: 0, depthWrite: false })); m.dust.push(sprite); m.group.add(sprite); }
  }
  private remove(id: string): void {
    const mark = this.marks.get(id); if (!mark) return;
    mark.fire?.dispose(); mark.group.removeFromParent();
    mark.group.traverse(o => { if (o instanceof THREE.Sprite) o.material.dispose(); if (o instanceof THREE.Mesh && o.geometry !== this.debris) o.geometry.dispose(); });
    this.marks.delete(id);
  }
  clear(): void { for (const id of this.marks.keys()) this.remove(id); this.dustTexture?.dispose(); this.dustTexture = null; }
}
