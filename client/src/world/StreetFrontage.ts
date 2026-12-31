import * as THREE from 'three';
import { CELL_SIZE, type Position } from '@cityzen/shared';

/** Local street frame. Positive v points from the street into the building's plot. */
export interface StreetCurve {
  cx: number; cz: number; tx: number; tz: number; curvature: number; offset: number;
}

/** Offset curves give the front and rear different arc lengths: curved/wedge-shaped floorplates. */
export function streetCurvePoint(p: Position, f: StreetCurve): Position {
  const nx = -f.tz, nz = f.tx, dx = p.x - f.cx, dz = p.z - f.cz;
  const u = dx * f.tx + dz * f.tz, v = dx * nx + dz * nz;
  const slope = f.curvature * u, norm = Math.hypot(1, slope), depth = v + f.offset;
  const a = u - depth * slope / norm, b = .5 * f.curvature * u * u + depth / norm - f.offset;
  return { x: f.cx + a * f.tx + b * nx, z: f.cz + a * f.tz + b * nz };
}

/** Inverse-transpose Jacobian, shared conceptually with the shader so doors keep the facade's normal. */
export function streetCurveNormal(at: Position, n: Position, f: StreetCurve): Position {
  const nx = -f.tz, nz = f.tx, dx = at.x - f.cx, dz = at.z - f.cz;
  const u = dx * f.tx + dz * f.tz, v = dx * nx + dz * nz, slope = f.curvature * u;
  const norm = Math.hypot(1, slope), depth = v + f.offset;
  const a = 1 - depth * f.curvature / norm ** 3, b = slope - depth * f.curvature * slope / norm ** 3;
  const c = -slope / norm, d = 1 / norm, det = a * d - b * c;
  const nu = n.x * f.tx + n.z * f.tz, nv = n.x * nx + n.z * nz;
  const x = (d * nu - b * nv) / det, z = (-c * nu + a * nv) / det;
  const result = { x: x * f.tx + z * nx, z: x * f.tz + z * nz }, length = Math.hypot(result.x, result.z) || 1;
  return { x: result.x / length, z: result.z / length };
}

