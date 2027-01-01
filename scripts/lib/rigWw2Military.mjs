import { readFileSync, writeFileSync } from 'node:fs';
import { rigWw2Tracks } from './rigWw2Tracks.mjs';
import { rigTankGun } from './rigTankGun.mjs';

/** Separate the uploaded model's existing wheel faces; retain its UVs, textures and rest pose. */
export function rigWw2Military(file) {
 const data=readFileSync(file),jsonLength=data.readUInt32LE(12),g=JSON.parse(data.subarray(20,20+jsonLength));
 if(g.asset.extras?.cityzenWheelRig) { rigWw2Tracks(file); rigTankGun(file, 'military-vehicle'); return; }
 if(g.meshes.length!==1||g.meshes[0].primitives.length!==1)throw Error('Expected the normalized single-mesh military import');
 const binary=data.subarray(28+jsonLength),primitive=g.meshes[0].primitives[0];
 const types={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array},widths={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
 function read(id){const a=g.accessors[id],v=g.bufferViews[a.bufferView],Type=types[a.componentType],w=widths[a.type],out=new Type(a.count*w),start=(v.byteOffset??0)+(a.byteOffset??0),stride=v.byteStride??w*Type.BYTES_PER_ELEMENT;
 for(let i=0;i<a.count;i++){const b=binary.subarray(start+i*stride,start+i*stride+w*Type.BYTES_PER_ELEMENT);new Uint8Array(out.buffer,i*w*Type.BYTES_PER_ELEMENT,b.length).set(b);}return {a,w,array:out};}
 const attributes=Object.fromEntries(Object.entries(primitive.attributes).map(([k,v])=>[k,read(v)])),pos=attributes.POSITION.array,indices=read(primitive.indices).array;
 // Measured on the normalized side profile. Road wheels, rear idlers and front sprockets.
 const wheelSpecs=[[-.367,.091,.047],[-.246,.061,.049],[-.116,.061,.049],[.014,.061,.049],[.145,.061,.049],[.295,.061,.049],[.435,.113,.052]].flatMap(([x,y,r])=>[-1,1].map(side=>({x,y,z:side*.18,r,side})));
 const buckets=Array.from({length:wheelSpecs.length+1},()=>[]);
 for(let n=0;n<indices.length;n+=3){const ids=[indices[n],indices[n+1],indices[n+2]];let bucket=0;
 for(let w=0;w<wheelSpecs.length;w++){const s=wheelSpecs[w];if(ids.every(v=>s.side*pos[v*3+2]>.147&&(pos[v*3]-s.x)**2+(pos[v*3+1]-s.y)**2<s.r*s.r)){bucket=w+1;break;}}
 buckets[bucket].push(...ids);}
 // Keep the original closed mesh beneath the rotating caps. A generated mesh has no clean
 // wheel/body topology; this prevents gaps at irregular seams while its textured wheel faces roll.
 buckets[0]=Array.from(indices);
 const chunks=[],views=[],accessors=[];let offset=0;
 function view(bytes){const b=Buffer.alloc(Math.ceil(bytes.length/4)*4);b.set(bytes);const id=views.length;views.push({buffer:0,byteOffset:offset,byteLength:bytes.length});chunks.push(b);offset+=b.length;return id;}
 function accessor(array,source,w){const a={bufferView:view(Buffer.from(array.buffer,array.byteOffset,array.byteLength)),componentType:array instanceof Float32Array?5126:array instanceof Uint32Array?5125:source.componentType,count:array.length/w,type:source.type};if(source.normalized)a.normalized=true;
 if(source.type==='VEC3'&&array instanceof Float32Array){a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<array.length;i++){const k=i%3;a.min[k]=Math.min(a.min[k],array[i]);a.max[k]=Math.max(a.max[k],array[i]);}}
 return accessors.push(a)-1;}
 const nodes=[{name:'military-vehicle',children:[]}],meshes=[];
 for(let i=0;i<buckets.length;i++){if(!buckets[i].length)throw Error('Empty wheel region '+i);const remap=new Map(),compact=Uint32Array.from(buckets[i],old=>{if(!remap.has(old))remap.set(old,remap.size);return remap.get(old);}),attrs={};
 const s=wheelSpecs[i-1];
 for(const [name,{a,w,array}]of Object.entries(attributes)){const out=new array.constructor(remap.size*w);for(const [old,to]of remap)for(let k=0;k<w;k++)out[to*w+k]=array[old*w+k]-(i&&name==='POSITION'?[s.x,s.y,s.z][k]:0)+(i&&name==='POSITION'&&k===2?s.side*.001:0);attrs[name]=accessor(out,a,w);}
 const meshId=meshes.length;meshes.push({name:i?'military-wheel-'+i:'military-hull-and-tracks',primitives:[{attributes:attrs,indices:accessor(compact,{type:'SCALAR'},1),material:primitive.material}]});
 const id=nodes.length;nodes[0].children.push(id);nodes.push({name:i?'axle-'+(i-1):'military-hull-and-fixed-tracks',...(i?{translation:[s.x,s.y,s.z],extras:{wheelRadius:s.r}}:{}),mesh:meshId});
 // vehicleJointOf deliberately reads ancestors, so meshes sit inside their axle groups.
 if(i){const child=nodes.length;delete nodes[id].mesh;nodes[id].children=[child];nodes.push({name:'military-wheel-mesh-'+i,mesh:meshId});}
 }
 for(const image of g.images??[]){const v=g.bufferViews[image.bufferView];image.bufferView=view(binary.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength));}
 g.meshes=meshes;g.nodes=nodes;g.scenes=[{nodes:[0]}];g.scene=0;g.accessors=accessors;g.bufferViews=views;g.buffers=[{byteLength:offset}];g.asset.extras={...g.asset.extras,cityzenWheelRig:1};
 let json=Buffer.from(JSON.stringify(g));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const h=Buffer.alloc(20),bh=Buffer.alloc(8);h.writeUInt32LE(0x46546c67,0);h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+offset,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4e4f534a,16);bh.writeUInt32LE(offset,0);bh.writeUInt32LE(0x004e4942,4);writeFileSync(file,Buffer.concat([h,json,bh,...chunks]));
 rigWw2Tracks(file);
 rigTankGun(file, 'military-vehicle');
 const wheelTriangles=buckets.slice(1).reduce((n,b)=>n+b.length/3,0);
 console.log('Rigged uploaded military vehicle: '+wheelSpecs.length+' rotating wheels; '+buckets.slice(1).reduce((n,b)=>n+b.length/3,0)+' wheel triangles; original closed mesh and tracks retained.');
 return {wheelTriangles,totalTriangles:indices.length/3+wheelTriangles};
}
