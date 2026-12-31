import {isRoad,isRailTrack,isRailStation,type BuildingType,type PlacedBuilding} from '../types/building.js';
import type {Position} from '../types/grid.js';
import {getEffectiveSize} from './placement.js';
import {freeformHalfWidth} from './freeformTransport.js';
import {pointSegmentDistance} from './parcelGeometry.js';
const EPS=1e-6;
const key=(p:Position)=>`${Math.round(p.x/EPS)},${Math.round(p.z/EPS)}`;
const distance=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.z-b.z);
const mix=(a:Position,b:Position,t:number):Position=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
export function clipTransportLine(a:Position,b:Position,x:number,z:number,w:number,d:number):[Position,Position]|null{
  let lo=0,hi=1;
  for(const [p,v,min,max] of [[a.x,b.x-a.x,x,x+w],[a.z,b.z-a.z,z,z+d]]){
    if(Math.abs(v)<1e-10){if(p<min-EPS||p>max+EPS)return null;continue;}
    const p0=(min-p)/v,p1=(max-p)/v;lo=Math.max(lo,Math.min(p0,p1));hi=Math.min(hi,Math.max(p0,p1));
  }
  return hi-lo>EPS?[mix(a,b,lo),mix(a,b,hi)]:null;
}
interface Ref {owner:PlacedBuilding;index:number;source:string}
interface Edge {a:Position;b:Position;refs:Ref[]}
export interface FreeformSelection {ids:string[];parts:Map<string,Set<number>>;edges:Edge[];ends:Position[]}
function project(p:Position,a:Position,b:Position){const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1)));return {...mix(a,b,t),t};}

/** Trace the straightest continuation, retaining per-piece segment ownership at shared junctions. */
export function selectFreeformRoute(buildings:readonly PlacedBuilding[],point:Position,rails=false,tolerance?:number):FreeformSelection{
  const edges:Edge[]=[],lookup=new Map<string,number>(),nodes=new Map<string,number[]>();
  for(const owner of buildings){
    if(!(rails?isRailTrack(owner.type):isRoad(owner.type))||!owner.freeformSegments||owner.elevation)continue;
    const {w,d}=getEffectiveSize(owner.type,owner.orientation);
    owner.freeformSegments.forEach((s,index)=>{
      const clipped=clipTransportLine(s.a,s.b,owner.position.x,owner.position.z,w,d);if(!clipped)return;
      const ka=key(clipped[0]),kb=key(clipped[1]),k=ka<kb?ka+':'+kb:kb+':'+ka;
      const source=[key(s.a),key(s.b)].sort().join(':');
      const existing=lookup.get(k);if(existing!==undefined){edges[existing].refs.push({owner,index,source});return;}
      const id=edges.length;lookup.set(k,id);edges.push({a:clipped[0],b:clipped[1],refs:[{owner,index,source}]});
      for(const p of clipped){const k=key(p),list=nodes.get(k)??[];list.push(id);nodes.set(k,list);}
    });
  }
  let seed=-1,best=Infinity;
  edges.forEach((e,i)=>{const d=pointSegmentDistance(point,e.a,e.b);if(d<best&&d<=(tolerance??freeformHalfWidth(e.refs[0].owner.type)+.2)){seed=i;best=d;}});
  if(seed<0)return {ids:[],parts:new Map(),edges:[],ends:[]};
  const chosen=new Set<number>([seed]),ends:Position[]=[];
  const walk=(start:Position,previous:Position)=>{
    let at=start,from=previous;
    for(let count=0;count<edges.length;count++){
      const dx=at.x-from.x,dz=at.z-from.z,l=Math.hypot(dx,dz)||1;
      const next=(nodes.get(key(at))??[]).filter(i=>!chosen.has(i)).map(id=>{
        const e=edges[id],p=key(e.a)===key(at)?e.b:e.a,n=distance(p,at)||1;return{id,p,score:((p.x-at.x)*dx+(p.z-at.z)*dz)/(n*l)};
      }).sort((a,b)=>b.score-a.score);
      if(!next.length||next[0].score<.2||(next[1]&&next[0].score-next[1].score<.05)){ends.push(at);return;}
      chosen.add(next[0].id);from=at;at=next[0].p;
    }
    ends.push(at);
  };
  walk(edges[seed].a,edges[seed].b);walk(edges[seed].b,edges[seed].a);
  const selected=[...chosen].map(i=>edges[i]),parts=new Map<string,Set<number>>();
  const include=(ref:Ref)=>{const indices=parts.get(ref.owner.id)??new Set<number>();indices.add(ref.index);parts.set(ref.owner.id,indices);};
  for(const e of selected)for(const ref of e.refs)include(ref);
  // Wide ribbons also reserve side pieces which their centreline never enters.
  const sourceRanges=new Map<string,Array<[Position,Position]>>();
  for(const e of selected)for(const ref of e.refs){const list=sourceRanges.get(ref.source)??[];list.push([e.a,e.b]);sourceRanges.set(ref.source,list);}
  for(const owner of buildings)if((rails?isRailTrack(owner.type):isRoad(owner.type))&&owner.freeformSegments){
    const {w,d}=getEffectiveSize(owner.type,owner.orientation);
    owner.freeformSegments.forEach((s,index)=>{
      const source=[key(s.a),key(s.b)].sort().join(':'),ranges=sourceRanges.get(source);if(!ranges)return;
      const values=[{x:owner.position.x,z:owner.position.z},{x:owner.position.x+w,z:owner.position.z},{x:owner.position.x+w,z:owner.position.z+d},{x:owner.position.x,z:owner.position.z+d}].map(p=>project(p,s.a,s.b).t);
      if(ranges.some(([a,b])=>{const a0=project(a,s.a,s.b).t,b0=project(b,s.a,s.b).t;return Math.min(Math.max(...values),Math.max(a0,b0))-Math.max(Math.min(...values),Math.min(a0,b0))>EPS;}))include({owner,index,source});
    });
  }
  return {ids:[...parts.keys()],parts,edges:selected,ends};
}
export interface TransportReshape {path:Position[];removedIds:string[];retained:PlacedBuilding[];anchors:Position[];reason?:string}

