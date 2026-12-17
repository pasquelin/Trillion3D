// The shadow read's pieces past the maps (`shadowWgsl.ts`): a blend's own trace, the masks the
// opaque resolve reads.
import {
  ONE_PASS_MASK_WGSL,
  PAGED_SHADOW_SUN_MASK_FORMAT,
} from '../shadows/pagedShadow/projection/maskFormat.ts'
import { PAGED_SHADOW_LIGHT_GRID_WGSL } from '../shadows/pagedShadow/projection/lightGridWgsl.ts'
import { PAGED_SHADOW_MAP_FILTER_WGSL } from '../shadows/pagedShadow/trace/shadowFilterWgsl.ts'
import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { SHADOW_SLICE_WGSL } from './shadowSlice.ts'
import { pagedShadowReceiverTraceWgsl } from '../shadows/pagedShadow/trace/receiverTraceWgsl.ts'
import { blueNoiseWgsl } from '../../gpu/noise/blueNoiseWgsl.ts'
import { frontShadowWgsl } from './frontShadowWgsl.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_STRUCT } from '../shadows/pagedShadow/projection/projectionView.ts'
import { pagedShadowTraceLightWgsl } from '../shadows/pagedShadow/trace/traceWgsl.ts'
import { pagedShadowSampleLightWgsl } from '../shadows/pagedShadow/sampleLightWgsl.ts'
import { REFLECTION_DEPTH_BINDING, REFLECTION_GROUP } from '../rays/view/viewLayout.ts'
import {
  forwardPool,
  pagedShadowTraceBindingsLabel,
  type PagedShadowTraceBindings,
} from './shadowBindings.ts'
import {
  PAGED_SHADOW_FORWARD_LAYOUT,
  pagedShadowBindingsWgsl,
} from '../shadows/pagedShadow/resources.ts'

/** The shadow projection's view uniform (`PagedShadowProjectionView`) at `binding` of group `group`: what a
 *  fragment's trace reads. */
export const pagedShadowTraceViewWgsl = (binding: number, kinds: number, group = 0) =>
  wgslBlock(
    `pagedShadowTraceViewWgsl(${binding}, ${kinds}, ${group})`,
    [pagedShadowTraceLightWgsl(kinds)],
    `
${PAGED_SHADOW_PROJECTION_VIEW_STRUCT}
@group(${group}) @binding(${binding}) var<uniform> pagedShadowView:PagedShadowProjectionView;`,
  )

/** What the trace's doc says of a fragment that reads its sun's share in the nearest translucent layer's band first. */
const FRONT_SHARE_DOC =
  "a sun's in the band of the nearest translucent layer where the\n *  fragment is that layer's (pagedShadowFrontShare), else "

/**
 * A blended surface's trace (`pagedShadowTraceFactor`): the receiver's trace of the
 * projection (`pagedShadowReceiverTraceWgsl`), lone, at the fragment's point. Its pixel is the fragment's,
 * set before its lights (`pagedShadowTraceAt`), which takes the blue noise there; its view depth, its
 * point shifted to the projection's origin and its screen ray are the projection's own
 * expressions; a thin two-sided surface takes no normal bias and no screen ray, as the projection's
 * subsurface pixel. Every receiver the trace reads is the light's: `facing` was tested by
 * `shadowFactor`, its range by `lampSeen`. It traces the light kinds `kinds` (`pagedShadowTraceKindsOf`).
 * With `classic` (`shadowVirtualEnable` off) the trace is the classic filter's (`../shadows/classic/classicTraceWgsl.ts`) over the view's classic words, one filtered read in place of the rays.
 * With `edges`, the binding of the pool's edge bounds (`../shadows/pagedShadow/edgeBoundsWgsl.ts`), a sun's filtered read answers a window
 * from them before its taps, as the projection's does (`traceFilteredWgsl.ts`, `pagedShadowPcfEdge`): the bounds are the pool's, a 4×4 tile
 * of a page's texels each, so they answer any receiver's window, a fragment in front of the opaque depth's as an opaque pixel's.
 * A local light's window reads every tap, and a trace of no sun compiles no test.
 */
export const pagedShadowFragmentTraceWgsl = (
  pool: number,
  t: PagedShadowTraceBindings,
  kinds: number,
  rays?: number,
  classic = false,
  edges?: number,
) =>
  wgslBlock(
    `pagedShadowFragmentTraceWgsl(${pool}, ${pagedShadowTraceBindingsLabel(t)}, ${kinds}${rays === undefined ? '' : `, ${rays} rays`}${classic ? ', classic' : ''}${edges === undefined ? '' : `, edges ${edges}`})`,
    fragmentTraceDeps(pool, t, kinds, rays, classic, edges),
    fragmentTraceText(t.front !== undefined),
  )

/** What the fragment's trace (`pagedShadowFragmentTraceWgsl`) reads: the view, the blue noise, the pool's edge bounds at
 *  `edges`, the receiver's trace, the map's filter and, with `t.front`, the front layer's band of the suns' shadow. */
