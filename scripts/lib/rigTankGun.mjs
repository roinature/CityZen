import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer-1';
await MeshoptDecoder.ready;

// The Abrams import retains each source part's own atlas rectangle even after geometry simplification.
// These are the original 35 texture sizes, in the export's node order.
const ABRAMS_SIDES=[128,256,512,128,512,32,128,1024,1024,128,256,64,256,32,64,128,128,256,64,256,256,256,128,256,256,1024,128,128,128,128,256,512,128,128,32];
function atlasTiles() {
 const pack=sizes=>{const free=[{x:0,y:0,w:2048,h:2048}],placed=[];for(const i of sizes.map((_,i)=>i).sort((a,b)=>sizes[b]-sizes[a])){const s=sizes[i];let best=-1;free.forEach((f,k)=>{if(f.w>=s&&f.h>=s&&(best<0||Math.min(f.w-s,f.h-s)<Math.min(free[best].w-s,free[best].h-s)))best=k;});if(best<0)return null;const[f]=free.splice(best,1);placed[i]={x:f.x,y:f.y,size:s};const wide=f.w-s>f.h-s;free.push(wide?{x:f.x+s,y:f.y,w:f.w-s,h:f.h}:{x:f.x+s,y:f.y,w:f.w-s,h:s});free.push(wide?{x:f.x,y:f.y+s,w:s,h:f.h-s}:{x:f.x,y:f.y+s,w:f.w,h:f.h-s});}return placed;};
 let low=0,high=1,tiles;for(let i=0;i<14;i++){const scale=i?(low+high)/2:1,fit=pack(ABRAMS_SIDES.map(s=>Math.max(16,Math.floor(s*scale))+8));if(fit){tiles=fit;low=scale;if(scale===1)break;}else high=scale;}return tiles;
}