const shader = `
#ifdef USE_INSTANCING
attribute vec4 streetCurveA;
attribute vec4 streetCurveB;
vec2 streetWarp(vec2 p) {
  if (streetCurveB.z < 0.5) return p;
  vec2 t = streetCurveA.zw, n = vec2(-t.y, t.x), delta = p - streetCurveA.xy;
  float u = dot(delta,t), v = dot(delta,n), k = streetCurveB.x, o = streetCurveB.y;
  float slope = k*u, norm = sqrt(1.0+slope*slope), depth = v+o;
  return streetCurveA.xy + t*(u-depth*slope/norm) + n*(0.5*k*u*u+depth/norm-o);
}
vec3 streetWarpNormal(vec2 p, vec3 normal) {
  if (streetCurveB.z < 0.5) return normal;
  vec2 t = streetCurveA.zw, n = vec2(-t.y,t.x), delta = p-streetCurveA.xy;
  float u=dot(delta,t), v=dot(delta,n), k=streetCurveB.x, depth=v+streetCurveB.y;
  float slope=k*u, norm=sqrt(1.0+slope*slope);
  float a=1.0-depth*k/(norm*norm*norm), b=slope-depth*k*slope/(norm*norm*norm);
  float c=-slope/norm, d=1.0/norm, det=a*d-b*c;
  vec2 q=vec2(dot(normal.xz,t),dot(normal.xz,n));
  vec2 r=vec2(d*q.x-b*q.y,-c*q.x+a*q.y)/det;
  vec2 horizontal=t*r.x+n*r.y;
  return normalize(vec3(horizontal.x,normal.y,horizontal.y));
}
#endif
`;
const patched = new WeakSet<THREE.Material>();
/** Deform authored geometry, UVs, facade details and shadow passes together; ordinary instances use identity. */
export function enableStreetFrontage(material: THREE.Material): void {
  if (patched.has(material)) return; patched.add(material);
  const before = material.onBeforeCompile, previousKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => previousKey() + ':street-frontage-v1';
  material.onBeforeCompile = (program, renderer) => {
    before.call(material, program, renderer);
    program.vertexShader = program.vertexShader.replace('#include <common>', '#include <common>\n' + shader)
      .replace('#include <project_vertex>', THREE.ShaderChunk.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;', '#ifdef USE_INSTANCING\nmvPosition.xz = streetWarp(mvPosition.xz);\n#endif\nmvPosition = modelViewMatrix * mvPosition;'))
      .replace('#include <worldpos_vertex>', THREE.ShaderChunk.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;', '#ifdef USE_INSTANCING\nworldPosition.xz = streetWarp(worldPosition.xz);\n#endif\nworldPosition = modelMatrix * worldPosition;'))
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
#ifdef USE_INSTANCING
vec3 streetNormal = inverseTransformDirection(transformedNormal, viewMatrix);
vec2 streetAt = (instanceMatrix * vec4(position,1.0)).xz;
streetNormal = streetWarpNormal(streetAt, streetNormal);
transformedNormal = (viewMatrix * vec4(streetNormal,0.0)).xyz;
#endif`);
  };
}

export function setStreetFrontages(mesh: THREE.InstancedMesh, curves: ReadonlyArray<StreetCurve | undefined>): void {
  const a = new Float32Array(mesh.count * 4), b = new Float32Array(mesh.count * 4);
  curves.forEach((curve, i) => {
    if (!curve) return;
    a.set([curve.cx * CELL_SIZE, curve.cz * CELL_SIZE, curve.tx, curve.tz], i * 4);
    b.set([curve.curvature / CELL_SIZE, curve.offset * CELL_SIZE, 1, 0], i * 4);
  });
  mesh.geometry.setAttribute('streetCurveA', new THREE.InstancedBufferAttribute(a, 4));
  mesh.geometry.setAttribute('streetCurveB', new THREE.InstancedBufferAttribute(b, 4));
  for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) enableStreetFrontage(material);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mesh.customDistanceMaterial = new THREE.MeshDistanceMaterial();
  enableStreetFrontage(mesh.customDepthMaterial); enableStreetFrontage(mesh.customDistanceMaterial);
  // The CPU bounds are the undeformed instance bounds. The deformation remains within the owned plot,
  // but a curved facade may reach a formerly empty corner, so let the renderer draw the whole batch.
  mesh.frustumCulled = false;
}

/** Add enough vertices to plain box walls/roofs for their silhouette to bend as well as their texture. */
export function subdivideFrontage(source: THREE.BufferGeometry): THREE.BufferGeometry {
  if (source.attributes.position.count > 6000) return source;
  const flat = source.index ? source.toNonIndexed() : source;
  const names = Object.keys(flat.attributes).filter(n => !(flat.attributes[n] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute);
  const sizes = names.map(n => flat.attributes[n].itemSize), offsets: number[] = [];
  let stride = 0; for (const size of sizes) { offsets.push(stride); stride += size; }
  const position = offsets[names.indexOf('position')];
  const arrays = names.map(() => [] as number[]);
  const emit = (vertices: number[][]) => { for (const v of vertices) names.forEach((_, i) => arrays[i].push(...v.slice(offsets[i], offsets[i] + sizes[i]))); };
  const split = (a: number[], b: number[], c: number[], depth: number) => {
    const vertices = [a, b, c]; let edge = 0, longest = 0;
    for (let i = 0; i < 3; i++) { const p = vertices[i], q = vertices[(i + 1) % 3], length = Math.hypot(p[position] - q[position], p[position + 2] - q[position + 2]); if (length > longest) { longest = length; edge = i; } }
    if (longest <= .22 || depth >= 6) { emit(vertices); return; }
    const p = vertices[edge], q = vertices[(edge + 1) % 3], r = vertices[(edge + 2) % 3], m = p.map((v, i) => (v + q[i]) / 2);
    split(p, m, r, depth + 1); split(m, q, r, depth + 1);
  };
  for (let i = 0; i < flat.attributes.position.count; i += 3) {
    const vertices = [0, 1, 2].map(j => names.flatMap((n, k) => Array.from({ length: sizes[k] }, (_, c) => flat.attributes[n].getComponent(i + j, c))));
    split(vertices[0], vertices[1], vertices[2], 0);
  }
  const geometry = new THREE.BufferGeometry();
  names.forEach((n, i) => geometry.setAttribute(n, new THREE.Float32BufferAttribute(arrays[i], sizes[i])));
  for (const name of Object.keys(flat.attributes)) if ((flat.attributes[name] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) geometry.setAttribute(name, flat.attributes[name]);
  geometry.computeBoundingSphere(); if (flat !== source) flat.dispose();
  return geometry;
}
