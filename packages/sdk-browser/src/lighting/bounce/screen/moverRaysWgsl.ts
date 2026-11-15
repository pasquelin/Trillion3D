import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { spCommon, spParams } from './commonWgsl.ts'
import { spMoverBoxes } from './moverBoxWgsl.ts'
import { SP_LEVEL_WORDS } from './moverLevelWgsl.ts'
import { MOVER_FACES } from './moversWgsl.ts'
import { spProbes } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from './screenProbeLayout.ts'

/** The bindings of the movers' rays: the probes' records and pixels, the ray words, the trace's radiance and ends, the blue noise the rays'
 *  directions were drawn with, the movers' clusters, their light written and this turn's records of the mover's level. */
export const MOVER_RAYS_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  ray: [5, 'uint'],
  radiance: [6, 'uint'],
  hit: [7, { store: F.hit, access: 'read-write' }],
  blue: [8, 'float'],
  movers: [9, 'uniform'],
  light: [10, 'buffer'],
  levels: [11, 'buffer'],
})

const M = MOVER_RAYS_BINDINGS.at

/** The program's other entry: the faces' sums of the last image cleared, a thread a word, sixty-four a workgroup, before `moverRays`. */
export const CLEAR_MOVER_LIGHT = 'clearMoverLight'

/** The words of a probe's sums of the face its rays met: three channels and the weight, a face after the other. */
const FACE_SUMS = MOVER_FACES * 4

/** A ray's own: its direction as it was traced, its weight, its light held to the brightest a ray gives (in `SP_MOVER_ONE`-ths of it, times
 *  the weight), and which cluster and face it met (`spMoverMet`: the nearest box the probe does not stand in whose span along the ray holds
 *  its hit; else, for a ray of a still probe whose hit moves, the nearest box it crosses before its end — the march through the global
 *  distance field keeps as a hit's end the reach it was marched to, not where it hit, and tells its hit moving where the placement whose cards
 *  lit it moved at all, `spMarchMoving` —; `SP_MOVER_NONE` where none). */
const SP_MOVER_RAY_OF = wgslBlock(
  'SP_MOVER_RAY_OF',
  [unpackLight, spMoverBoxes(M.movers)],
  `@group(0) @binding(${M.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${M.ray}) var rayWords:texture_2d<u32>;
@group(0) @binding(${M.radiance}) var radianceIn:texture_2d<u32>;
@group(0) @binding(${M.hit}) var hitIo:texture_storage_2d<${F.hit},read_write>;
const SP_MOVER_ONE:f32=1048576.0;
const SP_MOVER_NONE:u32=0xffffffffu;
fn spMoverMet(P:vec3f,d:vec3f,hitWord:u32,still:bool)->vec2u{
 let shift=spMoverShift();
 let distance=spHitDistance(hitWord);
 let crossing=still&&spHitMoves(hitWord);
 var met=vec2u(SP_MOVER_NONE,0u);
 var crossed=vec2u(SP_MOVER_NONE,0u);
 var nearest=3.4e38;
 var first=3.4e38;
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let box=spMoverBox(c,shift);
  if(spMoverInside(box,P)){continue;}
  let span=spBoxEntry(box,P,d);
  if(span.x<nearest&&spMoverHolds(span,distance)){
   nearest=span.x;
   met=vec2u(c,u32(span.z));
  }
  if(crossing&&span.y-span.x>SP_MOVER_INSET_LEAST&&span.x<distance&&span.x<first){
   first=span.x;
   crossed=vec2u(c,u32(span.z));
  }
 }
 return select(crossed,met,met.x!=SP_MOVER_NONE);
}
fn spMoverDirection(atlas:vec2u,index:u32,t:vec2u)->vec4f{
 var coord=t;
 var mip=f32(SP_TRACE);
 if(spFlag(SP_FLAG_IMPORTANCE)){
  let word=textureLoad(rayWords,vec2i(atlas*SP_TRACE+t),0).r;
  coord=spRayCoord(word);
  mip=f32(spRayMip(spRayLevel(word),SP_TRACE));
 }
 let d=equalAreaDecode((vec2f(coord)+blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w))/mip);
 return vec4f(d,(f32(SP_TRACE)/mip)*(f32(SP_TRACE)/mip));
}
fn spMoverFixed(at:vec2i,weight:f32)->vec4u{
 var radiance=unpackLight(textureLoad(radianceIn,at,0).r);
 let strongest=max(radiance.x,max(radiance.y,radiance.z));
 if(strongest>spMaxRay()){radiance*=spMaxRay()/strongest;}
 return vec4u(round(vec4f(radiance/spMaxRay(),1.0)*(weight*SP_MOVER_ONE)));
}`,
)

