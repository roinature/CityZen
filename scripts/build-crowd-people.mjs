// Bakes the sidewalk crowd from Quaternius' CC0 Universal Base Characters and
// Universal Animation Library (client/assets-src/quaternius, not committed):
//
//   people.json  figures, clips and where their data sits in people.bin
//   people.bin   per figure: rest-pose vertices, skin weights and garment regions;
//                per body: every clip frame's bone matrices, for skinning on the GPU
//   festival.json, festival.bin
//                more clips for the same bodies, fetched only by towns that hold a festival (FestivalArena.ts)
//   river.json, river.bin
//                the same for life at a river ghat and aboard its boats (RiverGhat.ts)
//   *.jpg        skin and hair textures, shrunk for street scale
//
// A figure is a body with its hair merged in (hair rides the head bone). The
// game tints skin, hair and clothes per person, so the bare base bodies are
// dressed by region: top, sleeves, bottoms, legs and shoes. Safe to rerun.
// Needs macOS `sips` for the textures.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadGltf } from './lib-gltf-node.mjs';

const SRC = new URL('../client/assets-src/quaternius/', import.meta.url).pathname;
const OUT = new URL('../client/public/models/people/', import.meta.url).pathname;
/** The festival and river clips only serve the Ancient India pack: pack it again after a run. */
const PARTS = new URL('../dlc/ancient-india/parts/', import.meta.url).pathname;
const KIT = `${SRC}Universal Base Characters[Standard]/`;
const BODY_DIR = `${KIT}Base Characters/Godot - UE/`;
const HAIR_DIR = `${KIT}Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/`;
const UAL1 = `${SRC}Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb`;
const UAL1_RM = `${SRC}Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard_RM.glb`;
const UAL2 = `${SRC}Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb`;

const BODY_TRIANGLES = 2200;
const HAIR_TRIANGLES = 380;
/** A figure on a distant stand. */
const LOW_TRIANGLES = 520;
const WALK_FPS = 30;
const IDLE_FPS = 15;

const BODIES = {
  male: { file: 'Superhero_Male_FullBody.gltf', texture: `${KIT}Base Characters/Textures/T_Superhero_Male_Ligh.png` },
  female: { file: 'Superhero_Female_FullBody.gltf', texture: `${KIT}Base Characters/Textures/T_Superhero_Female_Light_BaseColor.png` },
};
const HAIR_TEXTURES = {
  MI_Hair_1: `${KIT}Hairstyles/Textures/T_Hair_1_BaseColor.png`,
  MI_Hair_2: `${KIT}Hairstyles/Textures/T_Hair_2_BaseColor.png`,
};
const FIGURES = [
  { name: 'man-parted', body: 'male', hair: ['Hair_SimpleParted'] },
  { name: 'man-buzzed', body: 'male', hair: ['Hair_Buzzed'] },
  { name: 'man-parted-beard', body: 'male', hair: ['Hair_SimpleParted', 'Hair_Beard'] },
  { name: 'man-buzzed-beard', body: 'male', hair: ['Hair_Buzzed', 'Hair_Beard'] },
  { name: 'woman-long', body: 'female', hair: ['Hair_Long'] },
  { name: 'woman-buns', body: 'female', hair: ['Hair_Buns'] },
  { name: 'woman-buzzed', body: 'female', hair: ['Hair_BuzzedFemale'] },
];
const CLIPS = [
  { name: 'Walk_Loop', walk: true, file: UAL1 },
  { name: 'Walk_Formal_Loop', walk: true, file: UAL1 },
  { name: 'Idle_Loop', file: UAL1 },
  { name: 'Idle_Talking_Loop', file: UAL1 },
  { name: 'Idle_TalkingPhone_Loop', file: UAL2 },
  { name: 'Idle_FoldArms_Loop', file: UAL2 },
  // What people do when the player waves, threatens or shoots near them.
  { name: 'Yes', oneShot: true, act: 'greet', file: UAL2 },
  { name: 'Idle_No_Loop', oneShot: true, act: 'angry', file: UAL2 },
  { name: 'Jog_Fwd_Loop', walk: true, act: 'flee', file: UAL1 },
  // Played once, never looped: someone knocked down by a car.
  { name: 'Death01', oneShot: true, file: UAL1 },
];
/** What people do at a festival: sit and watch, cheer, walk in the procession and wrestle. */
const FESTIVAL_CLIPS = [
  { name: 'Sitting_Idle_Loop', file: UAL1 },
  { name: 'Sitting_Talking_Loop', file: UAL1 },
  { name: 'Dance_Loop', file: UAL1 },
  { name: 'Idle_Loop', file: UAL1 },
  { name: 'Walk_Loop', walk: true, file: UAL1 },
  { name: 'Crouch_Fwd_Loop', file: UAL1 },
  { name: 'Push_Loop', file: UAL1 },
];
/** What people do at the river: sit on the steps, talk, wash clothes, pray, fetch water and pole a boat. */
const RIVER_CLIPS = [
  { name: 'Sitting_Idle_Loop', file: UAL1 },
  { name: 'Sitting_Talking_Loop', file: UAL1 },
  { name: 'Idle_Loop', file: UAL1 },
  { name: 'Idle_Talking_Loop', file: UAL1 },
  { name: 'Walk_Loop', walk: true, file: UAL1 },
  { name: 'Walk_Carry_Loop', file: UAL2 },
  { name: 'Fixing_Kneeling', file: UAL1 },
  { name: 'Spell_Simple_Idle_Loop', file: UAL1 },
  { name: 'Idle_Torch_Loop', file: UAL1 },
];

