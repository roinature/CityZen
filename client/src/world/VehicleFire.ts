import * as THREE from 'three';

/** Per-vehicle fire, smoke and detonation. All resources belong to this instance. */
export class VehicleFire {
  readonly group = new THREE.Group();
  private texture: THREE.CanvasTexture;
  private flames: THREE.Sprite[] = [];
  private smoke: THREE.Sprite[] = [];
  private burst: THREE.Sprite[] = [];
  private sparks: THREE.Sprite[] = [];
  private light = new THREE.PointLight(0xff8a30, 0, 1.3, 2);
  private time = 0;
  private blastAge = -1;
  private size: number;

  constructor(model: THREE.Object3D) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(255,255,255,1)'); gradient.addColorStop(.3, 'rgba(255,255,255,.85)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 32, 32); this.texture = new THREE.CanvasTexture(canvas);
    model.updateWorldMatrix(true, true);
    const inverse = model.matrixWorld.clone().invert(), bounds = new THREE.Box3();
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow' || o.userData.damageSmoke || o.userData.occupant) return;
      o.geometry.computeBoundingBox();
      bounds.union(o.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld)));
    });
    const scale = model.getWorldScale(new THREE.Vector3());
    const extent = bounds.isEmpty() ? new THREE.Vector3(.5, .2, .2) : bounds.getSize(new THREE.Vector3());
    this.size = THREE.MathUtils.clamp(Math.max(extent.x * scale.x, extent.z * scale.z), .18, 1.8);
    if (!bounds.isEmpty()) this.group.position.set((bounds.min.x + bounds.max.x) / 2, bounds.min.y + extent.y * .65, (bounds.min.z + bounds.max.z) / 2);
    this.group.scale.set(1 / (scale.x || 1), 1 / (scale.y || 1), 1 / (scale.z || 1));
    this.group.name = 'vehicle-fire'; this.group.userData.damageSmoke = true;
    const sprite = (color: number, glow: boolean) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, color, transparent: true, depthWrite: false, opacity: 0, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending }));
      s.userData.damageSmoke = true; s.visible = false; s.renderOrder = glow ? 2 : 0; this.group.add(s); return s;
    };
    for (let i = 0; i < 10; i++) this.flames.push(sprite(i % 3 ? 0xff751b : 0xffdf6a, true));
    for (let i = 0; i < 16; i++) this.smoke.push(sprite(0x25231f, false));
    for (let i = 0; i < 8; i++) this.burst.push(sprite(i ? 0xff7015 : 0xffefb0, true));
    for (let i = 0; i < 12; i++) this.sparks.push(sprite(0xffc45c, true));
    this.group.add(this.light); model.add(this.group);
  }

  detonate(): void { if (this.blastAge < 0) this.blastAge = 0; }

  /** True once the wreck's last smoke has dissipated. */
  update(dt: number): boolean {
    this.time += dt;
    if (this.blastAge >= 0) this.blastAge += dt;
    const age = this.blastAge, size = this.size;
    const burning = age < 0 ? 1 : Math.max(0, 1 - age / 5);
    this.flames.forEach((s, i) => {
      const life = (this.time * 1.8 + i / this.flames.length) % 1;
      s.visible = burning > 0;
      s.position.set(Math.sin(i * 5.7) * size * .24, life * size * .62, Math.cos(i * 3.1) * size * .17);
      s.scale.set(size * (.22 + .12 * Math.sin(i + this.time * 21)), size * (.25 + life * .6), 1);
      s.material.opacity = (1 - life) * burning * .9;
    });
    this.smoke.forEach((s, i) => {
      const life = (this.time * .35 + i / this.smoke.length) % 1;
      s.visible = true;
      s.position.set(Math.sin(i * 2.4) * size * .15 + life * size * .35, size * (.1 + life * 1.9), Math.cos(i * 1.7) * size * .17);
      s.scale.setScalar(size * (.25 + life * .85));
      s.material.opacity = (1 - life) * .7 * (age < 0 ? 1 : Math.max(0, 1 - age / 12));
    });
    this.burst.forEach((s, i) => {
      s.visible = age >= 0 && age < .5;
      if (!s.visible) return;
      const angle = i * 2.39996;
      s.position.set(Math.cos(angle) * age * size, age * size * .8, Math.sin(angle) * age * size);
      s.scale.setScalar(size * (i ? .8 : 1.35) * (.6 + age * 2));
      s.material.opacity = Math.max(0, 1 - age / .5);
    });
    this.sparks.forEach((s, i) => {
      s.visible = age >= 0 && age < .85;
      if (!s.visible) return;
      const angle = i * 2.39996, speed = size * (1.3 + (i % 3) * .35);
      s.position.set(Math.cos(angle) * speed * age, size * .2 + speed * age - 1.4 * age * age, Math.sin(angle) * speed * age);
      s.scale.setScalar(size * .035); s.material.opacity = 1 - age / .85;
    });
    this.light.intensity = age >= 0 && age < .35 ? 2.5 * (1 - age / .35) : burning * (.3 + .12 * Math.sin(this.time * 29));
    return age >= 12;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of [...this.flames, ...this.smoke, ...this.burst, ...this.sparks]) s.material.dispose();
    this.texture.dispose(); this.light.dispose();
  }
}
