import {isRoad,isRailTrack,isRailStation,type PlacedBuilding} from '../types/building.js';
import type {Position} from '../types/grid.js';
import {getEffectiveSize} from './placement.js';
import {getRailStationTrackCells} from './rail.js';
import {freeformHalfWidth} from './freeformTransport.js';
import {clipTransportLine} from './transportEdit.js';
import {polygonsOverlap,rectanglePolygon} from './parcelGeometry.js';
import {surfacePolygons} from './roadParcels.js';
export interface TransportArm extends Position {half:number}
export interface TransportJunction {point:Position;rails:boolean;arms:TransportArm[];ids:string[]}
export interface TransportCrossing {point:Position;road:TransportArm;rail:TransportArm;cells:string[];roadIds:string[];railIds:string[];native:boolean}
export interface TransportTopology {junctions:TransportJunction[];crossings:TransportCrossing[]}
interface Line {a:Position;b:Position;owner:PlacedBuilding;rails:boolean;native:boolean;half:number}
const EPS=1e-7;
const pointKey=(p:Position)=>`${Math.round(p.x*1e6)},${Math.round(p.z*1e6)}`;
const length=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.z-b.z);
const dirs=[[1,0],[0,1],[-1,0],[0,-1]];

/** Physical centrelines clipped to live pieces; sharing a reservation cell does not make a crossing. */
export function transportTopology(buildings:readonly PlacedBuilding[]):TransportTopology{
  const relevant=buildings.filter(b=>(isRoad(b.type)||isRailTrack(b.type)||isRailStation(b.type))&&!b.elevation&&!b.bridgeLevel);
  const occupancy=[new Map<string,PlacedBuilding>(),new Map<string,PlacedBuilding>()];
  for(const b of relevant){const {w,d}=getEffectiveSize(b.type,b.orientation),rail=!isRoad(b.type);for(let x=b.position.x;x<b.position.x+w;x++)for(let z=b.position.z;z<b.position.z+d;z++)occupancy[rail?1:0].set(`${x},${z}`,b);}
  const lines:Line[]=[];
  for(const b of relevant){
    const {w,d}=getEffectiveSize(b.type,b.orientation),rails=!isRoad(b.type),half=b.freeformSegments?freeformHalfWidth(b.type):rails?.43:((b.orientation??'EW')==='EW'?d:w)/2;
    const add=(a:Position,c:Position)=>{if(length(a,c)>EPS)lines.push({a,b:c,owner:b,rails,native:!!b.freeformSegments,half});};
    if(b.freeformSegments){for(const s of b.freeformSegments){const c=clipTransportLine(s.a,s.b,b.position.x,b.position.z,w,d);if(c)add(c[0],c[1]);}continue;}
    if(isRailStation(b.type)){for(const c of getRailStationTrackCells(b)){const p={x:c.x+.5,z:c.z+.5};add({x:p.x-(c.axis==='EW'?.5:0),z:p.z-(c.axis==='NS'?.5:0)},{x:p.x+(c.axis==='EW'?.5:0),z:p.z+(c.axis==='NS'?.5:0)});}continue;}
    const centre={x:b.position.x+w/2,z:b.position.z+d/2};let count=0;
    if(w===1&&d===1){for(const [dx,dz] of dirs){const n=occupancy[rails?1:0].get(`${b.position.x+dx},${b.position.z+dz}`);if(n&&n.id!==b.id){add(centre,{x:centre.x+dx*.5,z:centre.z+dz*.5});count++;}}}
    if(!count){const ew=(b.orientation??'EW')==='EW';add({x:centre.x-(ew?w/2:0),z:centre.z-(ew?0:d/2)},{x:centre.x+(ew?w/2:0),z:centre.z+(ew?0:d/2)});}
  }
  const nodes=new Map<string,{point:Position;rails:boolean;arms:TransportArm[];ids:Set<string>}>(),crosses=new Map<string,{point:Position;road:Line;rail:Line}>();
  const arm=(line:Line,p:Position)=>{const k=(line.rails?'r:':'d:')+pointKey(p),n=nodes.get(k)??{point:p,rails:line.rails,arms:[],ids:new Set<string>()};n.ids.add(line.owner.id);
    for(const end of [line.a,line.b]){const l=length(end,p);if(l<EPS)continue;const a={x:(end.x-p.x)/l,z:(end.z-p.z)/l,half:line.half};if(!n.arms.some(v=>v.x*a.x+v.z*a.z>.998))n.arms.push(a);}
    nodes.set(k,n);
  };
  const buckets=new Map<string,number[]>();
  for(let i=0;i<lines.length;i++){
    const a=lines[i],candidates=new Set<number>();
    for(let x=Math.floor(Math.min(a.a.x,a.b.x)-EPS);x<=Math.floor(Math.max(a.a.x,a.b.x)+EPS);x++)for(let z=Math.floor(Math.min(a.a.z,a.b.z)-EPS);z<=Math.floor(Math.max(a.a.z,a.b.z)+EPS);z++){
      const k=`${x},${z}`,list=buckets.get(k)??[];for(const j of list)candidates.add(j);list.push(i);buckets.set(k,list);
    }
    for(const j of candidates){const b=lines[j],ax=a.b.x-a.a.x,az=a.b.z-a.a.z,bx=b.b.x-b.a.x,bz=b.b.z-b.a.z,det=ax*bz-az*bx;
      if(Math.abs(det)<EPS)continue;
      const dx=b.a.x-a.a.x,dz=b.a.z-a.a.z,t=(dx*bz-dz*bx)/det,u=(dx*az-dz*ax)/det;
      if(t< -EPS||t>1+EPS||u< -EPS||u>1+EPS)continue;
      const p={x:a.a.x+ax*Math.max(0,Math.min(1,t)),z:a.a.z+az*Math.max(0,Math.min(1,t))};
      if(a.rails===b.rails){arm(a,p);arm(b,p);}else{const road=a.rails?b:a,rail=a.rails?a:b;const k=pointKey(p);if(!crosses.has(k)||road.native||rail.native)crosses.set(k,{point:p,road,rail});}
    }
  }
  const polygons=new Map<string,Position[][]>(),shape=(b:PlacedBuilding)=>{let p=polygons.get(b.id);if(!p)polygons.set(b.id,p=surfacePolygons(b));return p;};
  const crossings:TransportCrossing[]=[];
  for(const {point,road,rail} of crosses.values()){
    const rl=length(road.a,road.b),tl=length(rail.a,rail.b),rt={x:(road.b.x-road.a.x)/rl,z:(road.b.z-road.a.z)/rl,half:road.half},tt={x:(rail.b.x-rail.a.x)/tl,z:(rail.b.z-rail.a.z)/tl,half:rail.half};
    const reach=Math.min(12,(road.half+rail.half+.4)/Math.max(.12,Math.abs(rt.x*tt.z-rt.z*tt.x)));
    const cells:string[]=[],roadIds=new Set<string>(),railIds=new Set<string>();
    for(let x=Math.max(0,Math.floor(point.x-reach));x<=Math.ceil(point.x+reach);x++)for(let z=Math.max(0,Math.floor(point.z-reach));z<=Math.ceil(point.z+reach);z++){
      const rb=occupancy[0].get(`${x},${z}`),tb=occupancy[1].get(`${x},${z}`);if(!rb||!tb)continue;
      const rect=rectanglePolygon(x,z,1,1);
      if(shape(rb).some(a=>polygonsOverlap(a,rect)&&shape(tb).some(b=>polygonsOverlap(b,rect)&&polygonsOverlap(a,b)))){cells.push(`${x},${z}`);roadIds.add(rb.id);railIds.add(tb.id);}
    }
    if(cells.length)crossings.push({point,road:rt,rail:tt,cells,roadIds:[...roadIds],railIds:[...railIds],native:road.native||rail.native});
  }
  return {junctions:[...nodes.values()].filter(n=>n.arms.length>=3).map(n=>({point:n.point,rails:n.rails,arms:n.arms,ids:[...n.ids]})),crossings};
}
