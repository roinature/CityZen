import path from 'node:path';
import { exportGLB } from './lib/dlcModelKit.mjs';
import { buildDetailedJeep, buildDetailedSedan } from './lib/detailedWw2Cars.mjs';
for(const [file,build] of [['willys-jeep.glb',buildDetailedJeep],['vintage-sedan.glb',()=>buildDetailedSedan(false)],['staff-car.glb',()=>buildDetailedSedan(true)]]){
 await exportGLB(build(),path.resolve('dlc/ww2-times/models',file));console.log('Built detailed WWII car: '+file);
}
