/**
 * THE SHADOW RASTER'S SOFTWARE HALF: the records of the clusters small enough in their map's mip view
 * (`pagedShadowRenderSoftware`), rastered in compute by the engine's one
 * software raster (`../../../../visibility/raster/clusterWgsl.ts`, `clusterRasterKernels`): a group
 * of sixty-four threads a record, the cluster's corners transformed once into the group's memory,
 * a thread a triangle, the camera raster's setup (`setupSubpixel`, its subpixel grid and fill rule)
 * and its pixel walks, on the frame of its window (`rasterViewport`, `PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE`
 * pages a side) — as the reference's software raster draws a cluster's window of pages (its pixels
 * written by a 32-bit `InterlockedMax` into the page pool, each through the page table entry
 * of its page, which the group keeps in its own memory).
 *
 * What differs from the camera's is the target's alone (`SHADOW_CLUSTER_TARGET`): the record names
 * the row, the map and its window of pages — the page table's index of the first, from which a lane
 * of the group reads each page's word into the group's memory as the pool origin of its page
 * (`pagedShadowRenderPageOrigin`), as the reference's group keeps its page table cache —; a corner is
 * placed as the hardware raster's vertex places it (`pagedShadowRenderWorld`, `pagedShadowRenderShifted`,
 * `pagedShadowRenderClip`) on the window (`pagedShadowRenderWindowAt`), by the view of its map (`pagedShadowSoftwareView`);
 * a face toward the light is the front one (the record's swapped bit turns the winding the setup
 * reads, `det`); a pixel joins the pool by `atomicMax` where its page is one to draw and a masked
 * row's cutout keeps it, as the hardware fragment does (`renderRasterWgsl.ts`), its dither at the
 * map's virtual pixel: the window's first texel plus the pixel's offset in the window, at its
 * centre; the cutout is evaluated only for a depth greater than the texel holds.
 *
 * The dynamic layer's records write the pool's slice 0, what every reader samples; the static layer's
 * the static slice, merged into slice 0 after the raster (`pagedShadowMergePages`). The cull bins the two
 * layers apart (`PAGED_SHADOW_RENDER_SOFTWARE_BIN`, `_STATIC_BIN`): a group launches a record, the dynamic
 * layer's first, and a static record exists only where the set keeps a static slice (a static layer
 * needs a cached map). Where the device grants nine storage buffers a stage (`merged`,
 * `pagedShadowSoftwareMerged`) one entry point, `pagedShadowRenderSoftware`, rasters both layers' records in one
 * dispatch, as the reference's software raster does, binding both pool slices, each record writing
 * the slice of its layer. Otherwise two entry points each bind the one slice they write:
 * `pagedShadowRenderSoftware` the dynamic layer's records, `pagedShadowRenderSoftwareStatic` the static layer's. The
 * stage holds the eight storage buffers every device has — the page rows' five, the sorted records,
 * the page table and the pool's slice, the two slices' nine with the second —; a device with one
 * more binds the projection data too (`native`) and reads the record of the map, one with none reads
 * the views of the maps the bin laid in the sorted list, after its counts
 * (`PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL`): the same words either way.
 *
 * Group 0: the shadow page group's compute twin (`../../../../lighting/shadows/casters/pageGroup.ts`). Group 1: 0 the sorted
 * records, the software records first, the dynamic layer's then the static layer's, their two counts
 * at the capacity's place and the views of the pass's maps after it where they are laid; 1 the page
 * table; 2 the pool slice (atomic; 2 and 3 the two slices where merged); 3 the uniforms (5 where
 * merged); 4 the parameters (uniform, dynamic); 5 the projection data where the device has a
 * ninth buffer (6 where merged).
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { VIS_BINDINGS } from '../../../../gpu/bind/bindLayout.ts'
import {
  clusterRasterKernels,
  type ClusterRasterTarget,
} from '../../../../visibility/raster/clusterWgsl.ts'
import { RASTER_TRI_WGSL } from '../../../../visibility/raster/triWgsl.ts'
import { PAGE_GEOMETRY_WGSL } from '../../../../visibility/shader/pageGeometryWgsl.ts'
import { maskUvWgsl } from '../../../../visibility/shader/pageUvSetWgsl.ts'
import {
  PAGE_BINDING,
  PAGE_INFO_WGSL,
  maskKeepWgsl,
} from '../../../../visibility/shader/pageWgsl.ts'
import { wpoGraphWgsl } from '../../../../visibility/shader/wpoGraphWgsl.ts'
import { FLAG_MASK } from '../../../../visibility/types.ts'
import {
  maskAlphaWgsl,
  materialDeclarations,
  SHADOW_TILE_POOL_WGSL,
  SHADOW_COLOR_SAMPLE_WGSL,
} from '../../../../materials/virtual/wgsl.ts'
import { NO_MASKS, maskKnowsPixel, type MaskSet } from '../../../../materials/graph/maskProgram.ts'
import { NO_WPO, type WpoSet } from '../../../../materials/graph/wpoProgram.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_PAGE_TEXELS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { type PagedShadowBindingSpec, pagedShadowBindingsWgsl } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_CASTER_PROJECTION_WGSL } from './renderCasterWgsl.ts'
import {
  PAGED_SHADOW_SOFTWARE_PLACE_WGSL,
  PAGED_SHADOW_SOFTWARE_WINDOW_FRAME,
  pagedShadowSoftwarePixelText,
} from './windowRasterWgsl.ts'
import { PAGED_SHADOW_RENDER_DEPTH_WGSL, PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL } from './renderRasterWgsl.ts'
import {
  PAGED_SHADOW_RENDER_PARAMS_WGSL,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
  PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL,
} from './renderParamsWgsl.ts'
import { PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'

/** Group 1's paged shadow map resources: the page table, the one pool slice the entry writes, the uniforms. */
const PAGED_SHADOW_RENDER_SOFTWARE_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'pageTable', binding: 1 },
  { resource: 'pagePool', binding: 2, slices: 1, access: 'atomic' },
  { resource: 'uniforms', binding: 3 },
]
/** And the projection data, where the device grants the ninth storage buffer (`pagedShadowViewsLaid` false). */
const PAGED_SHADOW_RENDER_SOFTWARE_PROJECTION_SPEC: PagedShadowBindingSpec = {
  resource: 'projectionData',
  binding: 5,
}
/** The stage's paged shadow map resources where it binds both pool slices (`merged`, group 1's bindings 2 and 3, the
 *  uniforms and the projection data after the parameters'). */
