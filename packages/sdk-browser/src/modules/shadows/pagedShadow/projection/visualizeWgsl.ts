/**
 * THE PAGED SHADOW MAP VIEWS' PROJECTION (`visualizePass.ts`): the two kernels that draw, for each pixel, what its lights' last rays read, in the colour the chosen view gives it. They are the
 * suns' and the local lights' projection (`projectionWgsl.ts`) run again with a trace that keeps the page its last ray read (`pagedShadowSeen`, `../../../../lighting/shadows/pagedShadow/trace/traceRayWgsl.ts`), and write a colour
 * where the projection writes a share: the suns' kernel writes the sum of the suns, the local lights' kernel reads it and adds the local lights', in the order of the lights. A light
 * the view chooses (`shadowVisualizeLightName`) is drawn alone and in full colour; else every light adds a quarter of its colour to the pixel's. The views of the pages read the page's
 * state in the pool's page record (`pagedShadowPoolPageInfo`).
 *
 * The state words of a page: a layer to draw again is a page mark (`PAGED_SHADOW_PAGE_DYNAMIC_STALE`, `PAGED_SHADOW_PAGE_STATIC_STALE`), a page kept by force
 * `PAGED_SHADOW_META_FORCE_CACHED`, a layer written this image (cleared or drawn) `PAGED_SHADOW_META_DYNAMIC_DRAWN` / `PAGED_SHADOW_META_STATIC_DRAWN`, and a layer the casters invalidated
 * `PAGED_SHADOW_META_DYNAMIC_STALE` / `PAGED_SHADOW_META_STATIC_STALE`.
 */
import { PAGED_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../../math/src/wgsl/number.ts'
import { greenToRedTurbo } from '../../../../../../math/src/wgsl/turbo.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { NO_INDEX } from '../../../../../../math/src/wgsl/constants.ts'
import { VIEW_WGSL } from '../../../../lighting/deferred/worldAtWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../../../lighting/direct/lightWgsl.ts'
import { pixelCellWgsl } from '../../../../lighting/direct/lightingWgsl.ts'
import { SHADOW_SLICE_WGSL } from '../../../../lighting/direct/shadowSlice.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_PROJECTION_GROUP_SIZE,
  PAGED_SHADOW_UNIT_PER_CM,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import {
  pagedShadowGrayscale,
  pagedShadowIntToColor,
  pagedShadowVirtualPageColor,
} from '../../../../lighting/shadows/pagedShadow/debug/pageColorWgsl.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from '../../../../lighting/shadows/pagedShadow/trace/traceCommonWgsl.ts'
import {
  PAGED_SHADOW_TRACE_KINDS_LOCAL,
  PAGED_SHADOW_TRACE_KINDS_SUN,
} from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import type { PagedShadowBindingSpec } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  LOCALS_LANE_LIGHT,
  LOCALS_OWN,
  PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
} from './projectionEntryWgsl.ts'
import { PAGED_SHADOW_LIGHT_GRID_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/lightGridWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
  PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
} from './projectionPixelWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
  pagedShadowProjectionRegionWgsl,
} from './projectionRegionWgsl.ts'
import {
  BINDINGS_WGSL,
  PROJECTION_VIEW,
  STRANDS_TILE_SLICE_WGSL,
  PAGED_SHADOW_PROJECTION_BINDING,
  projectionCommon,
  traceDeps,
} from './projectionWgsl.ts'

/** The tables the views read: the projection's but the counters, with the pool's page records. */
const PAGED_SHADOW_VISUALIZE_PAGED_SHADOW_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'pageTable', binding: 1 },
  { resource: 'projectionData', binding: 2 },
  { resource: 'pagePool', binding: 4 },
  { resource: 'poolPageInfo', binding: 6 },
]

/** The tables the views of a pool `layout` read: with the overdraw view the slice of counts takes the place of the page records, which no other view is on to read (the stage holds eight storage buffers). */
export const pagedShadowVisualizeSpecs = (
  layout: PagedShadowLayout,
): readonly PagedShadowBindingSpec[] =>
  layout.overdraw
    ? [
        ...PAGED_SHADOW_VISUALIZE_PAGED_SHADOW_SPECS.slice(0, -1),
        { resource: 'overdrawSlice', binding: 6 },
      ]
    : PAGED_SHADOW_VISUALIZE_PAGED_SHADOW_SPECS

/** The words of the views' uniform (`PAGED_SHADOW_PROJECTION_BINDING.visualize`): the mode id (`PAGED_SHADOW_MAP_VIEWS`), the record of the one light shown (−1, every light), whether the cached-page view shows the kept pages only. */
export const PAGED_SHADOW_VISUALIZE_PARAM_WORDS = 4