const fragmentTraceDeps = (
  pool: number,
  t: PagedShadowTraceBindings,
  kinds: number,
  rays: number | undefined,
  classic: boolean,
  edges: number | undefined,
) => [
  pagedShadowTraceViewWgsl(t.view, kinds),
  blueNoiseWgsl(0, t.noise, t.loadOnly),
  ...(edges === undefined
    ? []
    : [
        pagedShadowBindingsWgsl(
          0,
          [{ resource: 'edgeBounds', binding: edges }],
          PAGED_SHADOW_FORWARD_LAYOUT,
        ),
      ]),
  pagedShadowReceiverTraceWgsl({
    pool: forwardPool(pool),
    noise: blueNoiseWgsl(0, t.noise, t.loadOnly),
    hiz: [REFLECTION_GROUP, REFLECTION_DEPTH_BINDING],
    lone: true,
    kinds,
    rays,
    classic,
    edge: edges !== undefined,
  }),
  PAGED_SHADOW_MAP_FILTER_WGSL,
  ...(t.front === undefined ? [] : [frontShadowWgsl(t.front)]),
]

/** The fragment's trace's own text: its pixel and depth setter and `pagedShadowTraceFactor`, which with `front` returns the
 *  share the front layer's band holds for the fragment before it traces. */
const fragmentTraceText = (front: boolean) => `
var<private> pagedShadowTracePixel:vec2u=vec2u(0u);
var<private> pagedShadowTraceDepth:f32=0.0;
/** The fragment the lights that follow are traced at (pixel, its framebuffer position; z, its depth). */
fn pagedShadowTraceAt(pixel:vec2f,z:f32){pagedShadowTracePixel=vec2u(pixel);pagedShadowTraceDepth=z;}
/** Light channel's share at P, of normal N: ${front ? FRONT_SHARE_DOC : ''}the share of its rays that missed, dithered
 *  (pagedShadowFilterShadow), or its filtered read where it takes no ray, as it is. */
fn pagedShadowTraceFactor(channel:u32,P:vec3f,N:vec3f)->f32{
 let shifted=(P+pagedShadowView.originShiftHigh)+pagedShadowView.originShiftLow;${
   front
     ? `
 let front=pagedShadowFrontShare(channel,shifted,N);
 if(front>=0.0){return front;}`
     : ''
 }
 var r:PagedShadowPixel;
 r.pos=pagedShadowTracePixel;
 r.inRect=true;
 r.info=PagedShadowSurfaceInfo(true,thinSurface(),false,false,normalize(N),-1.0,false,false,0.0);
 r.shifted=shifted;
 r.sceneDepth=(pagedShadowView.shiftedToView*vec4f(r.shifted,1.0)).z;
 r.screenRayWorld=(pagedShadowView.screenRayScale.xy*(pagedShadow.screenRayLength*r.sceneDepth)+pagedShadowView.screenRayScale.zw).y;
 r.noise=blueNoiseScalar(r.pos,pagedShadowView.frameIndex);
 let share=pagedShadowProjectLight(channel,r,true).shadowFactor;
 // A light of no ray reads its map through the filter: its share holds no noise, and none is added.
 let kindRays=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,pagedShadowLightIsDirectional(pagedShadowView.lights[channel]));
 return select(share,pagedShadowFilterShadow(share,r.noise),kindRays>0u);
}`

/** The trace's pixel setter (`pagedShadowFragmentTraceWgsl`) where no read takes a pixel: a sample, or no
 *  read at all. */
export const PAGED_SHADOW_NO_PIXEL_WGSL = wgslFn(
  'pagedShadowTraceAt',
  [],
  'fn pagedShadowTraceAt(pixel:vec2f,z:f32){}',
)

/**
 * A blended surface's one-sample read (`pagedShadowSampleFactor`), the default for translucency
 * (`pagedShadowSampleLightWgsl`), cheap enough for every layer of a blend: the light's map at the fragment's point, no ray, no noise,
 * no screen segment. Its fragment needs no pixel (`pagedShadowTraceAt` keeps none), unless `pixel` is false,
 * where the program also holds the trace, whose own `pagedShadowTraceAt` takes it.
 */
export const pagedShadowFragmentSampleWgsl = (
  pool: number,
  view: number,
  kinds: number,
  group = 0,
  pixel = true,
) =>
  wgslBlock(
    `pagedShadowFragmentSampleWgsl(${pool}, ${view}, ${kinds}, ${group}${pixel ? '' : ', traced beside'})`,
    [
      pagedShadowTraceViewWgsl(view, kinds, group),
      pagedShadowSampleLightWgsl(forwardPool(pool, group), kinds),
      ...(pixel ? [PAGED_SHADOW_NO_PIXEL_WGSL] : []),
    ],
    `
/** Light channel's share at P, one sample of its map. */
fn pagedShadowSampleFactor(channel:u32,P:vec3f)->f32{
 return pagedShadowSampleLight(pagedShadowView.lights[channel],(P+pagedShadowView.originShiftHigh)+pagedShadowView.originShiftLow);
}`,
  )

