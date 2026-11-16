import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import {
  rayBoxSpan,
  rayInverseDirection,
  segmentBoxSpan,
} from '../../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { MARGIN } from '../../../geometry/dag/placement/placementTree.ts'
import { eyeAsSingle } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../direct/lightWgsl.ts'
import { lightTraits, lightUndrawn, localLightReaches } from '../../direct/lightReachWgsl.ts'
import { moverListRead } from '../../movers/moverListWgsl.ts'
import { CHANGED_REGIONS, LEFT_BOXES, LIGHT_CHANGES } from './lightChanges.ts'
import { SP_HITS, spCommon, spParams } from './commonWgsl.ts'
import { bindingTable } from './screenProbeLayout.ts'

/** The build's bindings: the parameters, the movers' list, the lights, the lights the host found changed, the list written. */
export const LIGHT_CHANGES_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  movers: [1, 'uniform'],
  lights: [2, 'buffer-read'],
  changed: [3, 'uniform'],
  changes: [4, 'buffer'],
})

const B = LIGHT_CHANGES_BINDINGS.at

/** The list's struct of the name `name`: its head (the entries held, whether every point is marked, the clusters whose box left is kept, a bit
 *  each), then `LIGHT_CHANGES` entries of three `vec4f`, then the boxes the movers left, low and high, at their cluster's rank. */
const changesStruct = (name: string) =>
  `struct ${name}{head:vec4u,entries:array<vec4f,${3 * LIGHT_CHANGES}>,left:array<vec4f,${2 * LEFT_BOXES}>,}`

/**
 * THE LIGHT'S CHANGES OF AN IMAGE AS A STAGE READS THEM (`spLightChanged`, the uniform at `binding` of group 0): whether the direct light of the
 * surface at `p` (the lighting's frame, metres) may have changed since the last image — a ray of a probe meeting it is then a mover's, kept over
 * no image (`spEndMark`: the memory by direction keeps none of its light, `probeFilterWgsl.ts`). Every point where the list overflowed
 * (`head.y`, a sun that changed); else any of its `head.x` entries, three `vec4f` each, the first's `w` telling its kind:
 * - above zero, the shadow of a mover's box (the second and third, low and high) from the lamp at the first's point, its range `w`: the segment
 *   from `p` to the lamp, `p` within its range, crosses the box;
 * - zero, the same from a sun, toward the first's direction: the ray from `p` toward it crosses the box;
 * - below zero, the reach of a light that changed, now or before: `p` within the range `-w` of its point and, for a spot, within its cone (the
 *   second: its direction and the cosine of its edge, under -1 for none; `localLightReaches`, the lighting's own test).
 * Cost a hit: a uniform word and its compare where nothing changed (a still world: every hit as before, bit for bit); a slab test an entry.
 *
 * `spCrossesLeft(a, b)`: whether the segment from `a` to `b` — a ray from its probe to where its light came from — crosses a box a mover left
 * this image (its box at the last drawn image, `head.z` the clusters held): what stood there hid or lit what the ray now reaches, so its
 * light changed though nothing it met moves — the floor's rays toward the place a box left kept its glow and its shadow ten images. Cost a
 * ray: the head's word and its compare where no pose moved; a slab test a cluster held.
 *
 * ON A MOVER (`onMover`: the hit met what moves against its probe) neither the shadow of a mover's box nor a box left counts where the box
 * holds the hit: that is its own box's, whose light and place move with it — the memory keeps a mover's light over the images it slides by
 * half a texel at most (`spEndMark`), every hit on it marked changed dropped it at every image. `spRayMark` is a ray's mark, from `start`
 * to `end`, its light found on a surface at `point` where `surface`.
 */