/** The WGSL constant of a view's mode id. */
export const modeConstant = (view: string) =>
  `PAGED_SHADOW_VIEW_${view.replace('paged-shadow-map-', '').toUpperCase().replaceAll('-', '_')}`

/** The mode ids as WGSL constants, named after the views. */
const MODE_CONSTANTS = Object.entries(PAGED_SHADOW_MAP_VIEWS)
  .map(([view, id]) => `const ${modeConstant(view)}:u32=${id}u;`)
  .join('\n')

/**
 * @internal The colour a light adds at a pixel, `pagedShadowVisualizeOutput`: from the light's record `k`, its trace's result `r` (the share, the rays traced, the distance to the occluder) and the page its
 * last ray read (`pagedShadowSeen`), the pixel's colour `accumulator` so far. A pixel the light does not shade, or a light the view does not choose, leaves it as it is.
 */
export const PAGED_SHADOW_VISUALIZE_OUTPUT_WGSL = wgslBlock(
  'PAGED_SHADOW_VISUALIZE_OUTPUT_WGSL',
  [
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TRACE_RESULT_WGSL,
    NO_INDEX,
    pagedShadowIntToColor,
    pagedShadowVirtualPageColor,
    pagedShadowGrayscale,
  ],
  `
struct PagedShadowVizParams{mode:u32,light:i32,cachedOnly:u32,spare:u32,}
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.visualize}) var<uniform> pagedShadowViz:PagedShadowVizParams;
${MODE_CONSTANTS}
fn pagedShadowVisualizeOutput(k:u32,r:PagedShadowTraceResult,accumulator:vec4f,directional:bool)->vec4f{
 let one=pagedShadowViz.light>=0;
 if(one&&u32(pagedShadowViz.light)!=k){return accumulator;}
 if(r.rayCount==0u){return accumulator;}
 let seen=pagedShadowSeen;
 let haveSeen=seen.map!=NO_INDEX;
 let level=select(0u,seen.mip,haveSeen);
 let pageColor=pagedShadowVirtualPageColor(select(vec2u(0xffffffffu),seen.virtualTexel,haveSeen));
 let poolPage=seen.poolTexel>>vec2u(PAGED_SHADOW_LOG2_PAGE);
 let validPage=haveSeen&&poolPage.x<=pagedShadow.poolRowMask&&pagedShadowPoolIndexOf(poolPage)<pagedShadow.poolPages;
 var pageFlags=0u;
 if(validPage){pageFlags=pagedShadowPoolPageInfo[pagedShadowPoolIndexOf(poolPage)].flags;}
 let shadow=vec3f(r.shadowFactor);
 var output=vec4f(1.0,0.0,1.0,0.0);
 if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_SHADOW_FACTOR){
  output=mix(vec4f(0.0,0.0,0.5,1.0),vec4f(1.0,1.0,0.0,1.0),r.shadowFactor);
  if(!one){
   output=accumulator+output*0.25;
   // A bit of blue keeps the contrast in the shadowed areas; the alpha stays one, as the other views' (the sum of the lights' would pass it).
   output.b=min(output.b,0.12);
   output.a=1.0;
  }
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_CLIPMAP_OR_MIP){
  output=vec4f(0.8*pagedShadowIntToColor(level)+0.2*shadow,1.0);
  if(!one){output=accumulator+output*0.25;output.a=1.0;}
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_VIRTUAL_PAGE&&validPage){
  output=vec4f(0.4*pageColor+0.4*pagedShadowIntToColor(level)+0.2*shadow,1.0);
  if(!one){output=accumulator+output*0.25;output.a=1.0;}
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_RAY_COUNT){
  let rayMost=select(pagedShadowView.traceRays.y,pagedShadowView.traceRays.x,directional);
  output=vec4f(accumulator.xy+vec2f(f32(r.rayCount),f32(rayMost)),0.0,1.0);
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_CACHED_PAGE&&validPage){
  let redrawDynamic=(pageFlags&PAGED_SHADOW_PAGE_DYNAMIC_STALE)!=0u;
  let redrawStatic=(pageFlags&PAGED_SHADOW_PAGE_STATIC_STALE)!=0u;
  let keptByForce=(pageFlags&PAGED_SHADOW_META_FORCE_CACHED)!=0u;
  let cachedOnly=pagedShadowViz.cachedOnly!=0u;
  let cacheAlpha=select(0.25,0.9,one);
  var pageAlpha=0.0;
  var cacheColor=vec4f(0.0);
  // Red: both layers to draw again; blue: the dynamic layer alone.
  if(redrawDynamic){
   if(!cachedOnly){cacheColor=select(vec4f(0.0,0.0,1.0,cacheAlpha),vec4f(1.0,0.0,0.0,cacheAlpha),redrawStatic);}
  }else if(keptByForce){
   if(!cachedOnly){cacheColor=vec4f(0.75,1.0,0.0,cacheAlpha);}
  }else if(one||cachedOnly){
   cacheColor=vec4f(0.0,1.0,0.0,cacheAlpha);
   pageAlpha=0.1;
  }
  if(cacheColor.a>0.0){
   let rgb=cacheColor.a*cacheColor.rgb+pageAlpha*pageColor+0.1*shadow;
   output=vec4f(rgb+accumulator.rgb,0.9);
  }else{
   output=vec4f(0.0);
  }
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_DIRTY_PAGE){
  var color=pageColor*0.4;
  var dirtyColor=color;
  if(!one){color=vec3f(pagedShadowGrayscale(color));}
  if(validPage){
   if((pageFlags&PAGED_SHADOW_META_STATIC_DRAWN)!=0u){dirtyColor.x=1.0;}
   if((pageFlags&PAGED_SHADOW_META_DYNAMIC_DRAWN)!=0u){dirtyColor.y=1.0;}
   color=mix(color,dirtyColor,0.8);
  }
  output=vec4f(color,1.0);
  if(!one){output=accumulator+output*0.25;output.a=1.0;}
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_GPU_INVALIDATED_PAGE){
  var cacheColor=vec3f(0.0);
  if(validPage){
   if((pageFlags&PAGED_SHADOW_META_STATIC_STALE)!=0u){cacheColor.x=1.0;}
   if((pageFlags&PAGED_SHADOW_META_DYNAMIC_STALE)!=0u){cacheColor.y=1.0;}
  }
  if(one){
   output=vec4f(0.55*cacheColor+0.25*pageColor+0.2*shadow,1.0);
  }else{
   output=vec4f(0.55*cacheColor+0.25*pagedShadowGrayscale(pageColor)+0.2*shadow,1.0);
   output=accumulator+output*0.25;
   output.a=1.0;
  }
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_MERGED_PAGE){
  let merged=(pageFlags&PAGED_SHADOW_META_STATIC_DRAWN)!=0u;
  if(one){
   output=vec4f(0.55*select(vec3f(0.0,1.0,0.0),vec3f(1.0,0.0,0.0),merged)+0.25*pageColor+0.2*shadow,1.0);
  }else{
   output=vec4f(0.55*select(vec3f(0.0),vec3f(1.0,0.0,0.0),merged)+0.25*pagedShadowGrayscale(pageColor)+0.2*shadow,1.0);
   output=accumulator+output*0.25;
   output.a=1.0;
  }
 }else if(pagedShadowViz.mode==PAGED_SHADOW_VIEW_GENERAL_DEBUG){
  // The distance to the occluder, 2000 centimetres to white.
  output=vec4f(vec3f(r.occluderDistance/${wgslF32(2000 * PAGED_SHADOW_UNIT_PER_CM)}),1.0);
  if(!one){output=accumulator+output*0.25;output.a=1.0;}
 }
 if(output.a>0.0){return output;}
 return accumulator;
}
`,
)