/** The suns' mask at `binding`: a layer a sun (`r32float`, `PAGED_SHADOW_SUN_MASK_FORMAT`), read by load alone: a
 *  read-only storage texture, which spends none of the sixteen sampled textures of the widest program. */
const SUN_MASK_TYPE = `texture_storage_2d_array<${PAGED_SHADOW_SUN_MASK_FORMAT},read>`

/**
 * The read of the projection's masks at the pixel, the lighting passes'. A sun's share is its layer of the
 * suns' mask (`sun`) at the pixel (`pagedShadowSunFactor`). A local light's is its lane of the
 * local lights' mask (`local`, the binding of the texture, a texel a pixel): its four bits among the
 * pixel's, its lane its place among the shadowed lights of the pixel's cell in the shadowed lights'
 * grid (`grid`, `lightGridWgsl.ts`: the order the projection packs them in), over sixteen; a light whose
 * lane is past `shadowOnePassProjectionMaxLightsPerPixel` is read from one sample of its own map
 * (`pagedShadowSampleMapLocal`, the program's `fallback`).
 */
export const pagedShadowMaskWgsl = (sun: number, local?: number, grid?: number) =>
  wgslBlock(
    `pagedShadowMaskWgsl(${sun}, ${local ?? null}, ${grid ?? null})`,
    [
      SHADOW_SLICE_WGSL,
      ...(local === undefined ? [] : [PAGED_SHADOW_LIGHT_GRID_WGSL, ONE_PASS_MASK_WGSL]),
    ],
    `
@group(0) @binding(${sun}) var pagedShadowSunMask:${SUN_MASK_TYPE};
/** The resolve's pixel: the masks are read there; (−1, −1) in a pass that reads none. */
var<private> pagedShadowMaskPixel:vec2i=vec2i(-1);
/** Sun layer's share of its shadow at the pixel. */
fn pagedShadowSunFactor(layer:u32)->f32{
 return textureLoad(pagedShadowSunMask,pagedShadowMaskPixel,layer).r;
}${
      local === undefined
        ? `
/** The pixel the masks are read at. */
fn pagedShadowMaskAt(coord:vec2i){pagedShadowMaskPixel=coord;}`
        : `
@group(0) @binding(${local}) var pagedShadowLocalMask:texture_2d<u32>;
@group(0) @binding(${grid}) var<storage,read> pagedShadowLightGrid:array<u32>;
/** The record of the pixel's cell of the light grid (pixelCell), and its shadowed lights' list and its
 *  word of the local mask, each read when a light first asks. */
var<private> pagedShadowMaskBase:u32=TILE_NO_SLICE;
var<private> pagedShadowMaskList:vec2u=vec2u(TILE_NO_SLICE,0u);
var<private> pagedShadowMaskListed:bool=false;
var<private> pagedShadowMaskWord:vec4u=vec4u(0u);
var<private> pagedShadowMaskRead:bool=false;
/** The pixel the masks are read at and the record of its cell. */
fn pagedShadowMaskAt(coord:vec2i,base:u32){pagedShadowMaskPixel=coord;pagedShadowMaskBase=base;pagedShadowMaskListed=false;pagedShadowMaskRead=false;}
/** The lane of the shadowed local light of slice slice: its place among the first lanes the mask
 *  keeps of the shadowed lights of the pixel's cell (pagedMapShadowedList), pagedShadow.onePassMaxLights
 *  for a light past them. */
fn pagedShadowMaskLaneOf(slice:i32)->u32{
 if(!pagedShadowMaskListed){pagedShadowMaskList=pagedMapShadowedList(pagedShadowMaskBase);pagedShadowMaskListed=true;}
 let lanes=min(pagedShadowMaskList.y,pagedShadow.onePassMaxLights);
 for(var lane=0u;lane<lanes;lane++){
  if(i32(directLights.items[pagedMapShadowedRank(pagedShadowMaskList,lane)].params.y)==slice){return lane;}
 }
 return pagedShadow.onePassMaxLights;
}
/** The share of the shadowed local light of slice slice at P: its four bits of the pixel's mask, or,
 *  past the lanes the mask keeps (pagedShadow.onePassMaxLights), one sample of its own map. */
fn pagedShadowLocalFactor(slice:i32,P:vec3f)->f32{
 let lane=pagedShadowMaskLaneOf(slice);
 if(lane<pagedShadow.onePassMaxLights){
  if(!pagedShadowMaskRead){pagedShadowMaskWord=textureLoad(pagedShadowLocalMask,vec2u(pagedShadowMaskPixel),0);pagedShadowMaskRead=true;}
  return f32((pagedShadowMaskWord[lane/ONE_PASS_MASK_LANES]>>((lane%ONE_PASS_MASK_LANES)*ONE_PASS_MASK_BITS))&ONE_PASS_MASK_MAX)/f32(ONE_PASS_MASK_MAX);
 }
 return pagedShadowSampleMapLocal(u32(pagedShadowView.lights[shadowSliceRecord(slice)].mapId),(P+pagedShadowView.originShiftHigh)+pagedShadowView.originShiftLow,PAGED_SHADOW_MASK_FALLBACK_START);
}`
    }`,
  )
