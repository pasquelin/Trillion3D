/**
 * THE TRACE OF ONE LIGHT AT ONE RECEIVER, through its paged shadow maps: the rays across the
 * light's disk — a sun's angular disk, a local light's emitter as the receiver sees it, one cone —
 * each started on the receiver's plane within its dither square, marched over the light's map from
 * its far end to its start (`traceRayWgsl.ts`), their share of misses the shadow factor. One ray,
 * one march, one bias and one ray-count rule for every light: the light's map (`traceMapWgsl.ts`)
 * says where a ray reads, and how far it reaches — a sun's ray a share of the receiver's distance to
 * the eye, a local one most of the way to its light.
 *
 * Every lane traces exactly its ray count, none stopped early by a vote: a block vote biases sparse
 * occlusion into blocks, so the ray count is the light's alone. A ray is marched from its
 * far end to its start (`pagedShadowMarch`), over the pool's stored depths read directly. Reads the view
 * `pagedShadowView` the host declares, the pages of `pool` (`pagedShadowPoolLoad`) and the blue noise `noise` declares
 * (`blueNoiseVec2`).
 * World unit = metre; a literal in centimetres is converted with `PAGED_SHADOW_UNIT_PER_CM`.
 */
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../../../sdk-core/src/contracts/shadowMapOptions.ts'
import { wgslF32 } from '../../../../../../math/src/wgsl/number.ts'
import { PAGED_SHADOW_PROJECTION_LIGHT_STRUCT } from '../projection/projectionView.ts'
import type { PagedShadowInputType } from '../inputType.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_UNIT_PER_CM } from '../constants.ts'
import { PAGED_SHADOW_HANDLE_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../projection/projectionDataWgsl.ts'
import {
  PAGED_SHADOW_TRACE_COMMON_WGSL,
  PAGED_SHADOW_TRACE_RESULT_WGSL,
  pagedShadowRayNoiseWgsl,
} from './traceCommonWgsl.ts'
import { pagedShadowLocalMipAt, pagedShadowTraceMapWgsl } from './traceMapWgsl.ts'
import { pagedShadowTraceRayWgsl } from './traceRayWgsl.ts'
import { pagedShadowTraceFilteredWgsl } from './traceFilteredWgsl.ts'
import { pagedShadowTraceDiskWgsl } from './traceDiskWgsl.ts'
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { transformPoint } from '../../../../../../math/src/wgsl/projection.ts'
import { pagedShadowScreenSegmentWgsl } from './traceScreenWgsl.ts'
import { classicTraceWgsl } from '../../classic/classicTraceWgsl.ts'
import {
  Frame3,
  frameAround,
  intoFrame,
  outOfFrame,
} from '../../../../../../math/src/wgsl/basis.ts'

/** The values of `PAGED_SHADOW_TRACE_KINDS`: the suns alone, the local lights alone, both. */
export const PAGED_SHADOW_TRACE_KINDS_SUN = 1
export const PAGED_SHADOW_TRACE_KINDS_LOCAL = 2
export const PAGED_SHADOW_TRACE_KINDS_BOTH = 3

/** A light of the projection, as its view uniform holds it (`../projection/projectionView.ts`): the traces' and
 *  the region test's (`pagedShadowLightParticipates`). `radius` and `cosCone` are the lighting's range and
 *  cone (`localLightReaches`), `direction` points towards the light. */
export const pagedShadowTraceLightWgsl = (kinds = PAGED_SHADOW_TRACE_KINDS_BOTH) =>
  wgslBlock(
    `PAGED_SHADOW_TRACE_LIGHT_WGSL(${kinds})`,
    [PAGED_SHADOW_CONSTANTS_WGSL],
    `${PAGED_SHADOW_PROJECTION_LIGHT_STRUCT}
/** The kinds of light a pipeline traces (\`PAGED_SHADOW_TRACE_KINDS_*\`): the suns alone, the local lights
 *  alone, or both — a projection pipeline's specialisation, a lit program's default (its key's
 *  \`sunless\`, \`localless\`, \`pagedShadowTraceKindsOf\`). A pipeline of one kind folds the other kind's
 *  map, ray lines and reach away: its registers are that kind's alone. The same light either way. */
override PAGED_SHADOW_TRACE_KINDS:u32=${kinds}u;
fn pagedShadowLightIsDirectional(light:PagedShadowProjectionLight)->bool{
 return PAGED_SHADOW_TRACE_KINDS==${PAGED_SHADOW_TRACE_KINDS_SUN}u||(PAGED_SHADOW_TRACE_KINDS==${PAGED_SHADOW_TRACE_KINDS_BOTH}u&&light.kind==LIGHT_KIND_DIRECTIONAL);
}`,
  )

/** The kinds a lit program's key traces: what it leaves out (\`sunless\`, \`localless\`) is folded
 *  away. */
export const pagedShadowTraceKindsOf = ({
  sunless,
  localless,
}: {
  sunless?: boolean
  localless?: boolean
}) =>
  sunless
    ? PAGED_SHADOW_TRACE_KINDS_LOCAL
    : localless
      ? PAGED_SHADOW_TRACE_KINDS_SUN
      : PAGED_SHADOW_TRACE_KINDS_BOTH

/** What a host gives the trace (`pagedShadowReceiverTraceWgsl`). */
export interface PagedShadowTraceHost {
  /** The pool's `pagedShadowPoolLoad` the rays sample. */
  pool: WgslDecl
  /** The blue noise the rays' random pair is read from (`blueNoiseWgsl`). */
  noise: WgslDecl
  /** The depth pyramid's group and first binding (`hizDepthEntries`) the screen segment marches. */
  hiz: readonly [group: number, binding: number]
  /** A fragment's trace, which reads its ray count from the light's own kind, not the pass's. */
  lone: boolean
  /** The kinds of light it traces by default (`pagedShadowTraceLightWgsl`), both unless given. */
  kinds?: number
  /** The rays a LOCAL light's trace casts, in place of the view's (`PagedShadowProjectionView.traceRays`, which stays the suns' and every other trace's): a trace that
   *  wants one ray a receiver, the sampled lighting's. Left out, the view's count, in the very text it always had (a lone trace's with a floor of `PAGED_SHADOW_UNFILTERED_RAYS`). */
  rays?: number
  /** The pixels it traces from (`../inputType.ts`): a strand's (`strands`) casts no screen ray, as the
   *  opaque depth holds the surfaces the strands stand in front of; the deferred buffers' unless given. */
  input?: PagedShadowInputType
  /** The shadows are classic shadow maps: the trace is the classic filter's (`classicTraceWgsl.ts`). */
  classic?: boolean
  /** The trace keeps the page its last ray read last (`pagedShadowSeen`, `traceRayWgsl.ts`), for the views of the paged shadow maps; left out, the text is the one without. */
  visualize?: boolean
  /** The host binds the pool's edge bounds (`pagedShadowEdgeBoundsLoad`, `../edgeBoundsWgsl.ts`): a sun's filtered read answers from
   *  them a window they decide (`traceFilteredWgsl.ts`), a trace of no sun compiles no test; left out, it reads every tap. */
  edge?: boolean
  /** A sun of no ray is read over its disk (`traceDiskWgsl.ts`, `pagedShadowDisk`, which the host writes before each trace) in the place of the filtered read. */
  disk?: boolean
}

/** The screen segment of a receiver's rays, where it casts one: a thin-subsurface receiver does not. A light with no ray
 *  starts its samples at their middle, not at the pixel's noise: its read holds no grain, and none is filtered away. */
const SCREEN_RAY_TEXT = /* wgsl */ `
  if(!pixel.info.subsurface&&pixel.screenRayWorld>0.0){
   startOffset=pagedShadowScreenRayFrom(receiver.screen,P,axis,pixel.screenRayWorld,select(pixel.noise,0.5,rays==0u));
  }`

/** A pipeline of suns that trace no ray, by its constant: known of no ray as it compiles, it holds their filtered read alone
 *  and not the march, whose registers every lane would keep though none marches. */
const RAYLESS_WGSL = 'override PAGED_SHADOW_RAYLESS:bool=false;\n'

/** The rays of that pipeline's suns, 0 before the branch that reads them. */
const RAYLESS_RAYS_TEXT = '  let rays=select(rays,0u,PAGED_SHADOW_RAYLESS);\n'

const traceLightSetupText = (
  lone: boolean,
  rays?: number,
) => /* wgsl */ `fn pagedShadowTraceLight(light:PagedShadowProjectionLight,pixel:PagedShadowPixel,receiver:PagedShadowReceiver,participating:bool)->PagedShadowTraceResult{
 let P=receiver.P;
 let directional=pagedShadowLightIsDirectional(light);
 let toLight=light.shiftedPosition-P;
 let dist=length(toLight);
 let axis=select(toLight/dist,light.direction,directional);
 // A hair pixel's receiver plane faces the light.
 let n=select(pixel.info.worldNormal,axis,pixel.info.hair);
 var result=pagedShadowEmptyTrace();
 var traced=participating;
 var lightMap:PagedShadowLightMap;
 if(traced){lightMap=pagedShadowLightMapAt(light,P,pixel.sceneDepth);traced=lightMap.valid;}
 var basis:Frame3;
 var s=0.0;
 // The view's rays and steps for this kind of light (\`PagedShadowProjectionView.traceRays\`): a light with no
 // rays (0) takes the filtered read of its map (\`traceFilteredWgsl.ts\`), with no spread, no dither and no steps.
 // A projection group's pass traces one kind of light (\`PAGED_SHADOW_TRACE_KINDS\`), so its ray count is read from the
 // kind alone, where the lane's own light (\`light\`, the one of its list) is not known to be one.
${
  lone && rays === undefined
    ? ` let viewRays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,directional);
 // A translucent fragment's own trace is never denoised: it takes at least \`PAGED_SHADOW_UNFILTERED_RAYS\`, a light of no ray keeping its filtered read.
 let rays=select(viewRays,max(viewRays,${PAGED_SHADOW_UNFILTERED_RAYS}u),viewRays>0u);`
    : ` let rays=select(${rays === undefined ? 'pagedShadowView.traceRays.y' : `${rays}u`},pagedShadowView.traceRays.x,${lone ? 'directional' : `PAGED_SHADOW_TRACE_KINDS==${PAGED_SHADOW_TRACE_KINDS_SUN}u`});`
}
 var stepCount=i32(select(pagedShadowView.traceRays.w,pagedShadowView.traceRays.z,directional));
 var frameDepthSlope=vec2f(0.0);
 var ditherWorld=0.0;
 var ditherUv=0.0;
 var uvDepthSlope=vec2f(0.0);
 var biasCap=0.0;
 var lightReach=0.0;
 var startOffset=pixel.screenRayWorld;`

