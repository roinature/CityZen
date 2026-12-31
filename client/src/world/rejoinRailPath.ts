import {rejoinPath} from './traffic/rejoinPath.js';
import {sampleRailPath,sliceRailPath,type RailPath,type RailPoints} from './RailNetwork.js';

/** Keep the complete formation's old path; only the track ahead of its nose changes. */
export function rejoinRailPath(old:RailPath,s:number,length:number,route:RailPath,v:number):{path:RailPath;s:number;mergeEnd:number}|null {
  const lead=.12,anchor=sampleRailPath(old,s+lead);
  const joined=rejoinPath({xs:route.xs,zs:route.zs,ss:route.ss,speed:route.speeds,stepS:route.stepS,length:route.length,events:[]},{...anchor,v});
  if(!joined)return null;
  const prefix=sliceRailPath(old,s-length-1,s+lead,false);
  const points:RailPoints={xs:[...prefix.xs],zs:[...prefix.zs],speeds:[...prefix.speeds],cellKeys:[...prefix.cellKeys],entryDirs:[...prefix.entryDirs],lanes:[...prefix.lanes]};
  const ss=[0];for(let i=1;i<points.xs.length;i++)ss.push(ss[i-1]+Math.hypot(points.xs[i]-points.xs[i-1],points.zs[i]-points.zs[i-1]));
  const prefixLength=ss.at(-1)!,target=route.length-(joined.path.length-joined.joinLength),shift=prefixLength+joined.joinLength-target;
  for(let i=1;i<joined.path.xs.length;i++){
    const ds=joined.path.ss[i],onJoin=ds<=joined.joinLength+1e-6;
    const sample=sampleRailPath(route,onJoin?target:target+ds-joined.joinLength),t=Math.min(1,ds/joined.joinLength),blend=t*t*(3-2*t);
    points.xs.push(joined.path.xs[i]);points.zs.push(joined.path.zs[i]);
    points.speeds.push(onJoin?Math.min(anchor.speed,sample.speed,joined.path.speed[i]):sample.speed);
    points.cellKeys.push(onJoin?`${Math.floor(joined.path.xs[i])},${Math.floor(joined.path.zs[i])}`:sample.cellKey);
    points.entryDirs.push(sample.entryDir);points.lanes.push(onJoin?anchor.lane+(sample.lane-anchor.lane)*blend:sample.lane);
    ss.push(prefixLength+ds);
  }
  return {s:prefixLength-lead,mergeEnd:prefixLength+joined.joinLength,path:{...points,ss,length:ss.at(-1)!,stepS:route.stepS.map(s=>s+shift),
    endCrossoverS:route.endCrossoverS===null?null:route.endCrossoverS+shift,endReserveS:route.endReserveS===null?null:route.endReserveS+shift,electrifiedShare:route.electrifiedShare}};
}
