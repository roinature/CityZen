import { readFileSync, writeFileSync } from 'node:fs';

/** Belt path measured on the normalized uploaded vehicle, beneath its existing mudguards. */
export function rigWw2Tracks(file) {
 const data=readFileSync(file),size=data.readUInt32LE(12),g=JSON.parse(data.subarray(20,20+size));
 const root=g.nodes.find(node=>node.name==='military-vehicle');
 if(!root)throw Error('The WWII track rig needs the normalized military vehicle');
 root.extras={...root.extras,trackBelts:[{
  path:[[-.365,.156],[-.23,.152],[-.07,.149],[.10,.151],[.28,.158],[.426,.176],[.475,.157],[.490,.112],[.470,.067],[.421,.044],[.32,.012],[.12,.009],[-.10,.009],[-.28,.015],[-.374,.029],[-.422,.055],[-.434,.093],[-.413,.137]],
  zCenters:[-.18,.18],width:.089,thickness:.006,links:108,
 }]};
 let json=Buffer.from(JSON.stringify(g));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
 const header=Buffer.from(data.subarray(0,20)),bin=data.subarray(20+size);
 header.writeUInt32LE(20+json.length+bin.length,8);header.writeUInt32LE(json.length,12);
 writeFileSync(file,Buffer.concat([header,json,bin]));
}
