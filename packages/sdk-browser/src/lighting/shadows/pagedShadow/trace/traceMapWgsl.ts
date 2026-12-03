/**
 * THE MAP OF A LIGHT, as a ray reads it (`traceWgsl.ts`): which map a receiver's rays march — a
 * sun's clipmap level, a spot's map, a point light's cube face —, the texel a sample reads in it
 * (a clipmap level falling back to a coarser level, a local map to a coarser mip of the same
 * projection), and what the receiver's own texel sets: its size, the depth slope of its plane,
 * the bias that keeps a ray off it and the depth a unit of distance takes. One reading for every
 * light: the maps differ in their addressing alone.
 */
import { pagedShadowProjectionSampleWgsl } from '../projection/projectionSampleWgsl.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from '../constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_STRUCTS_WGSL,
} from '../pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../projection/projectionDataWgsl.ts'
import { type WgslDecl, wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { sinFromCosUnclamped } from '../../../../../../math/src/wgsl/geometry.ts'

const CM = `${PAGED_SHADOW_UNIT_PER_CM}`

/**
 * The mip level of a local light's map that a pixel at `sceneDepth` is read at, the one rule of the
 * marking (which pages it asks) and of the trace of a map that keeps a receiver cover (which mip its
 * rays start from, never coarser than what was marked): the pixel's footprint at the point
 * `pointInMap` (the map's shifted frame) in a view of `viewToClip` drawn at `viewSize` pixels, the
 * map's resolution bias, the pool's pressure bias and `extraBias`, held to the mips the mode asks
 * (all, the even ones, the odd ones) and to the map's finest. Reads the `pagedShadow` uniforms.
 */
export const pagedShadowLocalMipAt = wgslFn(
  'pagedShadowLocalMipAt',
  [PAGED_SHADOW_PROJECTION_DATA_WGSL, PAGED_SHADOW_STRUCTS_WGSL],
  /* wgsl */ `fn pagedShadowLocalMipAt(pd:PagedShadowProjectionData,pointInMap:vec3f,sceneDepth:f32,viewToClip:mat4x4f,viewSize:vec2f,extraBias:f32)->u32{
 let footprint=pagedShadowLocalPixelFootprint(pd,pointInMap,sceneDepth,viewToClip,viewSize);
 var mip=pagedShadowLocalMipLevel(footprint,pd.levelBias,pagedShadow.pressureBias,extraBias);
 if(pagedShadow.mipModeLocal==1u){mip=mip&~1u;}
 else if(pagedShadow.mipModeLocal==2u){mip=mip|1u;}
 return max(mip,pd.finestMip);
}`,
)

const mapOfLightText = /* wgsl */ `/** A light's map at a receiver \`shifted\` (the view's shifted frame), read once for its rays: a
 *  sun's clipmap level mapped at the receiver's texel, none past the last (the level its texel is
 *  mapped on is told by the page's words, \`pagedShadowClipmapTexel\`); a spot's one map; the cube face of a point or rectangle
 *  light the receiver lies in. \`mip\` is the finest mip its reads start from, \`pInMap\` the
 *  receiver in its shifted frame and \`mapPoint\` there in its UV clip space. A sun's also keeps the
 *  level its receiver's distance asks (\`level\`), the receiver there in its UV clip space
 *  (\`levelPoint\`) and the page read there (\`page\`, \`pagedShadowClipmapPage\`): a one-sample read takes it
 *  as it is (\`pagedShadowSampleLight\`). It holds no copy of the map's record: a reader re-reads what it
 *  needs (\`pagedShadowProjectionOf\`). */
struct PagedShadowLightMap{valid:bool,handle:PagedShadowHandle,clipmap:bool,mip:u32,pInMap:vec3f,mapPoint:vec4f,level:PagedShadowHandle,levelPoint:vec4f,page:PagedShadowClipmapPage,}
/** \`m\` on map \`h\`: the receiver \`shifted\` in it. */
fn pagedShadowLightMapOn(m:ptr<function,PagedShadowLightMap>,h:PagedShadowHandle,shifted:vec3f){
 let pd=pagedShadowProjectionOf(h);
 (*m).handle=h;
 (*m).pInMap=shifted+pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowView.originShiftHigh,pagedShadowView.originShiftLow);
 (*m).mapPoint=pd.shiftedToMapUv*vec4f((*m).pInMap,1.0);
}
/** Light \`light\`'s map at the receiver \`shifted\`, the pixel at view depth \`sceneDepth\` (negative for a
 *  read of no pixel: no depth of field bias on the level a sun's clipmap is read at). */
fn pagedShadowLightMapAt(light:PagedShadowProjectionLight,shifted:vec3f,sceneDepth:f32)->PagedShadowLightMap{
 var r:PagedShadowLightMap;
 let h=pagedShadowHandleFromId(u32(light.mapId));
 if(pagedShadowLightIsDirectional(light)){
  r.clipmap=true;
  let base=pagedShadowProjectionOf(h);
  let d2=pagedShadowDistanceSqToOrigin(base,shifted,pagedShadowView.originShiftHigh,pagedShadowView.originShiftLow);
  let levelIndex=max(0,i32(floor(pagedShadowSampledLevel(base,d2,sceneDepth)))-base.mapLevel);
  if(levelIndex>=base.levelsLeft){return r;}
  let levelMap=pagedShadowHandleOffset(h,levelIndex);
  pagedShadowLightMapOn(&r,levelMap,shifted);
  let uv=r.mapPoint.xy;
  r.level=levelMap;
  r.levelPoint=r.mapPoint;
  r.page=pagedShadowClipmapPage(levelMap,pagedShadowClipmapBasePage(uv));
  let t=pagedShadowClipmapTexel(levelMap,r.page,uv);
  if(t.valid&&t.levelHandle.id>levelMap.id){pagedShadowLightMapOn(&r,pagedShadowHandleOffset(h,levelIndex+i32(t.levelHandle.id-levelMap.id)),shifted);}
  r.valid=true;
  return r;
 }
 var face=h;
 if(light.kind!=LIGHT_KIND_SPOT){face=pagedShadowHandleOffset(h,i32(pagedShadowCubeFace(shifted-light.shiftedPosition)));}
 pagedShadowLightMapOn(&r,face,shifted);
 r.mip=face.finestMip;
 r.valid=true;
 return r;
}`

const mapTexelText = /* wgsl */ `
/** The depth slope in UV of the receiver's plane, normal \`n\` through \`pointInMap\`: a plane stays
 *  a plane under the map's projection, orthographic or perspective. */
fn pagedShadowDepthGradientUv(pd:PagedShadowProjectionData,pointInMap:vec3f,n:vec3f)->vec2f{
 let planeUv=pd.planesToMapUv*vec4f(n,-dot(n,pointInMap));
 return -planeUv.xy/planeUv.z;
}
/**
 * THE DEPTH THE RECEIVER'S PLANE (\`slope\`) CLIMBS toward the light over \`offset\`, a step in the
 * space the slope is given in (a UV step on the map for \`uvDepthSlope\`, a step across the light's
 * frame for \`frameDepthSlope\`), doubled and never below 0: the one rule of the receiver-plane
 * biases of the rays (\`traceRayWgsl.ts\`) — a local ray's offset from its start to the centre of
 * the texel it reads, a sun ray's the dither it was started with, a local ray's dither lift.
 */
fn pagedShadowPlaneLift(slope:vec2f,offset:vec2f)->f32{
 return 2.0*max(0.0,dot(slope,offset));
}
/** The depth a unit of distance takes in a local light's map at a squared distance \`distSq\` from the
 *  light: |M22·M33 − M32·M23| / distSq, the derivative of the map's z/w taken radially, the same on
 *  every face. */
fn pagedShadowDepthPerDistance(pd:PagedShadowProjectionData,distSq:f32)->f32{
 let m=pd.lightViewToClip;
 return abs(m[2][2]*m[3][3]-m[3][2]*m[2][3])/distSq;
}
/** The receiver's texel in the world: a pixel's size at its view depth, at the map's resolution
 *  bias. The 0.1 floor is 0.1 cm (·${CM}). */
fn pagedShadowReceiverPixelSize(pd:PagedShadowProjectionData,sceneDepth:f32)->f32{
 let pixelWorldHere=pagedShadowPixelWorldSize(sceneDepth,pagedShadowView.viewToClip,pagedShadowView.viewPixels.xy);
 return max(0.1*${CM},pixelWorldHere*exp2(pd.levelBias));
}
/** A local ray's reach toward its light, a share of the distance: three quarters of the way,
 *  sooner off the light's axis (\`traceConeCot\`). */
fn pagedShadowLocalRayReach(cosTheta:f32)->f32{
 let sinTheta=sinFromCosUnclamped(cosTheta);
 return 0.75*saturate(1.5/(cosTheta+pagedShadow.traceConeCot*sinTheta));
}`

/** The map of a light at a receiver and its texels, sampling the pages of `pool`. The host brings the
 *  light's struct (`pagedShadowTraceLightWgsl`) and the view `pagedShadowView`. */
export const pagedShadowTraceMapWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'pagedShadowTraceMapWgsl',
    [
      pagedShadowProjectionSampleWgsl(pool),
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      sinFromCosUnclamped,
    ],
    `
${mapOfLightText}${mapTexelText}
`,
  )