/** The rest of the light's setup for a receiver that is traced: the screen segment, the filtered read of a
 *  light with no ray, then the ray's reach, its disk, its slopes and its dither. */
const traceLightTracedText = (screenRay: boolean, rayless: boolean) => /* wgsl */ `
 if(traced){${screenRay ? SCREEN_RAY_TEXT : ''}
${rayless ? RAYLESS_RAYS_TEXT : ''}  // A light with no ray takes the filtered read of its map from the ray start (\`traceFilteredWgsl.ts\`), its share alone read but by a subsurface receiver (\`pagedShadowSubsurfaceShadow\`). A
  // lane that read holds its result and does not march.
  if(rays==0u){
   if(directional){result=pagedShadowSunFiltered(lightMap,lightMap.pInMap+axis*startOffset,n,pixel.info.opacity<0.0);}
   else{result=pagedShadowLocalFiltered(lightMap,startOffset,n,pixel.sceneDepth,pixel.info.opacity<0.0);}
   traced=false;
  }else{
   let pd=pagedShadowProjectionOf(lightMap.handle);
   let pInMap=lightMap.pInMap;
   // A local map with a receiver cover (\`useCover\`) marked this receiver at its footprint's mip: its
   // rays start there, not at the finest.
   if(!directional&&pd.useCover){
    lightMap.mip=pagedShadowLocalMipAt(pd,pInMap,pixel.sceneDepth,pagedShadowView.viewToClip,pagedShadowView.viewPixels.xy,0.0);
   }
   let viewPosition=transformPoint(pagedShadowView.shiftedToView,P);
   // A sun's ray reaches a share of the receiver's distance to the eye, a local one its light.
   lightReach=select(dist,pagedShadow.traceReachSun*length(viewPosition),directional);
   // The light's disk as the receiver sees it: a sun's sine of its angular radius, a local light's
   // emitter over its distance. A local point source's rays all meet the map in one texel:
   // no steps; a sun's rays march their steps, its disk of no width or not.
   let sourceRadius=bitcast<f32>(light.sourceWord);
   s=select(min(sourceRadius/dist,1.0),sourceRadius,directional);
   // A sun's disk grows as its subsurface receiver's opacity falls, to emulate the light's diffusion
   // in the material (\`pagedShadow.subsurfaceMinSourceRadius\`, a sun alone).
   if(directional&&pixel.info.opacity>=0.0){s=max(s,(1.0-pixel.info.opacity)*pagedShadow.subsurfaceMinSourceRadius);}
   if(s==0.0&&!directional){stepCount=0;}
   basis=frameAround(axis);
   let normalInFrame=intoFrame(basis,n);
   frameDepthSlope=-normalInFrame.xy/normalInFrame.z;
   uvDepthSlope=pagedShadowDepthGradientUv(pd,pInMap,n);
   if(directional){
    ditherUv=pagedShadowSunDitherUv(pd,length(viewPosition));
   }else{
    let texel=pagedShadowReceiverPixelSize(pd,pixel.sceneDepth);
    ditherWorld=pagedShadow.traceDitherLocal*pd.ditherTexels*texel;
    biasCap=pagedShadowLocalBiasCap(lightMap,texel,dist*dist);
   }
  }
 }`