/**
 * THE MOVERS' RAYS (#1598, `moverRays`), at an image the mover's level is measured (`SP_FLAG_MOVER_LEVEL`), before the composite: a group a
 * probe, a thread a ray, past the clearing of the faces' sums (`clearMoverLight`). Each ray of a probe on a lit surface is taken as it was
 * traced (`spMoverDirection`: its point of the octahedron and the tile's blue noise, the composite's) and its hit is tested against the movers'
 * boxes (`spMoverMet`): a ray whose hit lies within a box's span along it met that mover, whatever the speed either moves at — the box's
 * closed form, not the hit's speed, tells it; a ray the march through the global distance field answered keeps its reach as its end, so a
 * still probe's ray whose hit moves at all met the box it crosses before that end. The rays cast through the triangles, the screen's and the
 * marched ones are read alike: the level is measured on every path that casts probes.
 *
 * - THE MOVERS' LIGHT: a ray that met cluster `c` by face `f` adds its light and its weight (`spMoverFixed`) to that face's sums
 *   (`moverLight`, `MOVER_FACE_WORDS` a face, each sum of 64 bits: the low word, and the high one where the low wrapped). A probe's rays
 *   first sum in the group the faces of the first cluster they meet (`moverClaim`), its first threads adding them to the device's once —
 *   one atomic a word a face a probe, not a ray —; a ray of another cluster adds its own. What a face's sums hold over its weight is the
 *   light that face shows the probes this image, the mean over every probe that met it: a wall a few metres off meets a car with a few
 *   rays, the cluster with thousands.
 * - THE PROBE'S RECORD, a uniform probe that measures (`spLevelMeasures`): this image's stamp, its point, how far the nearest box it does
 *   not stand in lies (`spMoverNearestWord`: exact, no ray drawn), the mean light of its rays that met no mover (`moverStill`: the background
 *   of a direction no history knows), none gained nor lost yet.
 *
 * - THE SHARE OF MOVING RAYS of a probe of a still surface (`spLevelHeld`: lit, its speed none): a ray of it that met a mover is no moving
 *   hit (its hit word's bit cleared, which the composite counts the probe's share of moving rays by), the mover's light on that surface
 *   being the level's, carried into the pixels' history (`moverLevelCarryWgsl.ts`): no fast update, no strong spatial filter, no moving
 *   probes' history, no pre-blur near a mover — the rest's way, whose history the carry keeps right. Told by the box, not by the hit's speed
 *   against a share of the probe's depth: at a turn of the mover the share no longer falls to none for an image and comes back the next,
 *   the wall darkening at once. A ray that met what moves outside every box (a surface moving by its vectors alone) keeps its bit; so do
 *   the rays of a probe on a mover, whose own light moves against the room.
 *
 * Cost, a probe: a word cleared a lane, a ray a texel of the ray words, of the hit and of the radiance, and a slab test a cluster held; the
 * faces' adds; a record of 14 words; a word written a ray of a still probe that met a mover moving.
 */
