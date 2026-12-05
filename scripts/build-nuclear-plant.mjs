import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadForma } from 'forma-3d';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const directory = new URL('../client/public/models/nuclear-plant/', import.meta.url);
await fs.mkdir(directory, { recursive: true });
const lines = ['units("m")'];
const palette = {
  concrete: ['0.65,0.64,0.59', 0, .95], rim: ['0.46,0.47,0.44', 0, .94],
  cream: ['0.82,0.81,0.75', 0, .85], blue: ['0.035,0.30,0.49', .25, .6],
  steel: ['0.49,0.55,0.57', .65, .5], dark: ['0.085,0.12,0.14', .2, .85],
  glass: ['0.10,0.24,0.30', .35, .3], asphalt: ['0.24,0.27,0.27', 0, 1],
  grass: ['0.25,0.36,0.15', 0, 1], gravel: ['0.53,0.54,0.49', 0, 1],
};
for (const [name, [color, metal, rough]] of Object.entries(palette)) lines.push(`def ${name}(s) = s | mat("${name}", color=(${color}), metallic=${metal}, roughness=${rough})`);
const part = (name, shape, mat) => lines.push(`${name} = ${mat}(${shape})`);
const box = (n,x,y,z,w,d,h,m) => part(n,`box(${w},${d},${h},at=(${x},${y},${z+h/2}))`,m);
const cyl = (n,x,y,z,r,h,m,segs=24) => part(n,`cyl(${r},${h},segs=${segs},at=(${x},${y},${z+h/2}))`,m);
const tube = (n,points,r,m) => part(n,`tube([${points.map(p=>`(${p.join(',')})`).join(',')}],r=${r})`,m);
const profile = [];
// A hyperbolic silhouette: wide intake skirt, narrow throat, flared open crown.
for(let i=0;i<=16;i++) {
  const z=2.5+i*27.5/16;
  const r=4.65*Math.sqrt(1+((z-22)/16.5)**2);
  profile.push([Number(r.toFixed(4)),Number(z.toFixed(4))]);
}
const tuples = p => `[${p.map(v=>`(${v.join(',')})`).join(',')}]`;
lines.push(`_tower_outer = revolve(${tuples(profile)},segs=48)`);
lines.push(`_tower_inner = revolve(${tuples([[profile[0][0]-.25,2.3],...profile.map(([r,z])=>[Number((r-.25).toFixed(4)),z]),[profile.at(-1)[0]-.23,30.2]])},segs=48)`);
lines.push('_tower_shell = _tower_outer | cut(_tower_inner)');
box('site',0,0,0,48,48,.16,'grass');
box('service_apron',8,0,.16,29,40,.14,'gravel');
for(const y of [-21,21]) box(`road_${y<0?'front':'back'}`,0,y,.16,44,2.8,.06,'asphalt');
for(const x of [-22,21]) box(`road_${x<0?'left':'right'}`,x,0,.16,2.5,42,.06,'asphalt');
box('cross_road',-2,0,.16,2.7,39,.06,'asphalt');
for(const [i,y] of [-10,10].entries()) {
  const x=-12;
  cyl(`tower_${i}_basin`,x,y,.16,7.65,.30,'rim',48);
  cyl(`tower_${i}_water`,x,y,.46,7.05,.04,'dark',48);
  part(`tower_${i}_shell`,`_tower_shell | move(${x},${y},0)`,'concrete');
  part(`tower_${i}_crown`,`pipe(${profile.at(-1)[0]+.08},${profile.at(-1)[0]-.3},.24) | move(${x},${y},29.9)`,'rim');
  // Splayed concrete V columns leave a real open air intake under each shell.
  const r=profile[0][0];
  for(let k=0;k<24;k++) {
    const a=2*Math.PI*k/24, b=a+Math.PI/24;
    const top=[x+r*Math.cos(b),y+r*Math.sin(b),2.6];
    for(const [j,t] of [a,a+Math.PI/12].entries()) tube(`tower_${i}_leg_${k}_${j}`,[[x+7.25*Math.cos(t),y+7.25*Math.sin(t),.45],top],.105,'concrete');
  }
  // Subtle formwork bands are separate narrow rings, leaving the mouth unobstructed.
  for(const j of [3,6,9,12,15]) {
    const [rr,z]=profile[j];
    part(`tower_${i}_formwork_${j}`,`pipe(${rr+.014},${rr-.02},.035) | move(${x},${y},${z})`,'rim');
  }
  tube(`tower_${i}_main`,[[-4.7,y,.95],[-1.5,y,.95],[0,y,.95],[0,y<0?-6:6,.95],[4,y<0?-6:6,.95]],.28,'steel');
}
// Blue turbine hall and paired cylindrical containment buildings from the reference.
box('turbine_hall',7,10,.30,19,10,6.4,'cream');
box('turbine_blue_fascia',7,10,5.7,19.4,10.4,1.15,'blue');
box('turbine_roof',7,10,6.85,19.6,10.6,.18,'cream');
for(let i=0;i<9;i++) box(`hall_roof_seam_${i}`,-1+i*2,10,7.03,.04,10.4,.025,'steel');
for(let i=0;i<8;i++) box(`hall_window_${i}`,-.7+i*2.2,4.97,3.8,1.45,.06,1.25,'glass');
for(const [i,x] of [4,14].entries()) {
  cyl(`containment_${i}_base`,x,-3,.30,4.05,.4,'rim');
  cyl(`containment_${i}_drum`,x,-3,.7,3.7,8,'cream',40);
  const dome=Array.from({length:9},(_,j)=>{const a=j*Math.PI/16;return [Number((3.7*Math.cos(a)).toFixed(5)),Number((8.7+1.8*Math.sin(a)).toFixed(5))];});
  part(`containment_${i}_dome`,`revolve(${tuples(dome)},segs=40) | move(${x},-3,0)`,'cream');
  part(`containment_${i}_belt`,`pipe(3.75,3.66,.16) | move(${x},-3,8.5)`,'steel');
  box(`containment_${i}_annex`,x,-7,.3,5,3.2,3.3,'concrete');
  box(`containment_${i}_door`,x,-8.62,.3,1.1,.05,2.1,'blue');
}
box('admin',8,-16,.3,18,5,3.3,'cream');
box('admin_blue_band',8,-18.53,2.3,18,.08,.45,'blue');
box('admin_roof',8,-16,3.6,18.5,5.5,.20,'rim');
for(let i=0;i<9;i++) box(`admin_window_${i}`,.1+i*1.9,-18.56,1.25,1.25,.06,.8,'glass');
box('admin_entry',8,-18.59,.3,1.1,.08,2.1,'dark');
box('admin_canopy',8,-19,2.5,2.3,1,.12,'blue');
// Low auxiliary buildings, roof ducts and transformers make the compound read at city scale.
for(let i=0;i<3;i++) {
  box(`auxiliary_${i}`,2+i*5,-11,.3,4,3,2.1,'cream');
  box(`auxiliary_roof_${i}`,2+i*5,-11,2.4,4.3,3.3,.15,'rim');
  box(`vent_${i}`,2+i*5,-11,2.55,1.5,1.1,.55,'steel');
  box(`transformer_${i}`,18,3+i*3.5,.3,2.5,2,2,'dark');
  for(let k=0;k<5;k++) box(`transformer_${i}_fin_${k}`,19.3,2.2+i*3.5+k*.38,.65,.25,.08,1.3,'steel');
  for(const xx of [17.4,18.5]) cyl(`transformer_${i}_bushing_${xx===17.4?'a':'b'}`,xx,3+i*3.5,2.3,.12,.8,'cream',8);
}
// Compact switchyard behind the blue hall: busbar portals and rows of insulators.
box('switchyard_pad',7,18.5,.3,22,4,.1,'concrete');
for(let i=0;i<6;i++) {
  const x=-2+i*3.6;
  for(const y of [17.5,19.6]) {
    cyl(`yard_post_${i}_${y===17.5?'a':'b'}`,x,y,.4,.085,3.5,'steel',8);
    for(let j=0;j<3;j++) cyl(`yard_insulator_${i}_${y===17.5?'a':'b'}_${j}`,x,y,3.4+j*.13,.18,.07,'cream',10);
  }
  tube(`yard_portal_${i}`,[[x,17.5,3.9],[x,19.6,3.9]],.07,'steel');
}
for(const y of [17.5,19.6]) tube(`yard_bus_${y===17.5?'a':'b'}`,[[-2,y,3.95],[16,y,3.95]],.05,'steel');
// Upgrades occupy reserved pads; no tier overlaps the main architecture.
box('tier1_fuel_hall',7,10,7.03,5,4,2.6,'cream');
box('tier1_fuel_roof',7,10,9.63,5.3,4.3,.16,'blue');
box('tier2_cooling_skid',10,2,.3,12,2.4,1.1,'steel');
for(let i=0;i<4;i++) cyl(`tier2_fan_${i}`,5.5+i*3,2,1.4,.8,.12,'dark',16);
box('tier3_generator_hall',19,-12,.3,3,12,4,'cream');
box('tier3_generator_roof',19,-12,4.3,3.3,12.3,.2,'blue');
const source=lines.join('\n')+'\n';
const session=(await loadForma()).createSession();
try {
  const observation=session.eval(source,{strict:true});
  assert.ok(observation.ok,observation.text);
  for(const [name,p] of Object.entries(observation.parts)) {
    assert.ok(p.watertight && p.consistent_winding,name);
    assert.equal(p.non_manifold_edges+p.boundary_edges+p.degenerate_faces+p.nan_verts,0,name);
  }
  assert.equal(observation.parts.tower_0_shell.genus,1,'Cooling tower must be open through the centre');
  const glb=session.exportSceneBytes();
  const {scene}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'');
  const bounds=new THREE.Box3().setFromObject(scene);
  let triangles=0,meshes=0;
  scene.traverse(c=>{if(c.isMesh){meshes++;triangles+=(c.geometry.index?.count??c.geometry.attributes.position.count)/3;}});
  assert.equal(meshes,Object.keys(observation.parts).length);
  assert.ok(triangles<32000,`Triangle budget: ${triangles}`);
  assert.ok(Math.abs(bounds.min.y)<1e-6);
  const size=bounds.getSize(new THREE.Vector3()).toArray();
  assert.ok(size[0]<=48.001 && size[2]<=48.001);
  await fs.writeFile(new URL('nuclear-plant.forma',directory),source);
  await fs.writeFile(new URL('nuclear-plant.glb',directory),glb);
  await fs.writeFile(new URL('preview.png',directory),session.exportScenePngBytes(1400));
  const result={generator:'forma-3d@0.4.4',triangles,meshes,bytes:glb.byteLength,dimensionsMetres:size,strictGeometry:true,allPartsExported:true,openCoolingTowers:true,metresToWorld:.142/1.75,lotCells:[4,4],doorMetres:2.1};
  await fs.writeFile(new URL('validation.json',directory),JSON.stringify(result,null,2)+'\n');
  console.log(result);
} finally {session.free();}