export const spLightChangesRead = (binding: number) =>
  wgslBlock(
    `spLightChangesRead(${binding})`,
    [SP_HITS, localLightReaches, rayBoxSpan, rayInverseDirection, segmentBoxSpan],
    `${changesStruct('SpLightChanges')}
@group(0) @binding(${binding}) var<uniform> spChanges:SpLightChanges;
fn spBoxHolds(low:vec3f,high:vec3f,p:vec3f)->bool{return all(p>=low)&&all(p<=high);}
fn spLightChanged(p:vec3f,onMover:bool)->bool{
 if(spChanges.head.y!=0u){return true;}
 for(var k=0u;k<spChanges.head.x;k++){
  let a=spChanges.entries[3u*k];
  let b=spChanges.entries[3u*k+1u];
  if(a.w<0.0){
   if(localLightReaches(a.xyz-p,-a.w,b.w,b.xyz,false)){return true;}
   continue;
  }
  let c=spChanges.entries[3u*k+2u].xyz;
  if(onMover&&spBoxHolds(b.xyz,c,p)){continue;}
  if(a.w==0.0){
   let span=rayBoxSpan(b.xyz,c,p,rayInverseDirection(a.xyz));
   if(span.x<span.y){return true;}
  }else if(distance(a.xyz,p)<a.w){
   let span=segmentBoxSpan(p,a.xyz,b.xyz,c);
   if(span.x<span.y){return true;}
  }
 }
 return false;
}
fn spCrossesLeft(a:vec3f,b:vec3f,onMover:bool)->bool{
 var held=spChanges.head.z;
 for(var k=0u;k<${LEFT_BOXES}u&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let low=spChanges.left[2u*c].xyz;
  let high=spChanges.left[2u*c+1u].xyz;
  if(onMover&&spBoxHolds(low,high,b)){continue;}
  let span=segmentBoxSpan(a,b,low,high);
  if(span.x<span.y){return true;}
 }
 return false;
}
fn spRayMark(start:vec3f,end:vec3f,point:vec3f,surface:bool,motion:SpHitMotion,distance:f32)->u32{
 let changed=(surface&&spLightChanged(point,motion.moving))||spCrossesLeft(start,end,motion.moving);
 return spEndMark(changed,motion,distance);
}`,
  )

/**
 * THE BUILD OF THE LIST (`listLightChanges`, one workgroup an image, before the trace): the reaches of the lights the host found changed
 * since the last image (`spChanged`: a region each for its reach now and before, `lightChanges.ts`), then, where the movers were listed
 * this image (`SP_FLAG_MOVERS`: a pose moved), the shadow of each mover's cluster from each light that casts shadows and is drawn, a thread a
 * light: the cluster's box now and before as one (`moverList`), taken from the movers' frame (single precision from the eye) to the
 * lighting's (`view.display.yzw` the eye there) and grown past that rounding as the list grows its boxes (`MARGIN`) and by the light's
 * source (a lamp's radius, tube and soft radius; a rectangle's half axes: what its penumbra reaches past the hard shadow of its centre); a
 * sun's always, a lamp's where its range meets the box. Past `LIGHT_CHANGES` entries, or a sun changed, every point is marked (`head.y`).
 * With them, a thread a cluster, the box each held cluster left (its box before, taken and grown alike) at its rank, the clusters held in
 * `head.z`; none where no pose moved.
 */