/** Garment regions, as the game's shader reads them. */
const REGION = { SKIN: 0, TORSO: 1, ARM: 2, HIPS: 3, LEG: 4, FOOT: 5, HAIR_1: 6, HAIR_2: 7 };

await MeshoptSimplifier.ready;
mkdirSync(OUT, { recursive: true });

function skinnedMeshes(scene) {
  const meshes = [];
  scene.updateMatrixWorld(true);
  scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  return meshes;
}

/** A mesh's triangles cut to about `triangles`, keeping only the vertices still used. */
function simplify(geometry, triangles) {
  const position = geometry.getAttribute('position');
  const index = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: position.count }, (_, i) => i);
  const [kept] = MeshoptSimplifier.simplify(index, new Float32Array(position.array), 3, Math.min(index.length, triangles * 3), 0.05);
  const remap = new Map();
  const order = [];
  const indices = kept.map(v => {
    if (!remap.has(v)) { remap.set(v, order.length); order.push(v); }
    return remap.get(v);
  });
  return { order, indices };
}

/** Rest-pose world position and normal of a skinned mesh's vertex. */
function restVertex(mesh, i) {
  const p = new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i);
  mesh.applyBoneTransform(i, p).applyMatrix4(mesh.matrixWorld);
  const n = new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('normal'), i)
    .transformDirection(mesh.matrixWorld);
  return { p, n };
}

/** Skinning matrices for the body mesh as posed now: rest world space to posed world space. */
function skinMatrices(mesh) {
  const toLocal = mesh.matrixWorld.clone().invert();
  return mesh.skeleton.bones.map((bone, b) => new THREE.Matrix4()
    .multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
    .multiply(bone.matrixWorld)
    .multiply(mesh.skeleton.boneInverses[b])
    .multiply(mesh.bindMatrix)
    .multiply(toLocal));
}

function boneWorld(scene, name) {
  const bone = scene.getObjectByName(name);
  if (!bone) throw new Error(`No ${name} bone`);
  return bone.getWorldPosition(new THREE.Vector3());
}

// ---- Animations -----------------------------------------------------------

const libraries = new Map();
async function library(file) {
  if (!libraries.has(file)) libraries.set(file, await loadGltf(file));
  return libraries.get(file);
}

/** Metres a walk loop covers, measured from the root-motion version of the library. */
async function strideOf(name) {
  const rm = await library(UAL1_RM);
  const clip = rm.animations.find(a => a.name === name);
  const mixer = new THREE.AnimationMixer(rm.scene);
  mixer.clipAction(clip).play();
  const at = t => { mixer.setTime(t); rm.scene.updateMatrixWorld(true); return boneWorld(rm.scene, 'root'); };
  const travel = at(clip.duration - 1e-4).sub(at(0)).length();
  mixer.uncacheRoot(rm.scene);
  return Math.round(travel * 1000) / 1000;
}