/**
 * @internal The colour a light adds at a pixel in the overdraw view (`pagedShadowVisualizeOutput`, in the place of the views' above in a pool that holds the slice of counts): the count of draws of the pool texel the
 * light's last ray read, in the red channel, the lights' counts added when every light is shown. The post pass (`../debug/visualizeView.ts`) gives the count its colour.
 */
export const PAGED_SHADOW_VISUALIZE_OVERDRAW_OUTPUT_WGSL = wgslBlock(
  'PAGED_SHADOW_VISUALIZE_OVERDRAW_OUTPUT_WGSL',
  [
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TRACE_RESULT_WGSL,
    NO_INDEX,
  ],
  `
struct PagedShadowVizParams{mode:u32,light:i32,cachedOnly:u32,scale:f32,}
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.visualize}) var<uniform> pagedShadowViz:PagedShadowVizParams;
fn pagedShadowVisualizeOutput(k:u32,r:PagedShadowTraceResult,accumulator:vec4f,directional:bool)->vec4f{
 let one=pagedShadowViz.light>=0;
 if(one&&u32(pagedShadowViz.light)!=k){return accumulator;}
 if(r.rayCount==0u){return accumulator;}
 let seen=pagedShadowSeen;
 let poolPage=seen.poolTexel>>vec2u(PAGED_SHADOW_LOG2_PAGE);
 var count=0u;
 if(seen.map!=NO_INDEX&&poolPage.x<=pagedShadow.poolRowMask&&pagedShadowPoolIndexOf(poolPage)<pagedShadow.poolPages){count=pagedShadowOverdrawLoad(seen.poolTexel);}
 return vec4f(f32(count)+select(accumulator.x,0.0,one),0.0,0.0,1.0);
}
`,
)

