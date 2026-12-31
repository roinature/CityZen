import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mat = (name, color, roughness=.6, metalness=0) => new THREE.MeshStandardMaterial({name, color, roughness, metalness});
const rubber=mat('ww2-tyre-rubber',0x252624,.92), tread=mat('ww2-tyre-tread',0x30312c,.95);
const steel=mat('ww2-weathered-steel',0x51564b,.52,.65), chrome=mat('ww2-polished-trim',0xbfc7c3,.22,.9);
const canvas=mat('ww2-canvas-upholstery',0x80765c,.97), dark=mat('ww2-chassis-and-seals',0x1e2422,.86);
const glass=new THREE.MeshPhysicalMaterial({name:'ww2-glass',color:0x30464c,roughness:.13,metalness:.12,clearcoat:1});
const lens=mat('ww2-headlamp-glass',0xe6d8ad,.22,.12), red=mat('ww2-tail-lamp',0x8e2018,.22,.25);
const white=mat('ww2-marking-ivory',0xd2cbb3,.9), seat=mat('ww2-leather',0x46392e,.85);
function mesh(g,geo,material,x=0,y=0,z=0){const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);g.add(m);return m;}
function box(g,w,h,d,m,x=0,y=0,z=0,r=.025){return mesh(g,(r <= .012 ? new THREE.BoxGeometry(w,h,d) : new RoundedBoxGeometry(w,h,d,2,Math.min(r,w/3,h/3,d/3))),m,x,y,z);}
function cyl(g,r,h,m,x,y,z,axis='z',r2=r){const geo=new THREE.CylinderGeometry(r,r2,h,32);if(axis==='z')geo.rotateX(Math.PI/2);if(axis==='x')geo.rotateZ(Math.PI/2);return mesh(g,geo,m,x,y,z);}
function line(g,points,m,r=.009){return mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),Math.max(8,points.length*5),r,6,false),m);}
function panel(g,points,m){const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));geo.setIndex([0,1,2,0,2,3]);geo.computeVertexNormals();const mm=m.clone();mm.side=THREE.DoubleSide;return mesh(g,geo,mm);}
/** A smoothly changing oval cross-section, rather than a stack of cuboids. */
function shell(g,sections,m){const positions=[],indices=[];const nx=48,nr=32;
 for(let i=0;i<=nx;i++){const x=sections[0][0]+(sections.at(-1)[0]-sections[0][0])*i/nx;let j=0;while(j<sections.length-2&&x>sections[j+1][0])j++;const t=(x-sections[j][0])/(sections[j+1][0]-sections[j][0]);const values=[1,2,3].map(k=>THREE.MathUtils.lerp(sections[j][k],sections[j+1][k],t*t*(3-2*t)));const [bottom,top,width]=values;
 for(let a=0;a<=nr;a++){const theta=2*Math.PI*a/nr;const yy=Math.sign(Math.sin(theta))*Math.pow(Math.abs(Math.sin(theta)),.6),zz=Math.sign(Math.cos(theta))*Math.pow(Math.abs(Math.cos(theta)),.65);positions.push(x,(top+bottom)/2+(top-bottom)/2*yy,width*zz);if(i<nx&&a<nr){const n=i*(nr+1)+a;indices.push(n,n+nr+1,n+1,n+1,n+nr+1,n+nr+2);}}}
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();return mesh(g,geo,m);}
function star(g,x,y,z,size){const shape=new THREE.Shape();for(let i=0;i<10;i++){const a=Math.PI/2+i*Math.PI/5,r=i%2?size*.42:size;const px=Math.cos(a)*r,py=Math.sin(a)*r;if(!i)shape.moveTo(px,py);else shape.lineTo(px,py);}shape.closePath();const m=mesh(g,new THREE.ShapeGeometry(shape),white,x,y,z);m.rotation.x=-Math.PI/2;return m;}
function wheel(g,x,z,r,width,paint,front,whitewall=false){
 const pivot=new THREE.Group();pivot.name=`axle-${g.userData.nextAxle??0}${front?'-front':''}`;g.userData.nextAxle=(g.userData.nextAxle??0)+1;pivot.position.set(x,r,z);pivot.userData.wheelRadius=r;g.add(pivot);
 // Rounded tire shoulder and inset steel rim. Axle origin stays exactly at the wheel centre.
 const profile=[[r*.52,-width*.45],[r*.78,-width*.55],[r*.96,-width*.43],[r,-width*.23],[r,width*.23],[r*.96,width*.43],[r*.78,width*.55],[r*.52,width*.45]].map(([a,b])=>new THREE.Vector2(a,b));
 const tyre=new THREE.LatheGeometry(profile,48);tyre.rotateX(Math.PI/2);mesh(pivot,tyre,rubber);
 cyl(pivot,r*.58,width*.94,paint,0,0,0);for(const side of [-1,1]){const zz=side*width*.52;cyl(pivot,r*.38,.018,paint,0,0,zz);cyl(pivot,r*.18,.045,whitewall?chrome:steel,0,0,zz+side*.018);
 const ring=new THREE.TorusGeometry(r*.68,whitewall?r*.045:r*.012,6,48);mesh(pivot,ring,whitewall?white:rubber,0,0,zz);
 for(let n=0;n<6;n++){const a=n*Math.PI/3;cyl(pivot,r*.036,.024,chrome,Math.cos(a)*r*.28,Math.sin(a)*r*.28,zz+side*.023);cyl(pivot,r*.066,.012,dark,Math.cos(a)*r*.45,Math.sin(a)*r*.45,zz+side*.006);}}
 for(let n=0;n<40;n++){const a=n*Math.PI/20;for(const side of [-1,1]){const t=box(pivot,r*.115,.018,width*.48,tread,Math.sin(a)*r,Math.cos(a)*r,side*width*.23,.004);t.rotation.z=-a;t.rotation.y=side*.32;}}
 return pivot;
}
function arch(g,x,z,r,paint){const shape=new THREE.Shape();shape.absarc(0,0,r+.13,0,Math.PI,false);shape.lineTo(-r-.045,0);shape.absarc(0,0,r+.045,Math.PI,0,true);shape.closePath();const geo=new THREE.ExtrudeGeometry(shape,{depth:.3,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.025,bevelThickness:.025,curveSegments:32});geo.translate(0,0,-.15);mesh(g,geo,paint,x,r,z);}
function lamp(g,x,y,z,r=.10){cyl(g,r+.025,.065,chrome,x,y,z,'x');cyl(g,r,.073,lens,x+.015,y,z,'x');for(let i=-2;i<=2;i++)line(g,[[x+.055,y-r*.75,z+i*r*.25],[x+.055,y+r*.75,z+i*r*.25]],chrome,.002);}
function steering(g,x,y,z){const torus=mesh(g,new THREE.TorusGeometry(.17,.014,8,32),dark,x,y,z);torus.rotation.y=Math.PI/2-.35;line(g,[[x+.18,y-.24,z],[x,y,z]],steel,.018);for(let n=0;n<3;n++){const a=n*2*Math.PI/3;line(g,[[x,y,z],[x+Math.sin(a)*.06,y+Math.cos(a)*.15,z+Math.sin(a)*.15]],steel,.008);}}