/**
 * The clip for a body: rotations only, plus the hips' bob moved onto the body's
 * own hip height, so the mannequin's proportions do not leak in.
 */
function clipFor(source, mannequin, body) {
  const pelvis = mannequin.getObjectByName('pelvis').position;
  const own = body.getObjectByName('pelvis').position;
  const tracks = source.tracks
    .filter(t => t.name.endsWith('.quaternion') || t.name === 'pelvis.position')
    .map(t => {
      const copy = t.clone();
      if (t.name === 'pelvis.position') {
        for (let i = 0; i < copy.values.length; i += 3) {
          copy.values[i] += own.x - pelvis.x;
          copy.values[i + 1] += own.y - pelvis.y;
          copy.values[i + 2] += own.z - pelvis.z;
        }
      }
      return copy;
    });
  return new THREE.AnimationClip(source.name, source.duration, tracks);
}

/** Region and position along a limb of a body vertex, from its rest position and skin weights. */
function regionOf(body, mesh, i, p) {
  const skinIndex = mesh.geometry.getAttribute('skinIndex');
  const skinWeight = mesh.geometry.getAttribute('skinWeight');
  const groups = { head: 0, arm: 0, hand: 0, leg: 0, foot: 0, hips: 0, torso: 0 };
  for (let k = 0; k < 4; k++) {
    const w = skinWeight.getComponent(i, k);
    if (!w) continue;
    const bone = mesh.skeleton.bones[skinIndex.getComponent(i, k)].name;
    const group = /^(neck|Head)/.test(bone) ? 'head'
      : /^(upperarm|lowerarm)/.test(bone) ? 'arm'
      : /^(hand|index|middle|ring|pinky|thumb)/.test(bone) ? 'hand'
      : /^(thigh|calf)/.test(bone) ? 'leg'
      : /^(foot|ball)/.test(bone) ? 'foot'
      : bone === 'pelvis' ? 'hips' : 'torso';
    groups[group] += w;
  }
  const top = Object.entries(groups).sort((a, b) => b[1] - a[1])[0][0];
  const j = body.joints;
  const x = Math.abs(p.x);
  if (top === 'head') return [REGION.SKIN, 0];
  if (top === 'hand') return [REGION.SKIN, 0];
  if (top === 'arm') {
    const along = (x - j.shoulder) / (j.wrist - j.shoulder);
    return along >= 1 ? [REGION.SKIN, 0] : [REGION.ARM, Math.max(0, along)];
  }
  if (top === 'foot' || p.y < j.ankle + 0.035) return [REGION.FOOT, 0];
  if (top === 'leg' || top === 'hips') {
    if (p.y > j.waist) return [REGION.TORSO, 0];
    const along = (j.hip - p.y) / (j.hip - j.ankle);
    return along <= 0 ? [REGION.HIPS, 0] : [REGION.LEG, Math.min(1, along)];
  }
  return [REGION.TORSO, 0];
}

// ---- Bodies ---------------------------------------------------------------

const chunks = [];
let byteLength = 0;
function put(array) {
  const offset = byteLength;
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  chunks.push(padded);
  byteLength += padded.length;
  return offset;
}

const manifest = { height: 0, bones: 0, bodies: {}, clips: [], figures: [], textures: {} };
/** Lays clips out in rows of a bone texture: their entries in the manifest, and what to bake. */
async function layOut(specs) {
  const entries = [], sources = [];
  let rows = 0;
  for (const spec of specs) {
    const lib = await library(spec.file);
    const clip = lib.animations.find(a => a.name === spec.name);
    if (!clip) throw new Error(`No ${spec.name} in ${spec.file}`);
    const fps = spec.walk ? WALK_FPS : IDLE_FPS;
    const frames = Math.max(8, Math.round(clip.duration * fps));
    const entry = { name: spec.name, walk: Boolean(spec.walk), duration: clip.duration, frames, row: rows };
    if (spec.walk) entry.stride = await strideOf(spec.name);
    if (spec.oneShot) entry.oneShot = true;
    if (spec.act) entry.act = spec.act;
    entries.push(entry);
    sources.push({ clip, lib, entry });
    rows += frames;
  }
  return { entries, sources, rows };
}
const everyday = await layOut(CLIPS);
/** Packs of clips beside the everyday ones, and each body's bones for them. */
const extras = { festival: { ...await layOut(FESTIVAL_CLIPS), bones: {} }, river: { ...await layOut(RIVER_CLIPS), bones: {} } };
manifest.clips = everyday.entries;