/** The output function of a pool `layout`'s views: the overdraw view's where it holds the slice of counts, else the others'. */
const pagedShadowVisualizeOutputOf = (layout: PagedShadowLayout) =>
  layout.overdraw ? PAGED_SHADOW_VISUALIZE_OVERDRAW_OUTPUT_WGSL : PAGED_SHADOW_VISUALIZE_OUTPUT_WGSL

/** The colour of a pixel of the ray count view in the post pass: the rays traced over the most (`sums`: x the rays traced, y the most), from green to red, brighter with the number of lights. */
export const PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL = wgslBlock(
  'PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL',
  [greenToRedTurbo],
  `
fn pagedShadowRayCountColor(sums:vec2f,one:bool)->vec3f{
 let intensity=select(smoothstep(0.0,64.0,sums.y)+0.5,1.0,one);
 return greenToRedTurbo(intensity*sums.x/max(sums.y,1.0));
}
`,
)

const GROUP_SIZE = `@compute @workgroup_size(${PAGED_SHADOW_PROJECTION_GROUP_SIZE * PAGED_SHADOW_PROJECTION_GROUP_SIZE})`

/** The suns' kernel of the views: the sum of the suns' colours at each pixel of the rect. */
const SUNS_ENTRY = /* wgsl */ `
${GROUP_SIZE}
fn pagedShadowVisualizeSuns(@builtin(workgroup_id) groupId:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 let pixel=pagedShadowPixelOf(groupId.xy,groupIndex);
 let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);
 var colour=vec4f(0.0);
 for(var k=0u;k<pagedShadowView.sunCount;k++){
  let inLight=pagedShadowLightParticipates(k,pixel.info,pixel.shifted);
  pagedShadowSeen.map=NO_INDEX;
  let r=pagedShadowSubsurfaceShadow(pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight),pixel.info);
  colour=pagedShadowVisualizeOutput(k,r,colour,true);
 }
 if(pixel.inRect){textureStore(pagedShadowVizOut,pixel.pos,colour);}
}
`

/** The local lights' kernel of the views: the suns' sum (`pagedShadowVizIn`) and the colours of the lights of the pixel's cell, in the order of the one-pass projection. */
const localsEntry = /* wgsl */ `
${GROUP_SIZE}
fn pagedShadowVisualizeLocals(@builtin(workgroup_id) groupId:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 let pixel=pagedShadowPixelOf(groupId.xy,groupIndex);
 var colour=vec4f(0.0);
 if(pixel.inRect){colour=textureLoad(pagedShadowVizIn,pixel.pos,0);}
 var list=vec2u(0u);
 if(pixel.info.valid){
  list=pagedMapShadowedList(pixelCell(vec2f(pixel.pos)-vec2f(pagedShadowView.projectionRect.xy)+0.5,pixel.deviceZ));
 }
${LOCALS_OWN}
 if(own==0u){
  if(pixel.inRect){textureStore(pagedShadowVizOut,pixel.pos,colour);}
  return;
 }
 let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);
 for(var lane=0u;lane<own;lane++){
${LOCALS_LANE_LIGHT}
  pagedShadowSeen.map=NO_INDEX;
  let r=pagedShadowSubsurfaceShadow(pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight),pixel.info);
  if(listed){colour=pagedShadowVisualizeOutput(k,r,colour,false);}
 }
 if(pixel.inRect){textureStore(pagedShadowVizOut,pixel.pos,colour);}
}
`