/** Keep T-branches and tiled/station approaches attached; shared pieces lose only the edited arm. */
export function planTransportReshape(buildings:readonly PlacedBuilding[],type:BuildingType,path:readonly Position[],ids:readonly string[]):TransportReshape{
  const empty={path:[...path],removedIds:[] as string[],retained:[] as PlacedBuilding[],anchors:[] as Position[]};
  if(!ids.length)return empty;
  const rails=isRailTrack(type),selection=selectFreeformRoute(buildings,path[0],rails,3);
  if(!selection.ids.length||ids.some(id=>!selection.parts.has(id)))return {...empty,reason:'Start on the selected freeform route'};
  const removedIds:string[]=[],retained:PlacedBuilding[]=[],remaining:PlacedBuilding[]=[];
  for(const b of buildings){const selected=selection.parts.get(b.id);if(!selected){remaining.push(b);continue;}
    const segments=b.freeformSegments!.filter((_,i)=>!selected.has(i));
    if(segments.length){const next={...b,freeformSegments:segments};retained.push(next);remaining.push(next);}else removedIds.push(b.id);
  }
  const anchors=new Map<string,Position>(),add=(p:Position)=>anchors.set(key(p),p);
  const nodes=new Map<string,{p:Position;neighbours:Set<string>}>();
  for(const b of remaining)if((rails?isRailTrack(b.type):isRoad(b.type))&&b.freeformSegments){const {w,d}=getEffectiveSize(b.type,b.orientation);
    for(const s of b.freeformSegments){const c=clipTransportLine(s.a,s.b,b.position.x,b.position.z,w,d);if(!c)continue;
      for(const [a,z] of [[c[0],c[1]],[c[1],c[0]]]){const k=key(a),n=nodes.get(k)??{p:a,neighbours:new Set<string>()};n.neighbours.add(key(z));nodes.set(k,n);}
    }
  }
  const touches=(p:Position)=>selection.edges.some(e=>pointSegmentDistance(p,e.a,e.b)<EPS);
  for(const n of nodes.values())if(n.neighbours.size===1&&touches(n.p))add(n.p);
  for(const p of selection.ends)if(nodes.has(key(p)))add(p);
  const tiles=remaining.filter(b=>!b.freeformSegments&&(rails?(isRailTrack(b.type)||isRailStation(b.type)):isRoad(b.type))&&!b.elevation);
  const tileCells=new Map<string,PlacedBuilding>();for(const b of tiles){const {w,d}=getEffectiveSize(b.type,b.orientation);for(let x=b.position.x;x<b.position.x+w;x++)for(let z=b.position.z;z<b.position.z+d;z++)tileCells.set(`${x},${z}`,b);}
  for(const b of tiles){const {w,d}=getEffectiveSize(b.type,b.orientation),centre={x:b.position.x+w/2,z:b.position.z+d/2};
    for(const p of selection.ends){const q={x:Math.max(b.position.x,Math.min(b.position.x+w,p.x)),z:Math.max(b.position.z,Math.min(b.position.z+d,p.z))};if(distance(p,q)<.6)add(p);}
    const neighbours=new Map<string,Position>();for(let x=b.position.x;x<b.position.x+w;x++)for(let z=b.position.z;z<b.position.z+d;z++)for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){const other=tileCells.get(`${x+dx},${z+dz}`);if(other&&other.id!==b.id)neighbours.set(other.id,{x:dx,z:dz});}
    if(neighbours.size!==1)continue;
    const n=[...neighbours.values()][0];let closest:{p:Position;d:number}|undefined;
    for(const e of selection.edges){const p=project(centre,e.a,e.b),d=distance(p,centre);if(!closest||d<closest.d)closest={p,d};}
    if(closest&&closest.d<=Math.max(w,d)/2+freeformHalfWidth(type)+.18&&(closest.p.x-centre.x)*-n.x+(closest.p.z-centre.z)*-n.z>.2)add(closest.p);
  }
  const ss=[0];for(let i=1;i<path.length;i++)ss.push(ss.at(-1)!+distance(path[i-1],path[i]));
  const pins:Array<{s:number;dx:number;dz:number;p?:Position}>=[];
  for(const p of anchors.values()){
    let best:{s:number;q:Position;d:number}|undefined;
    for(let i=1;i<path.length;i++){const q=project(p,path[i-1],path[i]),d=distance(p,q);if(!best||d<best.d)best={s:ss[i-1]+q.t*(ss[i]-ss[i-1]),q,d};}
    if(!best||best.d>3)return {...empty,reason:'Keep the edited route near its existing connections'};
    pins.push({s:best.s,dx:p.x-best.q.x,dz:p.z-best.q.z,p});
  }
  pins.sort((a,b)=>a.s-b.s);
  for(let i=1;i<pins.length;i++)if(Math.abs(pins[i].s-pins[i-1].s)<EPS&&distance(pins[i].p!,pins[i-1].p!)>EPS)return {...empty,reason:'Connections are too close for this reshape'};
  if(!pins.length)return {path:[...path],removedIds,retained,anchors:[]};
  if(pins[0].s>EPS)pins.unshift({s:0,dx:0,dz:0});if(pins.at(-1)!.s<ss.at(-1)!-EPS)pins.push({s:ss.at(-1)!,dx:0,dz:0});
  const samples=[...new Set([...ss,...pins.map(p=>p.s)])].sort((a,b)=>a-b),out:Position[]=[];
  // Additional samples keep the constrained displacement smooth even for a two-point stroke.
  for(let i=1;i<samples.length;i++)for(let s=samples[i-1];s<samples[i]-EPS;s+=.16){let k=0;while(k+1<ss.length-1&&ss[k+1]<s)k++;const p=mix(path[k],path[k+1],(s-ss[k])/(ss[k+1]-ss[k]||1));let j=0;while(j+1<pins.length-1&&pins[j+1].s<s)j++;const t=Math.max(0,Math.min(1,(s-pins[j].s)/(pins[j+1].s-pins[j].s||1))),v=t*t*(3-2*t);out.push({x:p.x+pins[j].dx*(1-v)+pins[j+1].dx*v,z:p.z+pins[j].dz*(1-v)+pins[j+1].dz*v});}
  const last=pins.at(-1)!;out.push({x:path.at(-1)!.x+last.dx,z:path.at(-1)!.z+last.dz});
  return {path:out,removedIds,retained,anchors:[...anchors.values()]};
}
