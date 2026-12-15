import * as THREE from 'three';

/**
 * A procedural sport cruiser: a lofted deep-V hull with flared bow and boot
 * stripe, teak decks, raked cabin with tinted glass, hardtop on a radar arch,
 * cockpit seating, bow rails, swim platform, and twin outboards on the transom.
 *
 * Local frame: +X bow, +Y up, +Z starboard, waterline at Y = 0. Units are cells.
 * The engines' propeller hubs are tagged `propeller` so spray can be emitted there.
 */
export function buildYacht(group: THREE.Group, length: number, beam: number, glass: THREE.Material): void {
  const L = length, B = beam;
  const stern = -L * 0.5, bow = L * 0.5;
  const white = mat(0xf7f8fa, 0.45);
  const cream = mat(0xece3cf, 0.8);
  const teak = mat(0xa0703f, 0.85);
  const steel = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.25, metalness: 0.85 });
  const dark = mat(0x1c2430, 0.5);
  const navy = mat(0x13294b, 0.5);

  // ── Hull: stations along the length, each a deep-V section. ──
  const N = 14;
  const stations: Array<{ x: number; w: number; sheer: number; chineW: number; chineY: number; keel: number }> = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N; // 0 stern → 1 bow
    const x = stern + t * L;
    // Full beam through the aft two thirds, then a fine entry to a sharp stem.
    const plan = t < 0.55 ? 1 - 0.06 * (1 - t / 0.55) ** 2 : Math.cos(((t - 0.55) / 0.45) * Math.PI / 2) ** 0.75;
    const w = (B / 2) * Math.max(plan, 0.0001);
    const sheer = 0.07 + 0.045 * t ** 2.2; // sweeping sheer line up to the bow
    const chineW = w * (0.86 - 0.25 * Math.max(0, t - 0.5));
    const chineY = -0.004 + 0.03 * Math.max(0, t - 0.55) / 0.45;
    const keel = -0.032 - 0.012 * Math.sin(t * Math.PI * 0.9) + 0.05 * Math.max(0, t - 0.8) / 0.2;
    stations.push({ x, w, sheer, chineW, chineY, keel });
  }
  const pos: number[] = [];
  const col: number[] = [];
  const topside = new THREE.Color(0xfafcff);
  const stripe = new THREE.Color(0x13294b);
  const bottom = new THREE.Color(0x7a1f1f);
  const tri = (a: number[], b: number[], c: number[]) => {
    pos.push(...a, ...b, ...c);
    const y = (a[1] + b[1] + c[1]) / 3;
    const color = y < 0.004 ? bottom : y < 0.028 ? stripe : topside;
    for (let k = 0; k < 3; k++) col.push(color.r, color.g, color.b);
  };
  // Profile of one side: sheer → stripe top → stripe bottom → chine → keel.
  const ring = (s: typeof stations[number], side: number): number[][] => {
    const yTop = s.sheer;
    const flare = s.w;
    return [
      [s.x, yTop, side * flare],
      [s.x, 0.03, side * (flare * 0.97)],
      [s.x, 0.005, side * (flare * 0.94)],
      [s.x, s.chineY, side * s.chineW],
      [s.x, s.keel, 0],
    ];
  };
  for (let i = 0; i < N; i++) {
    for (const side of [1, -1]) {
      const a = ring(stations[i], side), b = ring(stations[i + 1], side);
      for (let k = 0; k < a.length - 1; k++) {
        if (side > 0) {
          tri(a[k], b[k], b[k + 1]);
          tri(a[k], b[k + 1], a[k + 1]);
        } else {
          tri(a[k], b[k + 1], b[k]);
          tri(a[k], a[k + 1], b[k + 1]);
        }
      }
    }
  }
  // Transom: a flat stern face closing both sides.
  const s0 = stations[0];
  const port = ring(s0, -1), stbd = ring(s0, 1);
  for (let k = 0; k < port.length - 1; k++) {
    tri(port[k], stbd[k], stbd[k + 1]);
    tri(port[k], stbd[k + 1], port[k + 1]);
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, flatShading: true, side: THREE.DoubleSide,
  }));
  // Nothing on a yacht casts a shadow: it moves, and a moving caster redraws the shadow map every frame (see ShadowCache).
  hull.name = 'yacht-hull';
  group.add(hull);

  // ── Deck: teak inlay inside a white gunwale cap. ──
  const deckShape = new THREE.Shape();
  const capShape = new THREE.Shape();
  stations.forEach((s, i) => (i ? capShape.lineTo(s.x, s.w) : capShape.moveTo(s.x, s.w)));
  for (let i = N; i >= 0; i--) capShape.lineTo(stations[i].x, -stations[i].w);
  stations.forEach((s, i) => {
    const inset = Math.max(0, s.w - 0.012);
    return i ? deckShape.lineTo(s.x + 0.004, inset) : deckShape.moveTo(s.x + 0.008, inset);
  });
  for (let i = N; i >= 0; i--) deckShape.lineTo(stations[i].x + 0.004, -Math.max(0, stations[i].w - 0.012));
  const deckAt = (x: number) => {
    const t = THREE.MathUtils.clamp((x - stern) / L, 0, 1);
    return 0.07 + 0.045 * t ** 2.2;
  };
  // Decks follow the sheer: build them as a flat shape and bend the vertices.
  const bend = (geo: THREE.BufferGeometry, lift: number) => {
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, deckAt(p.getX(i)) + lift + p.getY(i));
    geo.computeVertexNormals();
    return geo;
  };
  const cap = new THREE.Mesh(bend(new THREE.ShapeGeometry(capShape), 0.0005), white);
  group.add(cap);
  const deck = new THREE.Mesh(bend(new THREE.ShapeGeometry(deckShape), 0.0015), teak);
  group.add(deck);
  // Teak seams on the foredeck.
  for (let i = -2; i <= 2; i++) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(L * 0.22, 0.001, 0.0016), dark);
    seam.position.set(L * 0.26, deckAt(L * 0.26) + 0.003, i * B * 0.07);
    group.add(seam);
  }

  // ── Cabin: a raked superstructure extruded from its side profile. ──
  const deckMid = deckAt(0);
  const cabinW = B * 0.7;
  const profile = new THREE.Shape();
  profile.moveTo(-L * 0.17, 0);
  profile.lineTo(L * 0.2, 0);
  profile.lineTo(L * 0.2, 0.012);
  profile.lineTo(L * 0.04, 0.072);
  profile.lineTo(-L * 0.13, 0.076);
  profile.lineTo(-L * 0.17, 0.06);
  profile.lineTo(-L * 0.17, 0);
  const cabinGeo = new THREE.ExtrudeGeometry(profile, { depth: cabinW, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  cabinGeo.translate(0, 0, -cabinW / 2);
  const cabin = new THREE.Mesh(cabinGeo, white);
  cabin.position.set(0, deckMid, 0);
  group.add(cabin);

  // Raked windshield: a dark pane laid along the cabin's sloped front.
  const rakeLen = Math.hypot(L * 0.16, 0.06);
  const wind = new THREE.Mesh(new THREE.BoxGeometry(rakeLen * 0.86, 0.003, cabinW * 0.94), glass);
  wind.position.set(L * 0.12, deckMid + 0.044, 0);
  wind.rotation.z = -Math.atan2(0.06, L * 0.16);
  group.add(wind);
  // Mullion down the windshield centre.
  const mullion = new THREE.Mesh(new THREE.BoxGeometry(rakeLen * 0.86, 0.005, 0.006), white);
  mullion.position.copy(wind.position).y += 0.002;
  mullion.rotation.z = wind.rotation.z;
  group.add(mullion);
  // Long tinted side windows on the cabin, tapering forward.
  for (const side of [1, -1]) {
    // The port pane is drawn mirrored and turned to face outward, keeping its front face out.
    const shape = new THREE.Shape();
    shape.moveTo(side * -L * 0.14, 0.03);
    shape.lineTo(side * L * 0.05, 0.03);
    shape.lineTo(side * L * 0.01, 0.058);
    shape.lineTo(side * -L * 0.12, 0.06);
    shape.lineTo(side * -L * 0.14, 0.03);
    const win = new THREE.Mesh(new THREE.ShapeGeometry(shape), glass);
    win.position.set(0, deckMid, side * (cabinW / 2 + 0.0075));
    if (side < 0) win.rotation.y = Math.PI;
    group.add(win);
    // Hull portlights near the bow.
    for (const px of [L * 0.18, L * 0.26]) {
      const port = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.026, 2, 6), glass);
      port.rotation.z = Math.PI / 2;
      const t = (px - stern) / L;
      const w = (B / 2) * Math.cos(((t - 0.55) / 0.45) * Math.PI / 2) ** 0.75;
      port.position.set(px, 0.058, side * (w * 0.985 + 0.002));
      group.add(port);
    }
  }

  // ── Cockpit: seating, helm, and a hardtop on a radar arch. ──
  const cockpitDeck = deckAt(-L * 0.3);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(L * 0.07, 0.024, B * 0.74), cream);
  bench.position.set(-L * 0.4, cockpitDeck + 0.014, 0);
  group.add(bench);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, B * 0.74), cream);
  backrest.position.set(-L * 0.44, cockpitDeck + 0.035, 0);
  group.add(backrest);
  for (const side of [1, -1]) {
    const sideSeat = new THREE.Mesh(new THREE.BoxGeometry(L * 0.14, 0.022, B * 0.14), cream);
    sideSeat.position.set(-L * 0.3, cockpitDeck + 0.013, side * B * 0.3);
    group.add(sideSeat);
  }
  const helmSeat = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.034), cream);
  helmSeat.position.set(-L * 0.215, cockpitDeck + 0.022, B * 0.16);
  group.add(helmSeat);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 6, 14), dark);
  wheel.position.set(-L * 0.175, deckMid + 0.05, B * 0.16);
  wheel.rotation.y = Math.PI / 2;
  wheel.rotation.x = 0.5;
  group.add(wheel);

  // Radar arch legs with the hardtop and its gear.
  const archX = -L * 0.2;
  for (const side of [1, -1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.085, 0.01), white);
    leg.position.set(archX - 0.006, deckMid + 0.07, side * B * 0.33);
    leg.rotation.z = -0.25;
    group.add(leg);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 0.3, 0.008, B * 0.76), white);
  roof.position.set(archX - L * 0.07, deckMid + 0.114, 0);
  group.add(roof);
  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(L * 0.302, 0.003, B * 0.762), navy);
  roofTrim.position.set(roof.position.x, roof.position.y - 0.004, 0);
  group.add(roofTrim);
  const radar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 14), white);
  radar.position.set(archX - 0.01, roof.position.y + 0.01, 0);
  group.add(radar);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0022, 0.09, 5), steel);
  antenna.position.set(archX - 0.05, roof.position.y + 0.045, -B * 0.25);
  antenna.rotation.z = 0.35;
  group.add(antenna);
  const mastLight = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffee, emissiveIntensity: 0.6 }));
  mastLight.position.set(archX + 0.03, roof.position.y + 0.008, 0);
  group.add(mastLight);

  // ── Bow rail: stainless stanchions and a top rail from the cabin to the stem. ──
  const railY = 0.028;
  const railPts: THREE.Vector3[] = [];
  for (let i = Math.round(N * 0.6); i <= N; i++) {
    const s = stations[i];
    railPts.push(new THREE.Vector3(s.x - (i === N ? 0.01 : 0), s.sheer + railY, Math.max(0.003, s.w - 0.008)));
  }
  for (const side of [1, -1]) {
    const pts = railPts.map(p => new THREE.Vector3(p.x, p.y, p.z * side));
    const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.0016, 5), steel);
    group.add(rail);
    pts.forEach((p, i) => {
      if (i % 2) return;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, railY, 4), steel);
      post.position.set(p.x, p.y - railY / 2, p.z);
      group.add(post);
    });
  }
  // Anchor roller and cleats.
  const anchor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.008, 0.012), steel);
  anchor.position.set(bow - 0.01, deckAt(bow) + 0.002, 0);
  group.add(anchor);
  for (const [cx, cz] of [[L * 0.3, 1], [L * 0.3, -1], [-L * 0.46, 1], [-L * 0.46, -1]]) {
    const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.004, 0.004), steel);
    cleat.position.set(cx, deckAt(cx) + 0.004, cz * B * 0.42);
    group.add(cleat);
  }

  // Navigation lights: red to port, green to starboard.
  for (const [side, color] of [[-1, 0xff2a2a], [1, 0x22ff66]] as const) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.003),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 }));
    light.position.set(L * 0.15, deckMid + 0.014, side * (cabinW / 2 + 0.008));
    group.add(light);
  }

  // ── Swim platform across the transom. ──
  const platform = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, B * 0.9), teak);
  platform.position.set(stern - 0.02, 0.022, 0);
  group.add(platform);
  const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.03, 0.018), steel);
  ladder.position.set(stern - 0.044, 0.01, -B * 0.32);
  group.add(ladder);

  // ── Twin outboards hung off a bracket behind the platform. ──
  const cowling = mat(0x111418, 0.35);
  const leg = mat(0x2b2f35, 0.5);
  for (const side of [1, -1]) {
    const engine = new THREE.Group();
    engine.name = 'outboard';
    engine.position.set(stern - 0.068, 0, side * B * 0.17);
    const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.022, 3, 8), cowling);
    head.scale.set(1.25, 1, 0.8);
    head.position.set(0, 0.07, 0);
    engine.add(head);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, 0.0285), mat(0xc9ced4, 0.3));
    badge.position.set(-0.002, 0.07, 0);
    engine.add(badge);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.075, 0.01), leg);
    shaft.position.set(0.004, 0.02, 0);
    engine.add(shaft);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.002, 0.02), leg);
    plate.position.set(0.0, -0.006, 0);
    engine.add(plate);
    const gearcase = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.02, 2, 6), leg);
    gearcase.rotation.z = Math.PI / 2;
    gearcase.position.set(0, -0.018, 0);
    engine.add(gearcase);
    const prop = new THREE.Group();
    prop.name = 'propeller';
    prop.position.set(-0.018, -0.018, 0);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.016, 0.006), steel);
      blade.rotation.x = (b * Math.PI * 2) / 3;
      blade.position.set(0, Math.cos((b * Math.PI * 2) / 3) * 0.008, Math.sin((b * Math.PI * 2) / 3) * 0.008);
      prop.add(blade);
    }
    engine.add(prop);
    group.add(engine);
  }
}

function mat(color: number, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}