export function buildDetailedJeep(){const g=new THREE.Group();g.name='ww2-willys-jeep';const paint=mat('ww2-jeep-olive-drab',0x535e3e,.76,.18);
 box(g,2.94,.16,1.12,dark,0,.38,0);box(g,1.65,.12,1.38,paint,-.58,.55,0);box(g,.08,.55,1.42,paint,-1.36,.78,0);box(g,.64,.45,1.25,paint,-1.02,.78,0);
 for(const side of [-1,1]){box(g,1.35,.27,.055,paint,-.65,.68,side*.69);box(g,.64,.2,.065,paint,-1.01,.94,side*.67);box(g,.63,.07,.28,paint,-.14,.48,side*.78);line(g,[[-.66,.72,side*.77],[-.15,.72,side*.77]],steel,.025);}
 box(g,1.20,.42,1.06,paint,.86,.81,0);box(g,1.24,.055,1.10,paint,.87,1.045,0);
 for(const side of [-1,1]){box(g,1.02,.055,.40,paint,.90,.82,side*.69);box(g,.08,.37,.38,paint,.43,.66,side*.69);box(g,1.01,.075,.36,paint,-.96,.97,side*.69);for(let i=0;i<6;i++)box(g,.025,.17,.015,dark,.56+i*.115,.84,side*.538);for(const x of [.46,1.23]){box(g,.035,.15,.02,steel,x,.98,side*.56);cyl(g,.018,.025,chrome,x,1.055,side*.57);}}
 box(g,.085,.58,1.32,paint,1.46,.76,0);box(g,.095,.40,.83,dark,1.51,.78,0);for(let i=-4;i<=4;i++)box(g,.105,.42,.045,paint,1.52,.78,i*.095,.018);for(const z of [-.53,.53])lamp(g,1.52,.91,z,.12);
 box(g,.14,.13,1.64,steel,1.65,.42,0);box(g,.12,.11,1.57,steel,-1.55,.43,0);
 const windshield=box(g,.035,.57,1.29,paint,.20,1.37,0);windshield.rotation.z=.10;
 for(const side of [-1,1]){box(g,.043,.48,.59,glass,.225,1.38,side*.316);box(g,.051,.5,.025,paint,.248,1.38,side*.63);line(g,[[.255,1.20,side*.4],[.27,1.42,side*.18]],dark,.009);}
 box(g,.05,.55,.035,paint,.25,1.37,0);box(g,.07,.065,1.31,paint,.20,1.66,0);box(g,.10,.26,1.19,paint,.12,1.01,0);
 for(const z of [-.32,.32]){box(g,.52,.12,.48,canvas,-.39,.72,z,.06);const back=box(g,.12,.48,.48,canvas,-.67,.96,z,.06);back.rotation.z=-.12;for(let n=0;n<5;n++)line(g,[[-.57,.792,z-.18+n*.09],[-.24,.792,z-.18+n*.09]],seat,.003);}
 box(g,.43,.11,1.16,canvas,-1.05,.84,0,.045);box(g,.09,.33,1.16,canvas,-1.27,1.01,0,.045);
 steering(g,-.03,1.12,.33);for(let i=0;i<4;i++)cyl(g,i===0?.06:.036,.012,dark,.065,1.04,(i-1.5)*.15,'x');line(g,[[-.28,.62,0],[-.22,.92,0]],steel,.012);cyl(g,.04,.05,dark,-.22,.93,0,'y');
 for(const x of [-1.02,1.05])for(const z of [-.71,.71])wheel(g,x,z,.36,.22,paint,x>0);
 // Fixed spare: intentionally outside the animated axle hierarchy.
 const spare=new THREE.Group();spare.position.set(-1.53,.97,.18);spare.rotation.y=Math.PI/2;g.add(spare);cyl(spare,.35,.20,rubber,0,0,0);cyl(spare,.20,.225,paint,0,0,0);
 box(g,.13,.57,.28,paint,-1.48,.91,-.43);for(const side of [-1,1])cyl(g,.045,.055,red,-1.43,.65,side*.52,'x');
 star(g,.89,1.075,0,.30);for(const side of [-1,1]){line(g,[[.13,1.16,side*.65],[.13,1.42,side*.92]],steel,.014);cyl(g,.085,.025,chrome,.13,1.42,side*.92);}
 return compact(g);}