const SP_LIST_LIGHT_CHANGES = wgslBlock(
  'SP_LIST_LIGHT_CHANGES',
  [DIRECT_LIGHT_WGSL, lightTraits, lightUndrawn, moverListRead(B.movers), doubleAsSingle],
  `${wgslConsts({ SP_LIGHT_CHANGES: LIGHT_CHANGES, SP_CHANGED_REGIONS: CHANGED_REGIONS })}
struct SpChangedLights{head:vec4u,regions:array<vec4f,${2 * CHANGED_REGIONS}>,}
${changesStruct('SpChangesOut')}
@group(0) @binding(${B.lights}) var<storage,read> directLights:DirectLights;
@group(0) @binding(${B.changed}) var<uniform> spChanged:SpChangedLights;
@group(0) @binding(${B.changes}) var<storage,read_write> spChangesOut:SpChangesOut;
var<workgroup> spChangeSlots:atomic<u32>;
fn spAppendChange(a:vec4f,b:vec4f,c:vec4f){
 let slot=atomicAdd(&spChangeSlots,1u);
 if(slot>=SP_LIGHT_CHANGES){return;}
 spChangesOut.entries[3u*slot]=a;
 spChangesOut.entries[3u*slot+1u]=b;
 spChangesOut.entries[3u*slot+2u]=c;
}
/** How far past the hard shadow of its centre a light's penumbra reaches: a rectangle's half axes, a lamp's radius, tube and soft radius. */
fn spSourceReach(light:DirectLight)->f32{
 if(isRect(light)){return length(light.shape.xyz)+light.shape.w;}
 return max(light.shape.x,0.0)+tubeHalfLengthOf(light)+max(light.capsule.w,0.0);
}
/** The shadow of each mover's cluster from \`light\` appended, where it casts shadows and the view draws it: a sun's always, a lamp's where its
 *  range meets the cluster's box, now and before as one, taken to the lighting's frame by \`offset\` and grown by \`grow\` and its source. */
fn spListMoverShadows(light:DirectLight,offset:vec3f,grow:f32){
 if(!castsShadow(light)||lightUndrawn(light)){return;}
 let sun=isSun(light);
 let pad=vec3f(grow+select(spSourceReach(light),0.0,sun));
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let low=min(moverLow(c),moverLowBefore(c))+offset-pad;
  let high=max(moverHigh(c),moverHighBefore(c))+offset+pad;
  if(sun){
   spAppendChange(vec4f(-light.directionCone.xyz,0.0),vec4f(low,0.0),vec4f(high,0.0));
   continue;
  }
  let gap=max(low-light.positionRange.xyz,max(light.positionRange.xyz-high,vec3f(0.0)));
  if(dot(gap,gap)<light.positionRange.w*light.positionRange.w){
   spAppendChange(light.positionRange,vec4f(low,0.0),vec4f(high,0.0));
  }
 }
}
/** The box the mover's cluster \`c\` left, where the list holds it: its box before, taken to the lighting's frame by \`offset\` and grown by \`grow\`. */
fn spListLeft(c:u32,offset:vec3f,grow:f32){
 if(c>=${LEFT_BOXES}u||((moverList.held.x>>c)&1u)==0u){return;}
 spChangesOut.left[2u*c]=vec4f(moverLowBefore(c)+offset-vec3f(grow),0.0);
 spChangesOut.left[2u*c+1u]=vec4f(moverHighBefore(c)+offset+vec3f(grow),0.0);
}
/** The clusters whose box left the list holds: those the movers' list holds where it was listed this image, none else. */
fn spLeftHeld()->u32{return select(0u,moverList.held.x,spFlag(SP_FLAG_MOVERS));}
@compute @workgroup_size(64)
fn listLightChanges(@builtin(local_invocation_index) lane:u32){
 if(lane==0u){atomicStore(&spChangeSlots,0u);}
 workgroupBarrier();
 for(var i=lane;i<min(spChanged.head.x,SP_CHANGED_REGIONS);i+=64u){
  spAppendChange(spChanged.regions[2u*i],spChanged.regions[2u*i+1u],vec4f(0.0));
 }
 if(spFlag(SP_FLAG_MOVERS)){
  let eye=${eyeAsSingle('sp.eyeXY', 'sp.eyeZ.xy')};
  let far=max(abs(eye),abs(view.display.yzw));
  let grow=max(max(far.x,far.y),far.z)*${wgslF32(MARGIN)};
  for(var i=lane;i<directLights.count;i+=64u){spListMoverShadows(directLights.items[i],view.display.yzw-eye,grow);}
  spListLeft(lane,view.display.yzw-eye,grow);
 }
 workgroupBarrier();
 if(lane==0u){
  let total=atomicLoad(&spChangeSlots);
  spChangesOut.head=vec4u(min(total,SP_LIGHT_CHANGES),select(0u,1u,total>SP_LIGHT_CHANGES||spChanged.head.y!=0u),spLeftHeld(),0u);
 }
}`,
)

/** The build's program for `samples` of a tile (the parameters' struct and the reflection group every kernel of the probes declares). */
export const lightChangesShader = (samples: readonly [number, number]) =>
  wgslProgram(spParams(B.params), [spCommon(samples), SP_LIST_LIGHT_CHANGES])