const bodies = {};
for (const [name, spec] of Object.entries(BODIES)) {
  const gltf = await loadGltf(BODY_DIR + spec.file);
  const scene = gltf.scene;
  const mesh = skinnedMeshes(scene).find(m => m.material.name.startsWith('MI_Superhero'));
  if (!mesh) throw new Error(`No body mesh in ${spec.file}`);
  const height = new THREE.Box3().setFromObject(mesh, true).max.y;
  bodies[name] = {
    scene, mesh, height,
    joints: {
      shoulder: boneWorld(scene, 'upperarm_l').x,
      wrist: boneWorld(scene, 'hand_l').x,
      hip: boneWorld(scene, 'thigh_l').y,
      ankle: boneWorld(scene, 'foot_l').y,
      waist: boneWorld(scene, 'pelvis').y + 0.06,
      neck: boneWorld(scene, 'neck_01').y,
      head: boneWorld(scene, 'Head'),
    },
  };
  if (name === 'male') manifest.height = height;
  manifest.bones = mesh.skeleton.bones.length;

  // Every clip's frames, each bone a 3x4 matrix in three texels; the lowest
  // point of each clip is lifted onto the ground.
  const simplified = simplify(mesh.geometry, BODY_TRIANGLES);
  const rest = simplified.order.map(i => restVertex(mesh, i).p);
  const normals = simplified.order.map(i => restVertex(mesh, i).n);
  const regions = simplified.order.map((i, k) => regionOf(bodies[name], mesh, i, rest[k]));
  // The rest pose must be the bind pose, or rest positions and skinning matrices disagree.
  const still = skinMatrices(mesh);
  const skinIndex = mesh.geometry.getAttribute('skinIndex');
  const skinWeight = mesh.geometry.getAttribute('skinWeight');
  let drift = 0;
  simplified.order.forEach((i, k) => {
    const q = new THREE.Vector3();
    for (let c = 0; c < 4; c++) {
      const w = skinWeight.getComponent(i, c);
      if (w) q.addScaledVector(rest[k].clone().applyMatrix4(still[skinIndex.getComponent(i, c)]), w);
    }
    drift = Math.max(drift, q.distanceTo(rest[k]));
  });
  if (drift > 1e-3) throw new Error(`${name}: rest pose is not the bind pose (${drift.toFixed(4)} m)`);
  const bake = ({ sources, rows }) => {
    const data = new Uint16Array(manifest.bones * 3 * 4 * rows);
    const point = new THREE.Vector3();
    let row = 0;
    for (const { clip: source, lib, entry } of sources) {
      const clip = clipFor(source, lib.scene, scene);
      const mixer = new THREE.AnimationMixer(scene);
      mixer.clipAction(clip).play();
      const posed = [];
      const meshIndex = simplified.order;
      let lowest = Infinity;
      for (let f = 0; f < entry.frames; f++) {
        mixer.setTime(clip.duration * f / entry.frames);
        scene.updateMatrixWorld(true);
        posed.push(skinMatrices(mesh));
        for (let v = 0; v < meshIndex.length; v += 7) {
          point.fromBufferAttribute(mesh.geometry.getAttribute('position'), meshIndex[v]);
          lowest = Math.min(lowest, mesh.applyBoneTransform(meshIndex[v], point).applyMatrix4(mesh.matrixWorld).y);
        }
      }
      mixer.uncacheRoot(scene);
      const lift = new THREE.Matrix4().makeTranslation(0, -lowest, 0);
      for (const matrices of posed) {
        matrices.forEach((m, b) => {
          const e = new THREE.Matrix4().multiplyMatrices(lift, m).elements; // column-major
          const o = (row * manifest.bones * 3 + b * 3) * 4;
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 4; c++) data[o + r * 4 + c] = THREE.DataUtils.toHalfFloat(e[c * 4 + r]);
          }
        });
        row++;
      }
    }
    return data;
  };
  for (const extra of Object.values(extras)) extra.bones[name] = bake(extra);
  const { shoulder, wrist, neck, waist, hip, ankle } = bodies[name].joints;
  manifest.bodies[name] = {
    bones: put(bake(everyday)), rows: everyday.rows, texture: `${name}.jpg`, height,
    // Rest-pose landmarks the game's shader cuts clothes along, in metres.
    landmarks: { shoulder, wrist, neck, waist, hip, ankle },
  };
  bodies[name].simplified = simplified;
  bodies[name].rest = rest;
  bodies[name].normals = normals;
  bodies[name].regions = regions;
  console.log(`${name}: ${simplified.indices.length / 3} triangles, ${simplified.order.length} vertices, ${height.toFixed(3)} m`);
}