export function buildDetailedSedan(staff=false){const g=new THREE.Group();g.name=staff?'ww2-staff-car':'ww2-vintage-sedan';const paint=new THREE.MeshPhysicalMaterial({name:staff?'ww2-staff-olive-paint':'ww2-sedan-midnight-paint',color:staff?0x4b563b:0x182d3d,roughness:staff?.62:.32,metalness:.26,clearcoat:staff?.18:.6});const trim=staff?steel:chrome;
 box(g,3.85,.17,1.27,dark,0,.37,0);shell(g,[[-2.03,.52,.84,.53],[-1.80,.45,.99,.69],[-1.2,.46,1.03,.70],[.1,.46,1.02,.70],[1.2,.48,1.00,.60],[1.92,.55,.95,.52],[2.04,.60,.87,.41]],paint);
 // Flowing pre-war wings, separate from the rotating tires.
 for(const x of [-1.30,1.30])for(const side of [-1,1]){arch(g,x,side*.75,.35,paint);wheel(g,x,side*.79,.35,.20,staff?paint:trim,x>0,!staff);}
 for(const side of [-1,1]){box(g,2.20,.08,.32,dark,-.06,.42,side*.78,.035);box(g,2.18,.035,.035,trim,-.06,.46,side*.94,.012);}
 // All-round glazing with a painted curved roof, pillars, window seals and divided screens.
 shell(g,[[-1.25,1.02,1.10,.58],[-.95,1.02,1.54,.62],[-.62,1.02,1.64,.61],[.30,1.02,1.60,.58],[.68,1.02,1.14,.60]],glass);
 shell(g,[[-1.03,1.44,1.48,.40],[-.84,1.50,1.66,.59],[-.45,1.55,1.70,.61],[.16,1.53,1.67,.58],[.46,1.44,1.50,.42]],paint);
 for(const side of [-1,1]){const zz=side*.63;line(g,[[-1.18,1.04,zz],[-.91,1.49,zz*.94],[-.59,1.60,zz*.96],[.28,1.57,zz*.94],[.64,1.07,zz]],trim,.017);line(g,[[-1.18,1.03,zz],[.66,1.03,zz]],trim,.015);line(g,[[-.26,1.06,side*.65],[-.26,1.61,side*.60]],paint,.034);line(g,[[-1.13,.54,side*.70],[-1.08,1.0,side*.72]],dark,.005);line(g,[[-.26,.51,side*.705],[-.26,1.03,side*.705]],dark,.005);line(g,[[.65,.57,side*.70],[.65,1.01,side*.70]],dark,.005);
 for(const x of [-.84,.28])box(g,.15,.025,.045,trim,x,1.0,side*.72,.012);line(g,[[-1.7,.88,side*.66],[-1.1,.97,side*.72],[.65,.97,side*.72],[1.5,.90,side*.60]],trim,.009);
 lamp(g,1.85,.88,side*.64,.12);box(g,.06,.10,.13,red,-1.98,.74,side*.52,.025);line(g,[[.62,1.12,side*.42],[.49,1.38,side*.18]],dark,.008);
 }
 // Sloping split windshield and rear screen frames.
 line(g,[[.68,1.08,0],[.39,1.57,0]],trim,.013);line(g,[[-1.24,1.09,-.50],[-.94,1.48,-.53],[-.94,1.48,.53],[-1.24,1.09,.50]],trim,.013);
 // A tall waterfall radiator grille, side bonnet vents and separate headlamp buckets.
 box(g,.09,.54,.56,trim,2.04,.80,0,.07);box(g,.10,.44,.44,dark,2.09,.80,0,.04);for(let i=-5;i<=5;i++)box(g,.11,.42,.018,trim,2.10,.80,i*.036,.006);
 for(const side of [-1,1])for(let i=0;i<9;i++)box(g,.023,.16,.016,staff?dark:trim,.77+i*.09,.85,side*.607,.004);
 box(g,.12,.11,1.75,trim,2.10,.39,0,.045);box(g,.12,.11,1.75,trim,-2.08,.40,0,.045);for(const x of [-2.12,2.14])for(const z of [-.54,.54])box(g,.12,.19,.065,trim,x,.43,z,.02);
 box(g,.04,.13,.36,dark,-2.15,.62,0,.015);box(g,.04,.12,.32,dark,2.18,.57,0,.015);line(g,[[1.87,1.02,0],[1.87,1.11,0],[1.68,1.10,0]],trim,.014);
 if(staff){star(g,1.14,1.02,0,.28);for(const side of [-1,1]){const marking=star(g,-.58,.80,side*.72,.19);marking.rotation.x=0;marking.rotation.y=side>0?0:Math.PI;}}
 // Bench seats, dashboard and steering are visible through the dark glazing at close range.
 for(const x of [-.72,.10]){box(g,.42,.16,1.12,staff?canvas:seat,x,.83,0,.06);box(g,.11,.42,1.1,staff?canvas:seat,x-.23,1.03,0,.05);}steering(g,.43,1.12,.30);
 return compact(g);}