const PAGED_SHADOW_RENDER_SOFTWARE_MERGED_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'pageTable', binding: 1 },
  { resource: 'pagePool', binding: 2, access: 'atomic' },
  { resource: 'uniforms', binding: 5 },
]
const PAGED_SHADOW_RENDER_SOFTWARE_MERGED_PROJECTION_SPEC: PagedShadowBindingSpec = {
  resource: 'projectionData',
  binding: 6,
}
/** And the overdraw slice, past the bindings of both layouts, where the stage has a buffer for it (`pagedShadowSoftwareOverdraw`). */
const PAGED_SHADOW_RENDER_SOFTWARE_OVERDRAW_SPEC: PagedShadowBindingSpec = {
  resource: 'overdrawSlice',
  binding: 7,
  access: 'atomic',
}
/** The stage's paged shadow map resources on a device that does (`native`) or does not bind the projection data, and
 *  that does (`merged`) or does not bind both pool slices. */
export const pagedShadowSoftwareSpecs = (
  native: boolean,
  merged = false,
  overdraw = false,
): readonly PagedShadowBindingSpec[] => [
  ...(merged
    ? [
        ...PAGED_SHADOW_RENDER_SOFTWARE_MERGED_SPECS,
        ...(native ? [PAGED_SHADOW_RENDER_SOFTWARE_MERGED_PROJECTION_SPEC] : []),
      ]
    : native
      ? [...PAGED_SHADOW_RENDER_SOFTWARE_SPECS, PAGED_SHADOW_RENDER_SOFTWARE_PROJECTION_SPEC]
      : PAGED_SHADOW_RENDER_SOFTWARE_SPECS),
  ...(overdraw ? [PAGED_SHADOW_RENDER_SOFTWARE_OVERDRAW_SPEC] : []),
]
/** The entry points: the dynamic layer's records into slice 0, the static layer's into the static slice
 *  (both layers' by the first where `merged`). */