/** Separate existing textured gun/turret triangles; keep every source triangle and atlas coordinate. */
export function rigTankGun(file, kind) {
 const data=readFileSync(file),jl=data.readUInt32LE(12),g=JSON.parse(data.subarray(20,20+jl)),binary=data.subarray(28+jl);
 if(g.asset.extras?.cityzenGunRig)return;
 const sourceMesh=kind==='military-vehicle'?g.nodes.find(n=>n.name==='military-hull-and-fixed-tracks')?.mesh:0;
 if(sourceMesh===undefined)throw Error('No source hull for '+kind);
 const types={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},widths={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
 const decoded=new Map();
 function bytes(id){if(decoded.has(id))return decoded.get(id);const v=g.bufferViews[id],e=v.extensions?.EXT_meshopt_compression;let out;
  if(e){out=new Uint8Array(e.count*e.byteStride);MeshoptDecoder.decodeGltfBuffer(out,e.count,e.byteStride,binary.subarray(e.byteOffset??0,(e.byteOffset??0)+e.byteLength),e.mode,e.filter);}
  else out=binary.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);decoded.set(id,out);return out;}
 function read(id){const a=g.accessors[id],v=g.bufferViews[a.bufferView],b=bytes(a.bufferView),T=types[a.componentType],w=widths[a.type],out=new T(a.count*w),stride=v.byteStride??w*T.BYTES_PER_ELEMENT;
  for(let i=0;i<a.count;i++){const start=(a.byteOffset??0)+i*stride;new Uint8Array(out.buffer,i*w*T.BYTES_PER_ELEMENT,w*T.BYTES_PER_ELEMENT).set(b.subarray(start,start+w*T.BYTES_PER_ELEMENT));}return{a,w,array:out};}
 const mesh=g.meshes[sourceMesh];if(mesh.primitives.length!==1)throw Error('Expected one source primitive');const primitive=mesh.primitives[0];
 const attrs=Object.fromEntries(Object.entries(primitive.attributes).map(([name,index])=>[name,read(index)]));const p=attrs.POSITION.array,uv=attrs.TEXCOORD_0.array,indices=read(primitive.indices).array;
 const buckets=[[],[],[]],tiles=kind==='abrams-tank'?atlasTiles():null,turretParts=new Set([0,4,8,9,13,14,17,28,34]);
 for(let i=0;i<indices.length;i+=3){const ids=[indices[i],indices[i+1],indices[i+2]];let part=0;
  if(kind==='military-vehicle'){
   const [x,y,z]=[0,1,2].map(k=>ids.reduce((sum,id)=>sum+p[id*3+k],0)/3);
   if(x>.263&&y>.298&&y<.346&&Math.abs(z)<.034)part=2;
  }else{
   const [u,v]=[0,1].map(k=>ids.reduce((sum,id)=>sum+uv[id*2+k],0)/3*2048);
   const source=tiles.findIndex(t=>u>=t.x&&u<=t.x+t.size&&v>=t.y&&v<=t.y+t.size);
   if(source<0)throw Error('Abrams triangle is outside its source atlas tiles');
   part=source===10?2:turretParts.has(source)?1:0;
  }
  buckets[part].push(...ids);
 }
 if(!buckets[2].length||kind==='abrams-tank'&&!buckets[1].length)throw Error('Empty gun rig');
 // Build new primitives but defer re-packing until all existing wheel meshes have been preserved.
 const sources=g.meshes.map(m=>m.primitives.map(pr=>({pr,attrs:Object.fromEntries(Object.entries(pr.attributes).map(([n,id])=>[n,read(id)])),indices:read(pr.indices).array})));
 const split=buckets.map(ids=>({pr:primitive,attrs,indices:Uint32Array.from(ids)}));sources[sourceMesh]=[split[0]];
 const root=g.scenes[g.scene??0].nodes[0],turretId=g.nodes.length,barrelId=turretId+1,muzzleId=turretId+2;
 const tp=kind==='military-vehicle'?[.26,.322,0]:[-.10,.282,0],gp=kind==='military-vehicle'?tp:[.03,.338,-.004],mp=kind==='military-vehicle'?[.365,.322,0]:[.5,.336,-.004];
 const nodeIds=[];if(buckets[1].length){const id=sources.length;sources.push([split[1]]);g.meshes.push({name:'gun-turret-surface',primitives:[]});nodeIds.push({name:'gun-turret-surface',mesh:id,translation:tp.map(x=>-x)});}
 const barrelMesh=sources.length;sources.push([split[2]]);g.meshes.push({name:'gun-barrel-surface',primitives:[]});
 g.nodes.push({name:'weapon-turret',translation:tp,extras:{maxYaw:kind==='military-vehicle'?.18:Math.PI},children:[barrelId]},
  {name:'weapon-barrel',translation:gp.map((v,k)=>v-tp[k]),extras:{minPitch:-.14,maxPitch:.42},children:[muzzleId]},
  {name:'weapon-muzzle',translation:mp.map((v,k)=>v-gp[k])});
 g.nodes[root].children??=[];g.nodes[root].children.push(turretId);
 for(const node of nodeIds){g.nodes[turretId].children.push(g.nodes.length);g.nodes.push(node);}
 g.nodes[barrelId].children.push(g.nodes.length);g.nodes.push({name:'gun-barrel-surface',mesh:barrelMesh,translation:gp.map(x=>-x)});
 const chunks=[],views=[],accessors=[];let offset=0;
 function view(b){const padded=Buffer.alloc(Math.ceil(b.length/4)*4);padded.set(b);const id=views.length;views.push({buffer:0,byteOffset:offset,byteLength:b.length});chunks.push(padded);offset+=padded.length;return id;}
 function accessor(array,a,w){const out={bufferView:view(Buffer.from(array.buffer,array.byteOffset,array.byteLength)),componentType:array instanceof Uint32Array?5125:a.componentType,type:a.type,count:array.length/w,...(a.normalized?{normalized:true}:{})};if(a.type==='VEC3'&&a.min){out.min=[Infinity,Infinity,Infinity];out.max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<array.length;i++){const k=i%3;out.min[k]=Math.min(out.min[k],array[i]);out.max[k]=Math.max(out.max[k],array[i]);}}return accessors.push(out)-1;}
 for(let mi=0;mi<sources.length;mi++)g.meshes[mi].primitives=sources[mi].map(({pr,attrs,indices})=>{const remap=new Map(),idx=Uint32Array.from(indices,id=>{if(!remap.has(id))remap.set(id,remap.size);return remap.get(id);}),attributes={};for(const[name,{a,w,array}]of Object.entries(attrs)){const out=new array.constructor(remap.size*w);for(const[from,to]of remap)for(let k=0;k<w;k++)out[to*w+k]=array[from*w+k];attributes[name]=accessor(out,a,w);}return{...pr,attributes,indices:accessor(idx,{componentType:5125,type:'SCALAR'},1)};});
 for(const image of g.images??[])image.bufferView=view(bytes(image.bufferView));
 g.accessors=accessors;g.bufferViews=views;g.buffers=[{byteLength:offset}];g.extensionsUsed=g.extensionsUsed?.filter(e=>e!=='EXT_meshopt_compression');g.extensionsRequired=g.extensionsRequired?.filter(e=>e!=='EXT_meshopt_compression');g.asset.extras={...g.asset.extras,cityzenGunRig:1};
 let json=Buffer.from(JSON.stringify(g));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const h=Buffer.alloc(20),bh=Buffer.alloc(8);h.writeUInt32LE(0x46546c67);h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+offset,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4e4f534a,16);bh.writeUInt32LE(offset);bh.writeUInt32LE(0x004e4942,4);writeFileSync(file,Buffer.concat([h,json,bh,...chunks]));
 console.log(kind+': hull/turret/barrel = '+buckets.map(b=>b.length/3).join('/')+' triangles; source surfaces retained');
}