/** One mesh per material per axle/body: detail is shared without hundreds of draw calls. */
function compact(source) {
 source.updateMatrixWorld(true);
 const root=new THREE.Group();root.name=source.name;
 const targets=new Map(),buckets=new Map();
 source.traverse(node=>{
  if(!node.isMesh)return;
  let joint=node.parent;while(joint&& !/^axle-/.test(joint.name))joint=joint.parent;
  const key=(joint?.name??'body')+':'+node.material.uuid;
  let target=root;
  if(joint){if(!targets.has(joint.name)){const g=new THREE.Group();g.name=joint.name;g.userData={...joint.userData};g.position.setFromMatrixPosition(joint.matrixWorld);root.add(g);targets.set(joint.name,g);}target=targets.get(joint.name);}
  const geo=node.geometry.clone().applyMatrix4(node.matrixWorld);
  if(joint)geo.translate(-target.position.x,-target.position.y,-target.position.z);
  if(!geo.index)geo.setIndex(Array.from({length:geo.getAttribute('position').count},(_,i)=>i));
  if(!geo.getAttribute('uv'))geo.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count*2),2));
  if(!buckets.has(key))buckets.set(key,{target,material:node.material,parts:[]});buckets.get(key).parts.push(geo);
 });
 for(const {target,material,parts} of buckets.values()){const merged=mergeGeometries(parts);if(!merged)throw Error('Cannot merge WWII detail');mesh(target,merged,material);for(const part of parts)part.dispose();}
 return root;
}