export const PAGED_SHADOW_RENDER_SOFTWARE_ENTRY = 'pagedShadowRenderSoftware'
export const PAGED_SHADOW_RENDER_SOFTWARE_STATIC_ENTRY = 'pagedShadowRenderSoftwareStatic'

/** The shadow raster's target of the one cluster kernel (`ClusterRasterTarget`), `wpo` naming
 *  whether the module holds the offsets' graph (whose threshold the map sets). */
const shadowClusterTarget = (wpo: boolean, merged: boolean): ClusterRasterTarget => ({
  // The group's record of its layer (of either layer's, the dynamic layer's first, where merged), read once into the
  // group's memory by its first lane.
  item: merged
    ? `if(at<pagedShadowSoftwareCount(0u)+pagedShadowSoftwareCount(1u)){
   swGroup=pagedShadowSoftwareRecords[at];
   groupRow=swGroup.x;
  }`
    : `if(at<pagedShadowSoftwareCount(mode)){
   swGroup=pagedShadowSoftwareRecords[pagedShadowSoftwareAt(at,mode)];
   groupRow=swGroup.x;
  }`,
  // What each lane holds of the record: its map's view, and a lane of the group the pool origin of a
  // slot of the window's table, none past the record's pages.
  itemOwn: `swRaw=pagedShadowSoftwareView(pagedShadowRecordMap(swGroup));${
    wpo ? '\n wpoThreshold=swRaw.wpoThreshold;' : ''
  }
 for(var i=lane;i<SW_SLOTS;i+=WORKGROUP_THREADS){
  var origin=PAGED_SHADOW_RENDER_NO_PAGE;
  if(pagedShadowRenderWindowHas(swGroup,i)){origin=pagedShadowRenderWindowOrigin(swGroup,i);}
  swPool[i]=origin;
 }`,
  frame: 'let det=select(1.0,-1.0,pagedShadowRecordSwapped(swGroup));',
  clip: (v) => `pagedShadowSoftwareClip(page,h,${v})`,
  setupPage: 'pagedShadowSoftwareSides(page)',
  triangle: `if(t.ok!=0u&&masked){
    t.ua=vec3f(pageMaskUv(page,h,k.x),1.0);t.ub=vec3f(pageMaskUv(page,h,k.y),1.0);t.uc=vec3f(pageMaskUv(page,h,k.z),1.0);
   }`,
  entries: `@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_RENDER_SOFTWARE_ENTRY}(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) n:vec3u){clusterGroup(g,lane,n,0u);}${
    merged
      ? ''
      : `
@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_RENDER_SOFTWARE_STATIC_ENTRY}(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) n:vec3u){clusterGroup(g,lane,n,1u);}`
  }`,
})

/** The view of map \`map\` the corners are placed by, as the fields of its projection record that
 *  \`pagedShadowRenderShifted\` and \`pagedShadowRenderClip\` read: the record itself where the stage binds the projection
 *  data (\`native\`), else the view the bin laid in the sorted list (\`pagedShadowSoftwareViewAt\`). */
const softwareViewText = (native: boolean) =>
  native
    ? 'fn pagedShadowSoftwareView(map:u32)->PagedShadowProjectionRecord{return pagedShadowProjectionData[map];}'
    : `fn pagedShadowSoftwareView(map:u32)->PagedShadowProjectionRecord{
 let at=pagedShadowSoftwareViewAt(map);
 var view:array<vec4u,${PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS}>;
 for(var k=0u;k<PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS;k++){view[k]=pagedShadowSoftwareRecords[at+k];}
 return pagedShadowUnpackView(view);
}`

const softwareDeclarations = (native: boolean) => /* wgsl */ `${PAGE_BINDING.indices}
${PAGE_BINDING.positions}
${PAGE_BINDING.pages}
${materialDeclarations()}
@group(1) @binding(0) var<storage,read> pagedShadowSoftwareRecords:array<vec4u>;
@group(1) @binding(4) var<uniform> params:PagedShadowRenderParams;
/** The records of a layer (\`mode\`: 0 the dynamic layer's, 1 the static layer's): their count, and
 *  the place of the layer's record \`at\` among the sorted ones, the static layer's after the dynamic. */
fn pagedShadowSoftwareCount(mode:u32)->u32{return pagedShadowSoftwareRecords[params.recordCapacity][mode];}
fn pagedShadowSoftwareAt(at:u32,mode:u32)->u32{return select(0u,pagedShadowSoftwareRecords[params.recordCapacity].x,mode==1u)+at;}
${softwareViewText(native)}
/** Corner \`v\`'s clip position on the record's page, as the hardware raster's vertex places it. */
fn pagedShadowSoftwareClip(page:PageInfo,h:ClusterHeader,v:u32)->vec4f{return pagedShadowSoftwarePlace(pagedShadowRenderWorld(page,h,v));}`

