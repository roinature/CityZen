import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadForma } from 'forma-3d';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const directory = new URL('../client/public/models/pumping-station/', import.meta.url);
const lines = ['units("m")'];
const palette = {
  concrete: ['0.52,0.55,0.53', 0, 0.92], cream: ['0.84,0.82,0.69', 0.15, 0.7],
  blue: ['0.025,0.30,0.42', 0.45, 0.42], yellow: ['0.96,0.64,0.025', 0.3, 0.45],
  steel: ['0.48,0.57,0.59', 0.7, 0.4], dark: ['0.065,0.10,0.12', 0.4, 0.7],
  glass: ['0.08,0.25,0.31', 0.4, 0.26], red: ['0.65,0.09,0.045', 0.3, 0.5],
};
for (const [name, [color, metal, rough]] of Object.entries(palette)) lines.push(`def ${name}(s) = s | mat("${name}", color=(${color}), metallic=${metal}, roughness=${rough})`);
const part = (name, shape, mat) => lines.push(`${name.replaceAll("-", "n").replaceAll(".", "p")} = ${mat}(${shape})`);
const box = (n, x,y,z,w,d,h,m) => part(n, `box(${w},${d},${h},at=(${x},${y},${z+h/2}))`,m);
const cyl = (n,x,y,z,r,len,axis,m,segs=16) => part(n,`cyl(${r},${len},segs=${segs},axis=${axis},at=(${x},${y},${z}))`,m);
// A 22 m square industrial compound; all dimensions are metres, Z-up.
box('foundation',0,0,0,22,22,.22,'concrete');
box('rear_house',-8.7,6.5,.22,3,7.5,3.7,'cream');
box('rear_house_roof',-8.7,6.5,3.92,3.5,8,.22,'blue');
box('entry_door',-9.25,2.72,.22,1.05,.09,2.1,'dark');
box('entry_window',-7.9,2.71,1.4,.65,.10,1.2,'glass');
box('entry_lintel',-9.25,2.5,2.4,1.5,.55,.12,'blue');
for(let i=0;i<6;i++) box(`control_louvre_${i}`,-10.23,5,.65+i*.18,.1,1.2,.07,'steel');
box('switchgear',-9,-.3,.22,1.3,3,1.9,'cream');
box('switchgear_face',-8.32,-.3,.55,.04,2.6,1.25,'dark');
// Three parallel split-case pumps, motors, bolted valves and supported mains.
for (const [i,x] of [-5,0,5].entries()) {
  box(`pump_${i}_plinth`,x,.3,.22,3.8,6,.35,'concrete');
  box(`pump_${i}_housing`,x,.25,.57,2.5,2.8,2.4,'cream');
  box(`pump_${i}_lid`,x,.25,2.97,2.65,2.95,.16,'cream');
  box(`pump_${i}_seam`,x,-1.16,1.5,2.48,.035,.055,'dark');
  box(`pump_${i}_access`,x,-1.19,1.8,.85,.05,.65,'blue');
  box(`pump_${i}_number`,x,-1.23,2.05,.12,.04,.24,'cream');
  cyl(`pump_${i}_motor`,x,3.15,1.22,.62,2.6,'y','blue');
  cyl(`pump_${i}_motor_end`,x,4.48,1.22,.66,.16,'y','dark');
  box(`pump_${i}_motor_feet`,x,3.15,.57,1.7,2.45,.18,'steel');
  box(`pump_${i}_terminal`,x,3.1,1.73,.7,.8,.42,'blue');
  for(let f=0;f<7;f++) cyl(`pump_${i}_fin_${f}`,x,2.1+f*.3,1.22,.66,.065,'y','blue');
  cyl(`pump_${i}_inlet`,x,-5.5,1.12,.45,8.7,'y','yellow');
  cyl(`pump_${i}_outlet`,x,6.5,1.12,.4,3.8,'y','yellow');
  for(const y of [-8.6,-4.4,6.8]) {
    cyl(`pump_${i}_flange_${y}`,x,y,1.12,.59,.18,'y','blue');
    for(let b=0;b<8;b++) {
      const a=b*Math.PI/4;
      cyl(`pump_${i}_bolt_${y}_${b}`,x+.51*Math.cos(a),y-.12,1.12+.51*Math.sin(a),.045,.09,'y','steel',6);
    }
  }
  cyl(`pump_${i}_valve`,x,-4.4,1.68,.13,.65,'z','steel');
  part(`pump_${i}_handwheel`,`torus(.27,.045) | move(${x},-4.4,2.04)`,'red');
  box(`pump_${i}_wheel_spoke`,x,-4.4,2.01,.51,.055,.055,'red');
  for(const y of [-7,-3,6.2]) box(`pump_${i}_pipe_support_${y}`,x,y,.22,.8,.55,.51,'concrete');
  // Tier 1: screened intakes; tier 2: variable-speed motor drives.
  box(`tier1_screen_${i}`,x,-9.6,.22,1.7,1.2,.3,'dark');
  for(let g=0;g<5;g++) box(`tier1_grate_${i}_${g}`,x-.65+g*.32,-9.6,.52,.06,1.05,.04,'steel');
  box(`tier2_drive_${i}`,x,5.7,.22,1.1,.8,1.9,'cream');
  box(`tier2_display_${i}`,x,5.27,1.3,.55,.06,.45,'blue');
}
// Shared suction and discharge headers connect the parallel pump trains.
cyl('suction_header',0,-9.3,1.12,.5,12,'x','yellow');
cyl('discharge_header',0,8.1,1.12,.46,12,'x','yellow');
for(const y of [-9.3,8.1]) {
  part(`buried_main_${y}`,`tube([(5.9,${y},1.12),(6.8,${y},1.12),(7.3,${y},.62),(7.3,${y},.15)],r=.46)`,'yellow');
  box(`header_support_${y}`,-5.7,y,.22,.7,.9,.43,'concrete');
}
// Elevated maintenance bridge, 1.1 m guards, stairs with 0.18 m risers.
box('catwalk',0,-2.2,2.2,17.4,1.2,.12,'steel');
for(const x of [-8,-2.5,2.5,8]) box(`bridge_leg_${x}`,x,-2.2,.22,.12,.9,1.98,'dark');
for (const y of [-2.8,-1.6]) {
  for(let i=0;i<11;i++) box(`rail_post_${y}_${i}`,-8.5+i*1.55,y,2.32,.055,.055,1.1,'steel');
  for(const h of [2.86,3.4]) cyl(`rail_${y}_${h}`,-.75,y,h,.03,15.5,'x','steel',8);
  box(`toe_board_${y}`,-.75,y,2.32,15.5,.04,.13,'yellow');
}
box('stair_landing',8.1,-2.2,2.2,1.2,1.2,.12,'steel');
for(let i=0;i<11;i++) box(`stair_tread_${i}`,8.1,-6.2+i*.34,.22+i*.18,1.1,.36,.1,'steel');
for(const x of [7.52,8.68]) {
  part(`stair_stringer_${x}`,`tube([(${x},-6.37,.25),(${x},-2.63,2.23)],r=.06)`,'dark');
  part(`stair_rail_${x}`,`tube([(${x},-6.37,1.4),(${x},-2.63,3.38)],r=.035)`,'steel');
  for(let i=0;i<4;i++) box(`stair_post_${x}_${i}`,x,-6.2+i*1.12,.32+i*.60,.055,.055,1.05,'steel');
}
// Open-sided rear frame preserves the machinery silhouette at city camera angles.
for(const x of [-9.7,9.7]) box(`hall_column_${x}`,x,8,.22,.32,.4,5.4,'concrete');
box('hall_header',0,8,5.62,20,.45,.35,'blue');
box('hall_roof',3.5,8,5.97,13.3,3,.14,'cream');
box('tier3_booster_skid',3.5,8,6.11,5,2,.18,'steel');
for(const x of [2,4.9]) cyl(`tier3_pressure_${x}`,x,8,6.84,.42,1.1,'z','blue');
cyl('tier3_header',3.5,8,7.24,.16,4.6,'x','yellow');
const source = lines.join('\n')+'\n';
await fs.writeFile(new URL('pumping-station.forma',directory),source);
const session = (await loadForma()).createSession();
try {
  const observation = session.eval(source,{strict:true});
  assert.ok(observation.ok, observation.text);
  for(const [name,p] of Object.entries(observation.parts)) {
    assert.ok(p.watertight && p.consistent_winding, name);
    assert.equal(p.non_manifold_edges+p.boundary_edges+p.degenerate_faces+p.nan_verts,0,name);
  }
  const glb=session.exportSceneBytes();
  const {scene}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'');
  const bounds=new THREE.Box3().setFromObject(scene);
  let triangles=0,meshes=0;
  scene.traverse(c=>{if(c.isMesh){meshes++;triangles+=(c.geometry.index?.count??c.geometry.attributes.position.count)/3;}});
  assert.equal(meshes,Object.keys(observation.parts).length);
  assert.ok(triangles<24000,`Triangle budget: ${triangles}`);
  assert.ok(Math.abs(bounds.min.y)<1e-6);
  assert.ok(bounds.getSize(new THREE.Vector3()).x<=22.001 && bounds.getSize(new THREE.Vector3()).z<=22.001);
  await fs.writeFile(new URL('pumping-station.glb',directory),glb);
  await fs.writeFile(new URL('preview.png',directory),session.exportScenePngBytes(1200));
  const result={generator:'forma-3d@0.4.4',triangles,meshes,bytes:glb.byteLength,dimensionsMetres:bounds.getSize(new THREE.Vector3()).toArray(),strictGeometry:true,allPartsExported:true,metresToWorld:0.142/1.75,lotCells:[2,2],doorMetres:2.1,railingMetres:1.1,stairRiserMetres:.18};
  await fs.writeFile(new URL('validation.json',directory),JSON.stringify(result,null,2)+'\n');
  console.log(result);
} finally { session.free(); }