// ---- Figures --------------------------------------------------------------

const hairs = new Map();
async function hairOf(name) {
  if (!hairs.has(name)) {
    const gltf = await loadGltf(`${HAIR_DIR}${name}.gltf`);
    const mesh = skinnedMeshes(gltf.scene)[0];
    const simplified = simplify(mesh.geometry, HAIR_TRIANGLES);
    hairs.set(name, { scene: gltf.scene, mesh, simplified, head: boneWorld(gltf.scene, 'Head') });
  }
  return hairs.get(name);
}

const drawn = [];
for (const figure of FIGURES) {
  const body = bodies[figure.body];
  const parts = [];
  // The body.
  {
    const { mesh, simplified, rest, normals, regions } = body;
    const uv = mesh.geometry.getAttribute('uv');
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    parts.push({
      indices: simplified.indices,
      vertices: simplified.order.map((i, k) => {
        const n = normals[k];
        const weights = [0, 1, 2, 3].map(c => skinWeight.getComponent(i, c));
        return {
          p: rest[k], n, uv: [uv.getX(i), uv.getY(i)],
          joints: [0, 1, 2, 3].map(c => skinIndex.getComponent(i, c)), weights,
          region: regions[k],
        };
      }),
    });
  }
  // Hair, moved from its own rig's head onto this body's, riding the head bone.
  const head = body.mesh.skeleton.bones.findIndex(b => b.name === 'Head');
  for (const name of figure.hair) {
    const hair = await hairOf(name);
    const shift = body.joints.head.clone().sub(hair.head);
    const uv = hair.mesh.geometry.getAttribute('uv');
    const texture = hair.mesh.material.name;
    if (!HAIR_TEXTURES[texture]) throw new Error(`Unknown hair material ${texture}`);
    parts.push({
      indices: hair.simplified.indices,
      vertices: hair.simplified.order.map(i => {
        const { p, n } = restVertex(hair.mesh, i);
        return {
          p: p.add(shift), n, uv: [uv.getX(i), uv.getY(i)],
          joints: [head, 0, 0, 0], weights: [1, 0, 0, 0],
          region: [texture === 'MI_Hair_1' ? REGION.HAIR_1 : REGION.HAIR_2, 0],
        };
      }),
    });
  }

  const vertices = parts.flatMap(part => part.vertices);
  const indices = [];
  let base = 0;
  for (const part of parts) {
    for (const i of part.indices) indices.push(i + base);
    base += part.vertices.length;
  }
  const count = vertices.length;
  drawn.push({ vertices, indices });
  const position = new Float32Array(count * 3);
  const normal = new Int8Array(count * 4);
  const uv = new Float32Array(count * 2);
  const joints = new Uint8Array(count * 4);
  const weights = new Uint8Array(count * 4);
  vertices.forEach((v, i) => {
    position.set([v.p.x, v.p.y, v.p.z], i * 3);
    // The spare fourth byte of the normal carries the garment region.
    normal.set([...[v.n.x, v.n.y, v.n.z].map(c => Math.round(c * 127)), v.region[0]], i * 4);
    uv.set(v.uv, i * 2);
    joints.set(v.joints, i * 4);
    const sum = v.weights.reduce((a, b) => a + b, 0) || 1;
    const w = v.weights.map(x => Math.round(x / sum * 255));
    w[0] += 255 - w.reduce((a, b) => a + b, 0);
    weights.set(w, i * 4);
  });
  const index = count < 65536 ? new Uint16Array(indices) : new Uint32Array(indices);
  manifest.figures.push({
    name: figure.name,
    body: figure.body,
    vertices: count,
    triangles: indices.length / 3,
    index: put(index), indexType: index instanceof Uint16Array ? 'u16' : 'u32', indexCount: indices.length,
    position: put(position), normal: put(normal), uv: put(uv),
    joints: put(joints), weights: put(weights),
  });
  console.log(`${figure.name}: ${indices.length / 3} triangles, ${count} vertices`);
}

