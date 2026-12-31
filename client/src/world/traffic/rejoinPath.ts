import type { Path } from './RoadNetwork.js';
import { positionAt, TURN_SPEED } from './RoadNetwork.js';

/** Join a new lane ahead of the vehicle, keeping its exact physical pose at s=0. */
export function rejoinPath(source: Path, pose: {x:number;z:number;yaw:number;v:number}): {path:Path;startStep:number;joinLength:number} | null {
  if(source.xs.length<2)return null;
  const fx=Math.cos(pose.yaw),fz=-Math.sin(pose.yaw);
  let nearest=Infinity,at=0;
  for(let i=0;i<source.xs.length-1;i++){
    if(source.ss[i]>Math.max(4,pose.v*2))break;
    const ax=source.xs[i],az=source.zs[i],dx=source.xs[i+1]-ax,dz=source.zs[i+1]-az,length=Math.hypot(dx,dz);
    if(length<1e-6||(dx*fx+dz*fz)/length<.25)continue;
    const t=Math.max(0,Math.min(1,((pose.x-ax)*dx+(pose.z-az)*dz)/(length*length)));
    const distance=Math.hypot(ax+dx*t-pose.x,az+dz*t-pose.z);
    if(distance<nearest){nearest=distance;at=source.ss[i]+length*t;}
  }
  if(nearest>3)return null;
  let target=at+Math.max(.8,nearest*2+.4,Math.min(1.5,pose.v*.6));
  // Rejoin before an upcoming stop line, instead of bypassing its control event.
  const event=source.events.find(e=>e.sEntry>at+.25);
  const limit=Math.min(source.length-.04,event?event.sEntry-.12:Infinity);
  target=Math.min(target,limit);
  let end=positionAt(source,target);
  while(target<limit&&(end[0]-pose.x)*fx+(end[1]-pose.z)*fz<.3){target=Math.min(limit,target+.25);end=positionAt(source,target);}
  const distance=Math.hypot(end[0]-pose.x,end[1]-pose.z);
  if(target<=at+.05||distance<.15||(end[0]-pose.x)*fx+(end[1]-pose.z)*fz<.15)return null;
  const ahead=positionAt(source,Math.min(source.length,target+.04)),behind=positionAt(source,Math.max(0,target-.04));
  const tangentLength=Math.hypot(ahead[0]-behind[0],ahead[1]-behind[1]);if(tangentLength<1e-6)return null;
  const tx=(ahead[0]-behind[0])/tangentLength,tz=(ahead[1]-behind[1])/tangentLength,k=distance*.45;
  const path:Path={xs:[pose.x],zs:[pose.z],ss:[0],speed:[TURN_SPEED],stepS:[],events:[],length:0};
  const push=(x:number,z:number,speed:number)=>{
    const last=path.xs.length-1,d=Math.hypot(x-path.xs[last],z-path.zs[last]);if(d<1e-7)return;
    path.speed[last]=speed;path.length+=d;path.xs.push(x);path.zs.push(z);path.ss.push(path.length);path.speed.push(speed);
  };
  const n=Math.max(20,Math.ceil(distance/.04));
  for(let i=1;i<=n;i++){
    const t=i/n,m=1-t,a=m*m*m,b=3*m*m*t,c=3*m*t*t,d=t*t*t;
    push(a*pose.x+b*(pose.x+fx*k)+c*(end[0]-tx*k)+d*end[0],a*pose.z+b*(pose.z+fz*k)+c*(end[1]-tz*k)+d*end[1],TURN_SPEED);
  }
  const joinLength=path.length;
  let startStep=0;while(startStep+1<source.stepS.length&&source.stepS[startStep+1]<=target)startStep++;
  path.stepS=source.stepS.slice(startStep).map((s,i)=>i?joinLength+Math.max(0,s-target):0);
  for(let i=1;i<source.ss.length;i++)if(source.ss[i]>target+1e-6)push(source.xs[i],source.zs[i],source.speed[Math.max(0,i-1)]);
  return {path,startStep,joinLength};
}
