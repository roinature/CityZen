import * as THREE from 'three';
import { CELL_SIZE, PARCEL_SAMPLES, sampleParcel, type Position, type RoadParcel, polygonBounds } from '@cityzen/shared';
import type { Obstacle } from './explore/ObstacleMap.js';

export interface ParcelFrame { parcel: RoadParcel; x: number; z: number; w: number; d: number }
export function parcelPoint(p: Position, f: ParcelFrame): Position {
  return sampleParcel(f.parcel, .04 + .92 * (p.x - f.x) / f.w, .04 + .92 * (f.z + f.d - p.z) / f.d);
}
export function parcelNormal(at: Position, n: Position, f: ParcelFrame): Position {
  const p = parcelPoint(at, f), x = parcelPoint({x: at.x + 1e-4, z: at.z}, f), z = parcelPoint({x: at.x, z: at.z + 1e-4}, f);
  const a=(x.x-p.x)/1e-4, b=(z.x-p.x)/1e-4, c=(x.z-p.z)/1e-4, d=(z.z-p.z)/1e-4, det=a*d-b*c;
  if (Math.abs(det)<1e-8) return n;
  const nx=(d*n.x-c*n.z)/det, nz=(-b*n.x+a*n.z)/det, length=Math.hypot(nx,nz)||1;
  return {x:nx/length,z:nz/length};
}
export function parcelObstacle(box: Obstacle, f: ParcelFrame): void {
  const polygon: Position[] = [];
  for (const [a,b] of [[{x:box.x0,z:box.z0},{x:box.x1,z:box.z0}], [{x:box.x1,z:box.z0},{x:box.x1,z:box.z1}], [{x:box.x1,z:box.z1},{x:box.x0,z:box.z1}], [{x:box.x0,z:box.z1},{x:box.x0,z:box.z0}]]) {
    for(let i=0;i<PARCEL_SAMPLES;i++) polygon.push(parcelPoint({x:a.x+(b.x-a.x)*i/PARCEL_SAMPLES,z:a.z+(b.z-a.z)*i/PARCEL_SAMPLES},f));
  }
  const bounds=polygonBounds(polygon); Object.assign(box,{polygon,x0:bounds.x,x1:bounds.x+bounds.w,z0:bounds.z,z1:bounds.z+bounds.d});
  if(box.entrance){ const e=box.entrance, p=parcelPoint(e,f), n=parcelNormal(e,{x:e.fx,z:e.fz},f); Object.assign(e,p,{fx:n.x,fz:n.z}); }
}

const shader = `
#ifdef USE_INSTANCING
attribute vec4 parcelFrame;
attribute float parcelRow;
uniform sampler2D parcelAtlas;
uniform float parcelRows;
vec2 parcelWarp(vec2 p) {
 if(parcelRow<0.0) return p;
 vec2 uv=clamp(vec2((p.x-parcelFrame.x)/parcelFrame.z,(parcelFrame.y+parcelFrame.w-p.y)/parcelFrame.w)*0.92+0.04,0.0,1.0);
 float at=uv.x*16.0, k=min(15.0,floor(at));
 vec4 a=texture2D(parcelAtlas,vec2((k+0.5)/17.0,(parcelRow+0.5)/parcelRows));
 vec4 b=texture2D(parcelAtlas,vec2((k+1.5)/17.0,(parcelRow+0.5)/parcelRows));
 vec4 q=mix(a,b,at-k); return mix(q.xy,q.zw,uv.y);
}
vec3 parcelWarpNormal(vec2 p,vec3 n) {
 if(parcelRow<0.0) return n;
 float h=0.0001;
 vec2 o=parcelWarp(p), a=(parcelWarp(p+vec2(h,0.0))-o)/h, b=(parcelWarp(p+vec2(0.0,h))-o)/h;
 float det=a.x*b.y-b.x*a.y;
 if(abs(det)<0.000001) return n;
 return normalize(vec3((b.y*n.x-a.y*n.z)/det,n.y,(-b.x*n.x+a.x*n.z)/det));
}
#endif
`;
function enable(material: THREE.Material, texture: THREE.DataTexture, rows: number): void {
  const before=material.onBeforeCompile, key=material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey=()=>key()+':road-parcel-v1';
  material.onBeforeCompile=(program,renderer)=>{
    before.call(material,program,renderer);
    program.uniforms.parcelAtlas={value:texture}; program.uniforms.parcelRows={value:rows};
    program.vertexShader=program.vertexShader.replace('#include <common>','#include <common>\n'+shader)
      .replace('#include <project_vertex>',THREE.ShaderChunk.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;','#ifdef USE_INSTANCING\nmvPosition.xz=parcelWarp(mvPosition.xz);\n#endif\nmvPosition = modelViewMatrix * mvPosition;'))
      .replace('#include <worldpos_vertex>',THREE.ShaderChunk.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;','#ifdef USE_INSTANCING\nworldPosition.xz=parcelWarp(worldPosition.xz);\n#endif\nworldPosition = modelMatrix * worldPosition;'))
      .replace('#include <defaultnormal_vertex>',`#include <defaultnormal_vertex>
#ifdef USE_INSTANCING
vec3 parcelN=inverseTransformDirection(transformedNormal,viewMatrix);
parcelN=parcelWarpNormal((instanceMatrix*vec4(position,1.0)).xz,parcelN);
transformedNormal=(viewMatrix*vec4(parcelN,0.0)).xyz;
#endif`);
  };
}
/** A compact table of each lot's paired boundary samples; shared by walls, details and shadows. */
export function setParcelFrontages(mesh: THREE.InstancedMesh, frames: readonly (ParcelFrame|undefined)[]): void {
  const unique=[...new Set(frames.filter((f): f is ParcelFrame=>!!f))], rows=Math.max(1,unique.length);
  const data=new Float32Array(PARCEL_SAMPLES*rows*4), attr=new Float32Array(mesh.count*4), indices=new Float32Array(mesh.count).fill(-1);
  unique.forEach((f,row)=>f.parcel.front.forEach((p,i)=>{const b=f.parcel.back[i];data.set([p.x*CELL_SIZE,p.z*CELL_SIZE,b.x*CELL_SIZE,b.z*CELL_SIZE],(row*PARCEL_SAMPLES+i)*4);}));
  frames.forEach((f,i)=>{if(f){attr.set([f.x*CELL_SIZE,f.z*CELL_SIZE,f.w*CELL_SIZE,f.d*CELL_SIZE],i*4);indices[i]=unique.indexOf(f);}});
  const texture=new THREE.DataTexture(data,PARCEL_SAMPLES,rows,THREE.RGBAFormat,THREE.FloatType); texture.needsUpdate=true;
  mesh.userData.parcelAtlas=texture;
  mesh.geometry.setAttribute('parcelFrame',new THREE.InstancedBufferAttribute(attr,4));mesh.geometry.setAttribute('parcelRow',new THREE.InstancedBufferAttribute(indices,1));
  // Clone so the atlas remains local even when architectural batches share their base material.
  const clone=(m: THREE.Material)=>{ const c=m.clone(); c.onBeforeCompile=m.onBeforeCompile; c.customProgramCacheKey=m.customProgramCacheKey.bind(m); return c; };
  mesh.material=Array.isArray(mesh.material)?mesh.material.map(clone):clone(mesh.material);
  for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]) enable(m,texture,rows);
  mesh.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});mesh.customDistanceMaterial=new THREE.MeshDistanceMaterial();
  enable(mesh.customDepthMaterial,texture,rows);enable(mesh.customDistanceMaterial,texture,rows);mesh.frustumCulled=false;
}