/** Each figure's light triangles, over the same vertices. After the rest: the simplifier's results depend on its earlier work. */
const lowIndices = drawn.map(({ vertices, indices }) => {
  // Welded across texture seams, which would otherwise hold the triangles.
  const first = new Map();
  const welded = vertices.map((v, i) => {
    const key = `${v.p.x.toFixed(5)},${v.p.y.toFixed(5)},${v.p.z.toFixed(5)}`;
    if (!first.has(key)) first.set(key, i);
    return first.get(key);
  });
  const [low] = MeshoptSimplifier.simplify(Uint32Array.from(indices, i => welded[i]), new Float32Array(vertices.flatMap(v => [v.p.x, v.p.y, v.p.z])), 3, LOW_TRIANGLES * 3, 1, ['Prune']);
  return Uint16Array.from(low);
});

// ---- Textures -------------------------------------------------------------

function jpeg(from, to, size) {
  execFileSync('sips', ['-Z', String(size), '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', from, '--out', OUT + to], { stdio: 'ignore' });
  return to;
}
manifest.textures.male = jpeg(BODIES.male.texture, 'male.jpg', 512);
manifest.textures.female = jpeg(BODIES.female.texture, 'female.jpg', 512);
manifest.textures.hair1 = jpeg(HAIR_TEXTURES.MI_Hair_1, 'hair1.jpg', 256);
manifest.textures.hair2 = jpeg(HAIR_TEXTURES.MI_Hair_2, 'hair2.jpg', 256);

const bin = new Uint8Array(byteLength);
let at = 0;
for (const chunk of chunks) { bin.set(chunk, at); at += chunk.length; }
writeFileSync(OUT + 'people.bin', bin);
writeFileSync(OUT + 'people.json', JSON.stringify(manifest, null, 2) + '\n');
// Bones alone: the people of these packs are the figures above.
for (const [pack, { bones, rows, entries }] of Object.entries(extras)) {
  const packBin = Buffer.concat([...Object.values(bones), ...lowIndices].map(data => Buffer.from(data.buffer)));
  let bonesAt = 0;
  const place = data => { const at = bonesAt; bonesAt += data.byteLength; return at; };
  writeFileSync(`${PARTS}${pack}.bin`, packBin);
  writeFileSync(`${PARTS}${pack}.json`, JSON.stringify({
    rows,
    bodies: Object.fromEntries(Object.entries(bones).map(([name, data]) => [name, place(data)])),
    clips: entries,
    low: lowIndices.map(data => ({ index: place(data), indexCount: data.length })),
  }, null, 2) + '\n');
  console.log(`${pack}.bin: ${(packBin.length / 1024).toFixed(0)} KB`);
}
writeFileSync(OUT + 'ATTRIBUTION.txt', `Sidewalk crowd figures
Models: Universal Base Characters (Standard) by Quaternius, CC0 1.0
Animations: Universal Animation Library 1 and 2 (Standard) by Quaternius, CC0 1.0
https://quaternius.com  ·  https://creativecommons.org/publicdomain/zero/1.0/
Baked for CityZen by scripts/build-crowd-people.mjs (simplified meshes, bone-matrix animation, shrunk textures).
`);
console.log(`people.bin: ${(bin.length / 1024).toFixed(0)} KB`);