const SP_MOVER_RAYS = wgslBlock(
  'SP_MOVER_RAYS',
  [SP_MOVER_RAY_OF, SP_LEVEL_WORDS],
  `@group(0) @binding(${M.light}) var<storage,read_write> moverLight:array<atomic<u32>>;
@group(0) @binding(${M.levels}) var<storage,read_write> probeLevels:array<u32>;
var<workgroup> moverClaim:atomic<u32>;
var<workgroup> moverFaces:array<atomic<u32>,${FACE_SUMS}>;
var<workgroup> moverStill:array<atomic<u32>,4>;
fn spMoverStore(c:u32,face:u32,fixed:vec4u){
 let at=(c*MOVER_FACES+face)*MOVER_FACE_WORDS;
 for(var k=0u;k<4u;k++){
  let low=atomicAdd(&moverLight[at+2u*k],fixed[k]);
  if(low>0xffffffffu-fixed[k]){atomicAdd(&moverLight[at+2u*k+1u],1u);}
 }
}
fn spMoverSum(met:vec2u,fixed:vec4u){
 let claim=atomicCompareExchangeWeak(&moverClaim,0u,met.x+1u);
 if(claim.exchanged||claim.old_value==met.x+1u){
  for(var k=0u;k<4u;k++){atomicAdd(&moverFaces[met.y*4u+k],fixed[k]);}
  return;
 }
 spMoverStore(met.x,met.y,fixed);
}
fn spMoverRay(atlas:vec2u,index:u32,t:vec2u,probe:SpProbe){
 let at=vec2i(atlas*SP_TRACE+t);
 let ray=spMoverDirection(atlas,index,t);
 let hitWord=textureLoad(hitIo,at).r;
 let fixed=spMoverFixed(at,ray.w);
 let met=spMoverMet(probe.P,ray.xyz,hitWord,spLevelHeld(probe));
 if(met.x==SP_MOVER_NONE){
  for(var k=0u;k<4u;k++){atomicAdd(&moverStill[k],fixed[k]);}
  return;
 }
 spMoverSum(met,fixed);
 // A still surface's ray that met a mover is the level's to carry: its hit no longer moves for the probe's share of moving rays.
 if(spLevelHeld(probe)&&spHitMoves(hitWord)){textureStore(hitIo,at,vec4u(hitWord&0xfffffffeu,0u,0u,0u));}
}
fn spMoverNearestWord(P:vec3f)->u32{
 let shift=spMoverShift();
 var nearest=SP_LEVEL_FAR;
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let box=spMoverBox(c,shift);
  if(spMoverInside(box,P)){continue;}
  nearest=min(nearest,bitcast<u32>(spMoverDistance(box,P)));
 }
 return nearest;
}
fn spLevelWrite(index:u32,probe:SpProbe){
 let at=index*SP_LEVEL_WORDS;
 let weight=f32(atomicLoad(&moverStill[3]));
 let still=vec3f(f32(atomicLoad(&moverStill[0])),f32(atomicLoad(&moverStill[1])),f32(atomicLoad(&moverStill[2])))*(spMaxRay()/max(weight,1.0));
 probeLevels[at]=spLevelStampOf(sp.size.w);
 probeLevels[at+SP_LEVEL_AT_NEAREST]=spMoverNearestWord(probe.P);
 for(var k=0u;k<3u;k++){
  probeLevels[at+SP_LEVEL_AT_POINT+k]=bitcast<u32>(probe.P[k]);
  probeLevels[at+SP_LEVEL_AT_STILL+k]=bitcast<u32>(still[k]);
  probeLevels[at+SP_LEVEL_AT_GAINED+k]=0u;
  probeLevels[at+SP_LEVEL_AT_LOST+k]=0u;
 }
}
fn spMoverRaysEnd(lane:u32,index:u32,probe:SpProbe){
 let claim=atomicLoad(&moverClaim);
 for(var face=lane;face<MOVER_FACES&&claim!=0u;face+=SP_RAYS){
  let fixed=vec4u(atomicLoad(&moverFaces[face*4u]),atomicLoad(&moverFaces[face*4u+1u]),atomicLoad(&moverFaces[face*4u+2u]),atomicLoad(&moverFaces[face*4u+3u]));
  if(fixed.w>0u){spMoverStore(claim-1u,face,fixed);}
 }
 if(lane==0u&&spLevelMeasures(probe,index)){spLevelWrite(index,probe);}
}
@compute @workgroup_size(64)
fn ${CLEAR_MOVER_LIGHT}(@builtin(global_invocation_id) id:vec3u){
 if(id.x<arrayLength(&moverLight)){atomicStore(&moverLight[id.x],0u);}
}
@compute @workgroup_size(SP_TRACE,SP_TRACE)
fn moverRays(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let atlas=group.xy;
 let index=spIndexOf(atlas);
 let t=vec2u(lane%SP_TRACE,lane/SP_TRACE);
 if(lane==0u){atomicStore(&moverClaim,0u);}
 for(var k=lane;k<${FACE_SUMS}u;k+=SP_RAYS){atomicStore(&moverFaces[k],0u);}
 for(var k=lane;k<4u;k+=SP_RAYS){atomicStore(&moverStill[k],0u);}
 workgroupBarrier();
 let probe=spProbeOrDead(atlas);
 if(probe.depth>0.0){spMoverRay(atlas,index,t,probe);}
 workgroupBarrier();
 spMoverRaysEnd(lane,index,probe);
}`,
)

/** The movers' rays' program over `side × side` rays a probe and `samples` of a tile. */
export const moverRaysShader = (side: number, samples: readonly [number, number]) =>
  wgslProgram(
    `${spParams(M.params)}
${wgslConsts({ SP_TRACE: side, SP_RAYS: side * side })}`,
    [
      spCommon(samples),
      spProbes(M.info, M.normal, M.counts),
      blueNoiseWgsl(0, M.blue),
      SP_MOVER_RAYS,
    ],
  )