/** The casters' cutout of a masked row at a covered pixel (`pixelKeeps`): judged at the pixel, by the
 *  corners' coordinate (`triCutout`), for a depth that can win only. */
const softwareCutout = (
  masks: MaskSet,
) => /* wgsl */ `fn pixelKeeps(t:Tri,pixel:vec2i,c:vec3f,texel:vec2u,slice:u32,depth:u32)->bool{
 let page=pages[t.row];
 if((page.flags&${FLAG_MASK}u)==0u){return true;}
 if(!pagedShadowRenderBeats(texel,slice,depth)){return false;}
 let cut=triCutout(t,c);
 return ${
   maskKnowsPixel(masks)
     ? `maskKeepAt(page,cut.at.xy,1.0,cut.ddx,cut.ddy,vec2f(pagedShadowRecordFirstPage(swGroup)*${PAGED_SHADOW_PAGE_TEXELS}u+vec2u(pixel))+vec2f(0.5))`
     : 'maskKeep(page,cut.at.xy,1.0,cut.ddx,cut.ddy)'
 };
}`

const softwarePixelAndKernels = (
  masks: MaskSet,
  wpo: WpoSet,
  subgroups: boolean,
  merged: boolean,
  overdraw: boolean,
) => /* wgsl */ `${softwareCutout(masks)}
${pagedShadowSoftwarePixelText(merged, overdraw)}
${clusterRasterKernels(subgroups, shadowClusterTarget(wpo.programs.length > 0, merged))}`

/** The software raster of the shadow maps (above), `subgroups` the device's subgroup operations
 *  (the lanes' vote between a triangle's box and its scanlines), `masks` and `wpo` the session's
 *  graphs, as the hardware raster's module holds them (`pagedShadowRasterPipe`), `native` the stage binding the
 *  projection data (`PAGED_SHADOW_RENDER_SOFTWARE_PROJECTION_SPEC`; else the views the bin laid are read), `merged`
 *  the stage binding both pool slices and rastering both layers' records in one entry point, `overdraw` the stage counting the draws of each texel (`pagedShadowSoftwareOverdraw`). */
export const pagedShadowRenderSoftwareWgsl = (
  layout: PagedShadowLayout,
  masks: MaskSet = NO_MASKS,
  wpo: WpoSet = NO_WPO,
  subgroups = false,
  native = false,
  merged = false,
  overdraw = false,
) =>
  wgslProgram(
    /* wgsl */ `
${softwareDeclarations(native)}${softwarePixelAndKernels(masks, wpo, subgroups, merged, overdraw)}
`,
    [
      PAGED_SHADOW_SOFTWARE_WINDOW_FRAME,
      RASTER_TRI_WGSL,
      PAGE_INFO_WGSL,
      PAGE_GEOMETRY_WGSL,
      PAGED_SHADOW_CASTER_PROJECTION_WGSL,
      PAGED_SHADOW_SOFTWARE_PLACE_WGSL,
      PAGED_SHADOW_RENDER_DEPTH_WGSL,
      PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL,
      PAGED_SHADOW_RENDER_RECORD_WGSL,
      PAGED_SHADOW_RENDER_PARAMS_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      SHADOW_TILE_POOL_WGSL,
      SHADOW_COLOR_SAMPLE_WGSL,
      maskKeepWgsl(maskAlphaWgsl(true, SHADOW_TILE_POOL_WGSL), masks),
      maskUvWgsl(VIS_BINDINGS.normals),
      pagedShadowBindingsWgsl(1, pagedShadowSoftwareSpecs(native, merged, overdraw), layout),
      ...(native ? [] : [PAGED_SHADOW_PROJECTION_RECORD_WGSL, PAGED_SHADOW_RENDER_SOFTWARE_VIEWS_WGSL]),
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      ...(wpo.programs.length ? [wpoGraphWgsl(wpo)] : []),
    ],
  )