/** The local lights' kernel of the views where the lights are projected one by one (`perLightPass.ts`): the suns' sum (`pagedShadowVizIn`) and the colour of every local light of the frame, in the order of their records, each over the pixels it reaches. */
const allLocalsEntry = /* wgsl */ `
${GROUP_SIZE}
fn pagedShadowVisualizeLocals(@builtin(workgroup_id) groupId:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 let pixel=pagedShadowPixelOf(groupId.xy,groupIndex);
 var colour=vec4f(0.0);
 if(pixel.inRect){colour=textureLoad(pagedShadowVizIn,pixel.pos,0);}
 let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);
 for(var k=pagedShadowView.sunCount;k<pagedShadowView.lightCount;k++){
  let inLight=pagedShadowLightParticipates(k,pixel.info,pixel.shifted);
  pagedShadowSeen.map=NO_INDEX;
  let r=pagedShadowSubsurfaceShadow(pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight),pixel.info);
  colour=pagedShadowVisualizeOutput(k,r,colour,false);
 }
 if(pixel.inRect){textureStore(pagedShadowVizOut,pixel.pos,colour);}
}
`

/** The views' colour target, written by both kernels. */
const OUTPUT_BINDING = `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.visualizeOut}) var pagedShadowVizOut:texture_storage_2d<rgba16float,write>;`

/** The suns' kernel of the views for the pool `layout`, over the opaque surfaces: `pagedShadowVisualizeSuns` writes the sum of the suns' colours. */
export function pagedShadowVisualizeSunsWgsl(layout: PagedShadowLayout) {
  return wgslProgram(
    [
      PROJECTION_VIEW,
      BINDINGS_WGSL,
      OUTPUT_BINDING,
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
      pagedShadowProjectionRegionWgsl('gbuffer', !layout.overdraw),
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      SUNS_ENTRY,
    ].join('\n'),
    [
      ...projectionCommon(
        layout,
        PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
        pagedShadowVisualizeSpecs(layout),
      ),
      ...traceDeps(
        layout,
        PAGED_SHADOW_TRACE_KINDS_SUN,
        'gbuffer',
        true,
        pagedShadowVisualizeSpecs(layout),
      ),
      pagedShadowVisualizeOutputOf(layout),
    ],
  )
}

/**
 * The local lights' kernel of the views for the pool `layout`, where the frame projects them in one pass: `pagedShadowVisualizeLocals` adds the colours of the lights of each pixel's cell to the suns'.
 * The cell is read in the shadowed lights' grid, as the strands' projection reads it: the eight storage buffers of a stage hold the tables, the lights and that grid alone.
 */
export function pagedShadowVisualizeLocalsWgsl(layout: PagedShadowLayout) {
  return wgslProgram(
    [
      PROJECTION_VIEW,
      BINDINGS_WGSL,
      OUTPUT_BINDING,
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.visualizeIn}) var pagedShadowVizIn:texture_2d<f32>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.deferredView}) var<uniform> view:View;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.directLights}) var<storage,read> directLights:DirectLights;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.lightGrid}) var<storage,read> pagedShadowLightGrid:array<u32>;`,
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
      pagedShadowProjectionRegionWgsl('gbuffer', !layout.overdraw),
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      localsEntry,
    ].join('\n'),
    [
      ...projectionCommon(
        layout,
        PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
        pagedShadowVisualizeSpecs(layout),
      ),
      ...traceDeps(
        layout,
        PAGED_SHADOW_TRACE_KINDS_LOCAL,
        'gbuffer',
        true,
        pagedShadowVisualizeSpecs(layout),
      ),
      pagedShadowVisualizeOutputOf(layout),
      VIEW_WGSL,
      DIRECT_LIGHT_WGSL,
      STRANDS_TILE_SLICE_WGSL,
      pixelCellWgsl(),
      SHADOW_SLICE_WGSL,
      PAGED_SHADOW_LIGHT_GRID_WGSL,
    ],
  )
}

/** The local lights' kernel of the views for the pool `layout`, where the frame projects them one by one: `pagedShadowVisualizeLocals` adds the colour of every local light to the suns', with no grid. */
export function pagedShadowVisualizePerLightWgsl(layout: PagedShadowLayout) {
  return wgslProgram(
    [
      PROJECTION_VIEW,
      BINDINGS_WGSL,
      OUTPUT_BINDING,
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.visualizeIn}) var pagedShadowVizIn:texture_2d<f32>;`,
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
      pagedShadowProjectionRegionWgsl('gbuffer', !layout.overdraw),
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      allLocalsEntry,
    ].join('\n'),
    [
      ...projectionCommon(
        layout,
        PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
        pagedShadowVisualizeSpecs(layout),
      ),
      ...traceDeps(
        layout,
        PAGED_SHADOW_TRACE_KINDS_LOCAL,
        'gbuffer',
        true,
        pagedShadowVisualizeSpecs(layout),
      ),
      pagedShadowVisualizeOutputOf(layout),
    ],
  )
}