/** The rest of a trace over the sun's disk: the suns' of no ray alone, so no march is compiled, whose registers every lane would hold. */
const traceDiskText = (screenRay: boolean) => /* wgsl */ `
 if(traced){${screenRay ? SCREEN_RAY_TEXT : ''}
  result=pagedShadowSunDisk(lightMap,lightMap.pInMap+axis*startOffset,n,pagedShadowDisk);
 }
 return result;
}`

/** The classic shadows' trace of the light, after the setup that found its receiver (`classicTraceWgsl.ts`): one filtered read, no ray, so the share is that of one. */
const CLASSIC_TRACE_TEXT = /* wgsl */ `
 if(!traced){return result;}
 result.shadowFactor=pagedShadowClassicShadow(light,P,n,axis,dist,directional);
 result.rayCount=1u;
 return result;
}`

const traceLightRaysText = /* wgsl */ `
 var missed=0u;
 var occluderSum=0.0;
 // The march's step offset: the pixel's noise for every ray of a sun; a local light's rays each take
 // the next of a Sobol seed's congruential steps from it, the top 24 bits of the word.
 var stepOffset=pixel.noise;
 for(var i=0u;i<rays;i++){
  if(traced){
   let noise4=pagedShadowRayNoise4(pixel.pos,pagedShadowView.frameIndex,i,rays);
   let disk=pagedShadowLightDisk(directional,noise4.xy);
   let cone=pagedShadowConeDirection(basis,s,disk);
   let dir=select(cone.dir,pagedShadowSunDirection(basis,s,disk),directional);
   // The start, within the dither square across the light. A local ray's is moved along the light
   // onto the receiver's plane (its slope in the light's frame), never more than the cap, in the
   // world; a sun ray's is moved in the map's UV once projected, and biased (\`pagedShadowSunDitherBias\`).
   var start=lightMap.pInMap;
   var uvOffset=vec2f(0.0);
   if(directional){
    uvOffset=(noise4.zw-0.5)*ditherUv;
   }else if(ditherWorld>0.0){
    let square=(noise4.zw-0.5)*ditherWorld;
    let lift=min(pagedShadow.tracePlaneBiasCap*ditherWorld,pagedShadowPlaneLift(frameDepthSlope,square));
    start+=outOfFrame(vec3f(square,lift),basis);
   }
   let reach=select(lightReach*pagedShadowLocalRayReach(cone.cosTheta),lightReach,directional);
   // A sun's ray runs its whole reach from where its screen segment stopped; a local ray's ends at
   // its light's share (its start held under the reach, the 1e-6 in centimetres).
   let t0=select(min(startOffset,reach-1e-6*${PAGED_SHADOW_UNIT_PER_CM}),startOffset,directional);
   let rayStart=start+dir*t0;
   let rayEnd=select(start+dir*reach,rayStart+dir*reach,directional);
   var bias=0.0;
   if(!directional){bias=pagedShadowLocalPlaneBias(lightMap,rayStart,uvDepthSlope,biasCap);}
   else{bias=pagedShadowSunDitherBias(lightMap,uvOffset,t0,uvDepthSlope);}
   var ray=pagedShadowRayBegin(light,lightMap,rayStart,rayEnd,bias,uvOffset);
   var hitDepth=0.0;
   let hit=pagedShadowMarch(&ray,stepCount,stepOffset,&hitDepth);
   if(hit){occluderSum+=pagedShadowRayOccluderDistance(&ray,hitDepth,length(rayStart));}
   else{missed|=1u<<i;}
   if(!directional){stepOffset=f32((bitcast<u32>(stepOffset)*0x915f77f5u+0x93d765ddu)>>8u)*${wgslF32(2 ** -24)};}
  }
 }
 if(traced){
  let missCount=countOneBits(missed);
  result.shadowFactor=f32(missCount)/f32(rays);
  result.rayCount=rays;
  result.occluderDistance=occluderSum/f32(max(1u,rays-missCount));
 }
 return result;
}`

/** `pagedShadowTraceLight`: light `light`'s share at receiver `pixel`, from the point `P` its normal bias
 *  moved it to. A ray's first segment is the screen's (`pagedShadowScreenRayFrom`): its map segment starts
 *  where the image's depth says it stays unoccluded; it darkens nothing itself. A thin-subsurface
 *  receiver has no screen segment, nor a strand (`input` `strands`): their rays start the segment's
 *  length along. */
export const pagedShadowTraceWgsl = (host: PagedShadowTraceHost) => {
  const {
    pool,
    noise,
    hiz,
    lone,
    kinds = PAGED_SHADOW_TRACE_KINDS_BOTH,
    input = 'gbuffer',
    rays,
    classic = false,
    visualize = false,
    disk = false,
  } = host
  // The suns' projection over the surfaces alone has a pipeline without the march (`PAGED_SHADOW_RAYLESS`).
  const rayless =
    !lone &&
    !visualize &&
    !classic &&
    !disk &&
    input === 'gbuffer' &&
    kinds === PAGED_SHADOW_TRACE_KINDS_SUN
  // The edge test answers a sun's window alone (`pagedShadowPcfEdge`): a trace of no sun compiles none.
  const edge = !!host.edge && (kinds & PAGED_SHADOW_TRACE_KINDS_SUN) !== 0
  return wgslBlock(
    `pagedShadowTraceWgsl(${hiz.join(', ')}, ${lone}, ${kinds}${input === 'strands' ? ', strands' : ''}${rays === undefined ? '' : `, ${rays} rays`}${classic ? ', classic' : ''}${visualize ? ', visualize' : ''}${edge ? ', edge' : ''}${disk ? ', disk' : ''})`,
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      Frame3,
      frameAround,
      intoFrame,
      outOfFrame,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      pagedShadowTraceLightWgsl(kinds),
      PAGED_SHADOW_TRACE_COMMON_WGSL,
      PAGED_SHADOW_TRACE_RESULT_WGSL,
      transformPoint,
      pagedShadowScreenSegmentWgsl(hiz),
      pagedShadowLocalMipAt,
      pagedShadowTraceMapWgsl(pool),
      pagedShadowTraceRayWgsl(pool, visualize),
      pagedShadowRayNoiseWgsl(noise),
      ...(classic
        ? [classicTraceWgsl(pool)]
        : [
            pagedShadowTraceFilteredWgsl(pool, visualize, edge),
            ...(disk ? [pagedShadowTraceDiskWgsl(pool, visualize, edge)] : []),
          ]),
    ],
    `/** 'participating' = the lane takes part in the trace. */
${rayless ? RAYLESS_WGSL : ''}${traceLightSetupText(lone, rays)}${classic ? CLASSIC_TRACE_TEXT : disk ? traceDiskText(input !== 'strands') : `${traceLightTracedText(input !== 'strands', rayless)}${traceLightRaysText}`}
`,
  )
}
