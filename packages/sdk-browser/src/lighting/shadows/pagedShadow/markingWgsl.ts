/**
 * Page marking: the WGSL of the first passes of the page marking —
 * - the page table clear with its per-page dispatch setup;
 * - the page rect bounds init;
 * - the coarse page marking;
 * - the page marks from the pixels and its marking helpers (biased clipmap level, local mip
 *   level, page address, page receiver cover, directional and local marking), the clipmap level
 *   and local footprint, and the back-face tests against directional and local lights.
 *
 * The marks are storage-buffer writes (`pagedShadow*Store` / `pagedShadow*Or` from the binding builder); a texel
 * out of range is skipped by an explicit bounds test.
 *
 * Pixel inputs are the engine's own: depth, normals, surface flags, the deferred `View` and
 * `worldAt`, and the light grid
 * (`pixelCell`, `cellSlice`, `tileLights`).
 * What the engine's view uniform lacks (the +z-forward view-to-clip matrix, the depth-from-device-Z
 * coefficients, the origin shift, the view rect) comes in `PagedShadowMarkingParams` (`markingPass.ts`).
 */
import { PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS } from './constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_STRUCTS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from './pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from './projection/projectionDataWgsl.ts'
import { prefilteredDeps } from './prefilteredWgsl.ts'
import { pagedShadowLocalMipAt } from './trace/traceMapWgsl.ts'
import { pagedShadowReceiverPoint } from './trace/receiverPointWgsl.ts'
import { PAGED_SHADOW_UNIFORMS_WGSL } from './uniforms.ts'
import { pagedShadowBindingsWgsl, type PagedShadowBindingSpec } from './resources.ts'
import { VIEW_WGSL, WORLD_AT_WGSL } from '../../deferred/worldAtWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../direct/lightWgsl.ts'
import { localLightReaches } from '../../direct/lightReachWgsl.ts'
import { TILE_SLICE_WGSL, pixelCellWgsl } from '../../direct/lightingWgsl.ts'
import { SHADOW_SLICE_WGSL } from '../../direct/shadowSlice.ts'
import { pagedShadowSubsurfaceModel } from './subsurfaceModelWgsl.ts'
import { AS_IS_FLAG, SURFACE_MODEL_MASK } from '../../../materials/surface/surfaceModelWord.ts'
import { isFirstPerson } from '../../../materials/surface/surfaceModel.ts'
import type { PagedShadowLayout } from './layout.ts'
import { WATER_RECEIVER } from './waterReceiver.ts'
import type { PagedShadowInputType } from './inputType.ts'
import { hairTilePixel } from '../../../modules/hair/view/engine.ts'
import { HAIR_TILE_ALL, HAIR_TILE_LISTS } from '../../../modules/hair/visibility/engine.ts'
import { FLAT_INDEX_WGSL } from '../../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn, wgslVariants } from '../../../../../math/src/wgsl/decl.ts'
import { ceilDivWgsl } from '../../../../../math/src/wgsl/integer.ts'
import { perspectiveDivide } from '../../../../../math/src/wgsl/projection.ts'
import { ATLAS_MAP_WORDS } from '../classic/atlas/atlasPlan.ts'
import { FRONT_THIN_FLAG } from '../../reflections/frontLayer.ts'

/** The level below which a sun's marks never go: none (a first-person pixel's marks are clamped to
 *  `shadowFirstPersonRequestMinLevelClamp`). */
export const NO_MIN_LEVEL = -10000

/** The group side of the page marks from pixels pass. */
export const PAGED_SHADOW_MARK_PIXELS_GROUP_XY = 8
/** The group side of the per-page shaders. */
export const PAGED_SHADOW_PER_PAGE_GROUP_XY = 8

/**
 * The marking passes' own parameters (the page marks generation, coarse marking and page rect
 * bounds scalars) and the map view.
 * Offsets: 0 viewToClip, 64 depthFromDeviceZ, 80 originShiftHigh, 92 sunMapCount,
 * 96 originShiftLow, 108 rectsToClear, 112 viewRectMin, 120 viewSize, 128 shiftedEye, 140 isOrtho,
 * 144 viewForward, 156 surfaceReads (`MARKED_SURFACE_READS`), 160 pageDilation (the sun's, the local
 * lights'), 168 markStride, 176 cullBackfacing, 180 firstPersonBias (a negative one marks nothing for the
 * pixels of first-person objects), 184 firstPersonLevelClamp, 188 singleMaps (the maps of one page
 * claimed, at the ids from 0). shiftedEye to surfaceReads are read by the passes that mark a translucent
 * or water surface alone (`pagedShadowPixelPageMarkingWgsl` `front`, `water`): the receiver's push. The rest
 * the marking never varies is constants of the shader (`constants.ts`).
 */
export const PAGED_SHADOW_MARKING_PARAMS_WGSL = wgslBlock(
  'PAGED_SHADOW_MARKING_PARAMS_WGSL',
  [],
  `
struct PagedShadowMarkingParams{
 viewToClip:mat4x4f,
 depthFromDeviceZ:vec4f,
 originShiftHigh:vec3f,
 sunMapCount:u32,
 originShiftLow:vec3f,
 rectsToClear:u32,
 viewRectMin:vec2u,
 viewSize:vec2u,
 shiftedEye:vec3f,
 isOrtho:u32,
 viewForward:vec3f,
 surfaceReads:u32,
 pageDilation:vec2f,
 markStride:vec2u,
 cullBackfacing:u32,
 firstPersonBias:f32,
 firstPersonLevelClamp:i32,
 singleMaps:u32,
}
`,
)

/** What the translucent and water surfaces of the image read, a bit each in the parameters' `surfaceReads`: `frontSurface`, the front
 *  pass wrote every lit fragment's surface (a texel of none is an unlit one's, which reads no shadow); `frontLocals` and `waterLocals`, the
 *  layer's, the water's fragments read the local lights' shadows; `waterReceivers`, the water's depth pass wrote its receivers
 *  (`WATER_RECEIVER`). */
export const MARKED_SURFACE_READS = {
  frontSurface: 1,
  frontLocals: 2,
  waterLocals: 4,
  waterReceivers: 8,
} as const
// ---- Page table reset ------------------------------------------------------------------------

/** What a page table clear variant clears: one of the 2D tables, its mip count and sample stride. */
export type PagedShadowClearTarget = 'pageRequests' | 'pageTable' | 'pageMarks' | 'receiverCover'

/** The maps a clear walks: every map, or the suns' alone. */
type PagedShadowClearWalk = 'all' | 'directionalOnly'
/** The marking's clears, in the order they run: the page requests, the receiver cover, the page table
 *  and its flags. */
export type PagedShadowClearStep = 'requests' | 'receiver' | 'tables'

/** One clear of the marking: the maps it walks and the tables it clears there. */
export interface PagedShadowClearPlan {
  walk: PagedShadowClearWalk
  targets: PagedShadowClearTarget[]
}

/** The tables each clear of the marking clears, and the maps it walks: the request flags of every map; a
 *  receiver cover, by the maps it holds (`coverMode`: every map's, or the suns' alone, none for no
 *  cover); the page table and its flags of every map, in one walk. */
export function pagedShadowMarkingClears(
  layout: PagedShadowLayout,
): Record<PagedShadowClearStep, PagedShadowClearPlan> {
  return {
    requests: { walk: 'all', targets: ['pageRequests'] },
    receiver: {
      walk: layout.coverMode === 'suns' ? 'directionalOnly' : 'all',
      targets: layout.coverMode === 'none' ? [] : ['receiverCover'],
    },
    tables: { walk: 'all', targets: ['pageTable', 'pageMarks'] },
  }
}

/** The mips and sample stride of each table as the marking pass allocates it. */
function pagedShadowClearTargetShape(target: PagedShadowClearTarget, layout: PagedShadowLayout) {
  switch (target) {
    case 'pageMarks':
      return { numMips: layout.markMips, sampleStride: 1 }
    case 'receiverCover':
      return { numMips: layout.coverMips, sampleStride: 2 }
    default:
      return { numMips: 1, sampleStride: 1 }
  }
}

/** Bindings of the clear: 0 uniforms, 1 projection data, 2 per-page ids; 3 dispatch (dynamic), 4 dest. */
export const PAGED_SHADOW_CLEAR_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'projectionData', binding: 1 },
  { resource: 'perPageIds', binding: 2 },
]

/**
 * The per-page dispatch setup, through the module's `pagedShadowPerPageIds`, `pagedShadowPerPage`
 * (PagedShadowMapWalkParams) and `pagedShadowProjectionData`.
 */
export const PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL = wgslBlock(
  'PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL',
  [FLAT_INDEX_WGSL, PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_HANDLE_WGSL],
  `
/** \`gridWidth\`: a grouped bin's walk side and row pitch; 0 for a thread-per-id bin, which ranks itself (\`flatIndex\`). */
struct PagedShadowMapWalkParams{idStart:u32,idCount:u32,gridWidth:u32,threadPerId:u32,}
struct PagedShadowMapWalk{
 valid:bool,
 handle:PagedShadowHandle,
 walkStart:vec2u,
 walkStep:u32,
 firstMip:u32,
 endMip:u32,
}
fn pagedShadowMapWalkOf(dispatchThreadId:vec3u,numWorkgroups:vec3u)->PagedShadowMapWalk{
 var s:PagedShadowMapWalk;
 s.valid=false;
 s.handle=pagedShadowHandleInvalid();
 if(pagedShadowPerPage.threadPerId!=0u){
  s.walkStart=vec2u(0u);
  s.walkStep=1u;
  let threadIndex=flatIndex(dispatchThreadId,numWorkgroups,${PAGED_SHADOW_PER_PAGE_GROUP_XY}u);
  if(threadIndex>=pagedShadowPerPage.idCount){return s;}
  s.handle=pagedShadowHandleFromId(pagedShadowPerPageIds[pagedShadowPerPage.idStart+threadIndex]);
 }else{
  // A map's \`gridWidth\` threads a side, its rank \`z\` in a row of maps, rows of maps up \`y\`
  // past one dimension's groups (\`pagedShadowDispatchPerPageBin\`); a map past the bin's leaves.
  let mapIndex=dispatchThreadId.y/pagedShadowPerPage.gridWidth*numWorkgroups.z+dispatchThreadId.z;
  if(mapIndex>=pagedShadowPerPage.idCount){return s;}
  s.handle=pagedShadowHandleFromId(pagedShadowPerPageIds[pagedShadowPerPage.idStart+mapIndex]);
  s.walkStart=vec2u(dispatchThreadId.x,dispatchThreadId.y%pagedShadowPerPage.gridWidth);
  s.walkStep=pagedShadowPerPage.gridWidth;
 }
 s.valid=true;
 let pd=pagedShadowProjectionData[s.handle.id];
 s.firstMip=pd.finestMip;
 s.endMip=select(PAGED_SHADOW_MIPS,1u,pd.lightKind==LIGHT_KIND_DIRECTIONAL);
 return s;
}
fn pagedShadowPagesAcross(mipLevel:u32)->u32{return PAGED_SHADOW_LEVEL0_PAGES>>mipLevel;}
`,
)

/** The declarations and the walk's lines that clear `target`, the `n`-th of a clear. */
function pagedShadowClearTable(
  target: PagedShadowClearTarget,
  n: number,
  layout: PagedShadowLayout,
) {
  const { numMips, sampleStride } = pagedShadowClearTargetShape(target, layout)
  const size = target === 'receiverCover' ? 'pagedShadow.coverSize' : 'pagedShadow.pageTableSize'
  const mipOffset =
    target === 'pageMarks'
      ? 'pagedShadowMarkMipOffset(m)'
      : target === 'receiverCover'
        ? 'pagedShadowCoverMipOffset(m)'
        : '0u'
  const store = `pagedShadowClearStore${n}`
  const body =
    sampleStride === 2
      ? [
          `let a${n}=po.tableXY*2u;`,
          ...[0, 1].flatMap((y) => [0, 1].map((x) => `${store}(a${n}+vec2u(${x}u,${y}u),0u);`)),
        ]
      : [`${store}(po.tableXY,0u);`]
  for (let h = 1; h < numMips; h++)
    body.push(`pagedShadowClearMip${n}(${h}u,lo,page,${sampleStride}u,mipLevel);`)
  return {
    declarations: `@group(0) @binding(${4 + n}) var<storage,read_write> pagedShadowClearDest${n}:array<u32>;
/** Texel t of mip m of ${target}; a texel past the mip is dropped, as a storage texture drops it. */
fn ${store}(t:vec2u,m:u32){
 let dims=max(vec2u(1u),${size}>>vec2u(m));
 if(any(t>=dims)){return;}
 pagedShadowClearDest${n}[${mipOffset}+t.y*dims.x+t.x]=PAGED_SHADOW_CLEAR_VALUE;
}
/** Clears one mip of ${target}. */
fn pagedShadowClearMip${n}(pyramidLevel:u32,levelOffset:PagedShadowTableLevel,pageCoord:vec2u,sampleStrideLocal:u32,mipLevel:u32){
 let levelDim=pagedShadowPagesAtLevel(mipLevel+pyramidLevel)*sampleStrideLocal;
 let pyramidFirst=(levelOffset.firstCell*sampleStrideLocal)>>vec2u(pyramidLevel);
 if(all(pageCoord<vec2u(levelDim))){${store}(pyramidFirst+pageCoord,pyramidLevel);}
}`,
    body: body.map((line) => `    ${line}`).join('\n'),
  }
}

/**
 * The clears of several tables in one walk of each map's pages (`targets`, each its own `numMips`
 * and `sampleStride`): every table a texel of a page clears is cleared there, as one kernel a table
 * cleared it; the clear value is 0, the only value the marking pass clears with. Entry
 * `pagedShadowClearPageTables`, 8x8; binding 4 + n is the n-th target.
 */
export function pagedShadowResetPageTableWgsl(
  targets: readonly PagedShadowClearTarget[],
  layout: PagedShadowLayout,
) {
  const tables = targets.map((target, n) => pagedShadowClearTable(target, n, layout))
  return wgslProgram(
    `@group(0) @binding(3) var<uniform> pagedShadowPerPage:PagedShadowMapWalkParams;
const PAGED_SHADOW_CLEAR_VALUE:u32=0u;
${tables.map((t) => t.declarations).join('\n')}
@compute @workgroup_size(${PAGED_SHADOW_PER_PAGE_GROUP_XY},${PAGED_SHADOW_PER_PAGE_GROUP_XY}) fn pagedShadowClearPageTables(@builtin(global_invocation_id) dispatchThreadId:vec3u,@builtin(num_workgroups) numWorkgroups:vec3u){
 let setup=pagedShadowMapWalkOf(dispatchThreadId,numWorkgroups);
 if(!setup.valid){return;}
 for(var mipLevel=setup.firstMip;mipLevel<setup.endMip;mipLevel++){
  let lo=pagedShadowTableLevelOrigin(setup.handle,mipLevel);
  let loopEndXY=pagedShadowPagesAcross(mipLevel);
  for(var pageY=setup.walkStart.y;pageY<loopEndXY;pageY+=setup.walkStep){
   for(var pageX=setup.walkStart.x;pageX<loopEndXY;pageX+=setup.walkStep){
    let page=vec2u(pageX,pageY);
    let po=pagedShadowTableEntryAt(lo,mipLevel,page);
${tables.map((t) => t.body).join('\n')}
   }
  }
 }
}
`,
    [
      PAGED_SHADOW_UNIFORMS_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_CLEAR_SPECS, layout),
      PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
    ],
  )
}

// ---- Raster marks clear ----------------------------------------------------------------------

export const PAGED_SHADOW_CLEAR_RASTER_MARKS_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'rasterMarks', binding: 0, access: 'read_write' },
]

/** The raster marks (the pages' dirty flags and the deferred invalidations' count) cleared, entry
 *  `pagedShadowClearRasterMarks`, a thread a word of the buffer, 256 a group. */
export const pagedShadowClearRasterMarksWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    `@compute @workgroup_size(${256}) fn pagedShadowClearRasterMarks(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let index=flatIndex(id,n,256u);
 if(index<arrayLength(&pagedShadowRasterMarks)){pagedShadowRasterMarks[index]=0u;}
}
`,
    [pagedShadowBindingsWgsl(0, PAGED_SHADOW_CLEAR_RASTER_MARKS_SPECS, layout), FLAT_INDEX_WGSL],
  )

// ---- Page rect init --------------------------------------------------------------------------

export const PAGED_SHADOW_INIT_RECT_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'staleRects', binding: 1, access: 'read_write' },
  { resource: 'mappedRects', binding: 2, access: 'read_write' },
]

/** The id of the claimed map `k`, the maps of one page being the first `singleMaps` and the full maps those past them, from the end of the range reserved for the first (`PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS`). */
const PAGED_SHADOW_CLAIMED_MAP_ID_WGSL = wgslFn(
  'pagedShadowClaimedMapId',
  [],
  `fn pagedShadowClaimedMapId(k:u32,singleMaps:u32)->u32{return select(${PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS}u+k-singleMaps,k,k<singleMaps);}`,
)

/** The page rect bounds init, entry `pagedShadowInitPageRects`, 256 threads. Binding 4: params. */
export const pagedShadowPageRectInitWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    `@group(0) @binding(4) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
@compute @workgroup_size(${256}) fn pagedShadowInitPageRects(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let thread=flatIndex(id,n,256u);
 if(thread<pagedShadowMarking.rectsToClear){
  // Thread t: mip t % PAGED_SHADOW_MIPS of the claimed map t / PAGED_SHADOW_MIPS.
  let index=pagedShadowClaimedMapId(thread/PAGED_SHADOW_MIPS,pagedShadowMarking.singleMaps)*PAGED_SHADOW_MIPS+thread%PAGED_SHADOW_MIPS;
  let empty=vec4u(PAGED_SHADOW_LEVEL0_PAGES,PAGED_SHADOW_LEVEL0_PAGES,0u,0u);
  pagedShadowStaleRects[2u*index]=empty;
  pagedShadowStaleRects[2u*index+1u]=empty;
  pagedShadowMappedRects[index]=empty;
 }
}
`,
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_MARKING_PARAMS_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_INIT_RECT_SPECS, layout),
      FLAT_INDEX_WGSL,
      PAGED_SHADOW_CLAIMED_MAP_ID_WGSL,
    ],
  )

// ---- Marking helpers ----------------------------------------

/**
 * Requests a page, and fills its whole receiver cover, through the module's
 * `pagedShadowPageRequestsStore` and, for the full-page mask, `pagedShadowReceiverCoverStore`.
 */
const PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL = wgslBlock(
  'PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL',
  [PAGED_SHADOW_PAGE_ADDRESS_WGSL],
  `
fn pagedShadowRequestPage(entryCell:PagedShadowTableCell,flags:u32){
 let t=entryCell.tableXY;
 if(all(t<pagedShadow.pageTableSize)){pagedShadowPageRequestsStore(pagedShadowTableIndex(t),flags);}
}
`,
)
const PAGED_SHADOW_FILL_COVER_WGSL = wgslBlock(
  'PAGED_SHADOW_FILL_COVER_WGSL',
  [PAGED_SHADOW_PAGE_ADDRESS_WGSL],
  `
fn pagedShadowCoverStore0(t:vec2u,v:u32){if(pagedShadowCoverInBounds(t,0u)){pagedShadowReceiverCoverStore(pagedShadowCoverIndex(t,0u),v);}}
fn pagedShadowFillCover(entryCell:PagedShadowTableCell){
 let a=entryCell.tableXY*2u;
 pagedShadowCoverStore0(a+vec2u(0u,0u),0xFFFFu);
 pagedShadowCoverStore0(a+vec2u(1u,0u),0xFFFFu);
 pagedShadowCoverStore0(a+vec2u(0u,1u),0xFFFFu);
 pagedShadowCoverStore0(a+vec2u(1u,1u),0xFFFFu);
}
`,
)

// ---- Coarse marking --------------------------------------------------------------------------

export const PAGED_SHADOW_COARSE_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'projectionData', binding: 1 },
  { resource: 'pageRequests', binding: 2, access: 'read_write' },
  { resource: 'receiverCover', binding: 3, access: 'read_write' },
]

/** The flags a page marked from the view carries: wanted, fine unless `fine` is false (a coarse page),
 *  and with the prefiltered distant shadow the primary request (`PAGED_SHADOW_PAGE_PRIMARY`). */
export const markedPageFlagsText = (prefiltered: boolean, fine = true) =>
  `PAGED_SHADOW_PAGE_WANTED${fine ? '|PAGED_SHADOW_PAGE_FINE' : ''}${prefiltered ? '|PAGED_SHADOW_PAGE_PRIMARY' : ''}`

/** The coarse marking's binding and the head of its kernel: the claimed map and the flags it asks pages with. */
const coarseHeadText = (
  layout: PagedShadowLayout,
) => `@group(0) @binding(4) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
@compute @workgroup_size(${256}) fn pagedShadowMarkCoarse(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 // Thread k: claimed map k.
 let thread=flatIndex(id,n,256u);
 let mapId=pagedShadowClaimedMapId(thread,pagedShadowMarking.singleMaps);
 if(mapId>=pagedShadow.mapCount){return;}
 let handle=pagedShadowHandleFromId(mapId);
 let pd=pagedShadowProjectionOf(handle);
 // A coarse page is asked for without the fine bit.
 let flags=${markedPageFlagsText(layout.prefilteredDistant, false)};`

/** The coarse pages a map asks for: a sun's four around the clipmap origin, a local light's last mip. */
const COARSE_PAGES_TEXT = ` if(pd.lightUnseen){
  // An unseen light's map asks for no page.
 }else if(pd.lightKind==LIGHT_KIND_DIRECTIONAL){
  if(pd.coarseLevel){
   let originShifted=pd.clipmapOrigin;
   let mapUvz=pd.shiftedToMapUv*vec4f(originShifted,1.0);
   let mapTexelPos=mapUvz.xy*f32(pagedShadowTexelsAtLevel(0u));
   let pagePos=mapTexelPos*(1.0/f32(PAGED_SHADOW_PAGE_TEXELS));
   // Page addresses truncate: mark the 4 around. A signed page read as unsigned: negative addresses wrap.
   let pagesAround=vec4i(vec2i(floor(pagePos-0.5)),vec2i(ceil(pagePos-0.5)));
   let o0=pagedShadowTableEntryOf(handle,0u,bitcast<vec2u>(pagesAround.xy));
   let o1=pagedShadowTableEntryOf(handle,0u,bitcast<vec2u>(pagesAround.xw));
   let o2=pagedShadowTableEntryOf(handle,0u,bitcast<vec2u>(pagesAround.zy));
   let o3=pagedShadowTableEntryOf(handle,0u,bitcast<vec2u>(pagesAround.zw));
   pagedShadowRequestPage(o0,flags);
   pagedShadowRequestPage(o1,flags);
   pagedShadowRequestPage(o2,flags);
   pagedShadowRequestPage(o3,flags);
   if(pd.useCover){
    pagedShadowFillCover(o0);
    pagedShadowFillCover(o1);
    pagedShadowFillCover(o2);
    pagedShadowFillCover(o3);
   }
  }
 }else if(pd.coarseLevel||pd.distant){
  // A local map (a far receiver always finds one) asks for its last mip's page, unless the view
  // turns local coarse pages off (\`shadowMarkCoarsePagesLocal\` 0, no coarse flag in its record):
  // a distant light (one page, its last mip) always does.
  let entryCell=pagedShadowTableEntryOf(handle,PAGED_SHADOW_MIPS-1u,vec2u(0u,0u));
  pagedShadowRequestPage(entryCell,flags);
  if(pd.useCover){pagedShadowFillCover(entryCell);}
 }
}
`

/** The coarse page marking, entry `pagedShadowMarkCoarse`, 256 threads. Binding 4: params. */
export const pagedShadowCoarseMarkingWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(`${coarseHeadText(layout)}\n${COARSE_PAGES_TEXT}`, [
    ...prefilteredDeps(layout.prefilteredDistant),
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TABLE_ORIGIN_WGSL,
    PAGED_SHADOW_MARKING_PARAMS_WGSL,
    pagedShadowBindingsWgsl(0, PAGED_SHADOW_COARSE_SPECS, layout),
    PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
    PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_FILL_COVER_WGSL,
    FLAT_INDEX_WGSL,
    PAGED_SHADOW_CLAIMED_MAP_ID_WGSL,
  ])

// ---- Dense marking (the classic shadow maps) ----------------------------------------------------

/** The words of one dense entry (`pagedShadowMarkDense`): the sphere's centre and radius, the map, the mip and the kind. */
export const PAGED_SHADOW_DENSE_ENTRY_WORDS = 8
/** The kinds of a dense entry: the pages a sphere covers in a clipmap level's map, or every page of a mip of a map. */
const PAGED_SHADOW_DENSE_KIND = { sphere: 0, whole: 1 } as const
/** The threads that walk one entry's pages (a group of 64, this many over 64 groups across). */
export const PAGED_SHADOW_DENSE_GROUPS_ACROSS = 16
const PAGED_SHADOW_DENSE_THREADS = PAGED_SHADOW_DENSE_GROUPS_ACROSS * 64

/**
 * The dense marking, entry `pagedShadowMarkDense`, 64 threads, a row of groups an entry (`pagedShadowDense`, group 1 binding 0): for a classic shadow map
 * (`shadowVirtualEnable` off) every page it draws is asked for whatever the view marks — the pages of a clipmap level a sphere (a cascade's bounds) covers, or
 * every page of one mip of a map (a local light's) —, as the coarse marking asks its own, with the flags of a page marked from the view. Binding 4: params.
 */
export const pagedShadowDenseMarkingWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    `struct PagedShadowDenseEntry{centre:vec3f,radius:f32,mapId:u32,mip:u32,kind:u32,spare:u32,}
@group(1) @binding(0) var<storage,read> pagedShadowDense:array<PagedShadowDenseEntry>;
/** The atlas buffer: ${ATLAS_MAP_WORDS} words a map, the first four the union of the page rects its entries ask (the complement of the first page's x and y, the last page's x and y; zero where no entry asks), the rest the map's tile. */
@group(1) @binding(1) var<storage,read_write> pagedShadowAtlasRects:array<atomic<u32>>;
@group(0) @binding(4) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
@compute @workgroup_size(${64}) fn pagedShadowMarkDense(@builtin(global_invocation_id) id:vec3u){
 let entry=pagedShadowDense[id.y];
 let handle=pagedShadowHandleFromId(entry.mapId);
 let pd=pagedShadowProjectionOf(handle);
 if(pd.lightUnseen){return;}
 let flags=${markedPageFlagsText(layout.prefilteredDistant)};
 var origin=vec2i(0);
 var size=vec2i(1);
 var mip=entry.mip;
 if(entry.kind==${PAGED_SHADOW_DENSE_KIND.whole}u){
  size=vec2i(i32(max(1u,pagedShadowTexelsAtLevel(mip)>>PAGED_SHADOW_LOG2_PAGE)));
 }else{
  // The pages a sphere covers in the level's map: its centre's UV and the share of the map its radius spans along each axis.
  mip=0u;
  let toMapShift=pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowMarking.originShiftHigh,pagedShadowMarking.originShiftLow);
  let m=pd.shiftedToMapUv;
  let uv=(m*vec4f(entry.centre+toMapShift,1.0)).xy;
  let extent=entry.radius*vec2f(length(vec3f(m[0][0],m[1][0],m[2][0])),length(vec3f(m[0][1],m[1][1],m[2][1])));
  let pages=f32(PAGED_SHADOW_LEVEL0_PAGES);
  let low=vec2i(floor((uv-extent)*pages));
  let high=vec2i(floor((uv+extent)*pages));
  origin=max(low,vec2i(0));
  size=min(high,vec2i(i32(PAGED_SHADOW_LEVEL0_PAGES)-1))-origin+vec2i(1);
 }
 if(any(size<=vec2i(0))){return;}
 if(id.x==0u){
  let rect=entry.mapId*${ATLAS_MAP_WORDS}u;
  let last=origin+size-vec2i(1);
  atomicMax(&pagedShadowAtlasRects[rect],~u32(origin.x));
  atomicMax(&pagedShadowAtlasRects[rect+1u],~u32(origin.y));
  atomicMax(&pagedShadowAtlasRects[rect+2u],u32(last.x));
  atomicMax(&pagedShadowAtlasRects[rect+3u],u32(last.y));
 }
 let total=u32(size.x*size.y);
 for(var k=id.x;k<total;k+=${PAGED_SHADOW_DENSE_THREADS}u){
  let cell=pagedShadowTableEntryOf(handle,mip,vec2u(origin)+vec2u(k%u32(size.x),k/u32(size.x)));
  pagedShadowRequestPage(cell,flags);
  if(pd.useCover){pagedShadowFillCover(cell);}
 }
}
`,
    [
      ...prefilteredDeps(layout.prefilteredDistant),
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_MARKING_PARAMS_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_COARSE_SPECS, layout),
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_FILL_COVER_WGSL,
    ],
  )

// ---- Page marking from pixels ----------------------------------------------------------------

/** Group 0 of the pixel pass: the paged shadow map tables it reads and marks. */
export const PAGED_SHADOW_PIXELS_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'projectionData', binding: 1 },
  { resource: 'pageRequests', binding: 2, access: 'read_write' },
  { resource: 'receiverCover', binding: 3, access: 'atomic' },
]

/** `pagedShadowMarkedLevel`: the level the read starts at (`pagedShadowStartLevel`, then its map's bias: the first map's for every level
 *  of a clipmap or, `throttled`, that of the map the level falls in, `pagedShadowClipmapLevelBias`), and the pool's pressure over it: never
 *  finer than the read's start (`pagedShadowSampledLevel`). */
const markedLevelText = (throttled: boolean) =>
  `/** The biased clipmap level of a position, against the marking view's origin shift. */
fn pagedShadowMarkedLevel(base:PagedShadowProjectionData,shiftedPosition:vec3f,extraBias:f32)->i32{
 let start=pagedShadowStartLevel(pagedShadowDistanceSqToOrigin(base,shiftedPosition,pagedShadowMarking.originShiftHigh,pagedShadowMarking.originShiftLow),extraBias);
 return i32(floor(start+${throttled ? 'pagedShadowClipmapLevelBias(base,start)' : 'base.levelBias'}+pagedShadow.pressureBias));
}`

/** The mip level a local light's page is marked at, and the receiver cover's mark. */
const markingLevelText = `
/** The mip level a local light's page is marked at. */
fn pagedShadowMarkLocalMipLevel(pd:PagedShadowProjectionData,shiftedPosition:vec3f,sceneDepth:f32,extraBias:f32)->u32{
 let toMapShift=pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowMarking.originShiftHigh,pagedShadowMarking.originShiftLow);
 return pagedShadowLocalMipAt(pd,shiftedPosition+toMapShift,sceneDepth,pagedShadowMarking.viewToClip,vec2f(pagedShadowMarking.viewSize),extraBias);
}
/** Marks the receiver cover: one bit of the page's 8x8 cells, atomic OR. */
fn pagedShadowMarkCover(entryCell:PagedShadowTableCell,mapTexelAt:vec2u){
 let coverCell=(mapTexelAt>>vec2u(PAGED_SHADOW_LOG2_PAGE-PAGED_SHADOW_LOG2_COVER_CELLS))&vec2u(PAGED_SHADOW_COVER_CELL_MASK);
 let coverQuadrant=(mapTexelAt>>vec2u(PAGED_SHADOW_LOG2_PAGE-1u))&vec2u(1u);
 let t=entryCell.tableXY*2u+coverQuadrant;
 if(pagedShadowCoverInBounds(t,0u)){
  _=pagedShadowReceiverCoverOr(pagedShadowCoverIndex(t,0u),1u<<(coverCell.y*4u+coverCell.x));
 }
}`

/** The mark of the page of a position. */
const markingPageText = (
  prefiltered: boolean,
) => `/** Marks the page of a position. \`ortho\`, a literal at each call: a clipmap level's projection is
 *  orthographic, its w row (0, 0, 0, 1) gives w = 1 exactly for a finite point, and the divide
 *  that would return xyz as they are is left out (\`orthoW.test.ts\`). */
fn pagedShadowMarkPage(handle:PagedShadowHandle,mipLevel:u32,shiftedPosition:vec3f,hasMargin:bool,marginOffset:vec2f,ortho:bool){
 let pd=pagedShadowProjectionOf(handle);
 let toMapShift=pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowMarking.originShiftHigh,pagedShadowMarking.originShiftLow);
 let pointInMap=shiftedPosition+toMapShift;
 var mapUvz=pd.shiftedToMapUv*vec4f(pointInMap,1.0);
 if(!ortho){mapUvz=vec4f(perspectiveDivide(mapUvz),mapUvz.w);}
 // Overlap vs the shadow map space (the divided xyz against w).
 let inClip=mapUvz.w>0.0&&all(mapUvz.xyz<=vec3f(mapUvz.w))&&all(mapUvz.xyz>=vec3f(-mapUvz.w,-mapUvz.w,0.0));
 if(!inClip){return;}
 // A page marked from a pixel is fine: the fine casters draw into it.
 let flags=${markedPageFlagsText(prefiltered)};
 let lastTexel=pagedShadowTexelsAtLevel(mipLevel)-1u;
 let texelPos=mapUvz.xy*f32(pagedShadowTexelsAtLevel(mipLevel));
 let mapTexelAt=clamp(vec2u(texelPos),vec2u(0u),vec2u(lastTexel));
 let pageAddress=mapTexelAt>>vec2u(PAGED_SHADOW_LOG2_PAGE);
 let entryCell=pagedShadowTableEntryOf(handle,mipLevel,pageAddress);
 pagedShadowRequestPage(entryCell,flags);
 if(pd.useCover){pagedShadowMarkCover(entryCell,mapTexelAt);}
 // A zero dilation border gives a zero dilation offset.
 if(hasMargin){
  let lastPage=lastTexel>>PAGED_SHADOW_LOG2_PAGE;
  let pagePos=texelPos/f32(PAGED_SHADOW_PAGE_TEXELS);
  let marginPageA=clamp(vec2u(pagePos+marginOffset),vec2u(0u),vec2u(lastPage));
  let entryCell2=pagedShadowTableEntryOf(handle,mipLevel,marginPageA);
  if(pagedShadowTableCellPack(entryCell2)!=pagedShadowTableCellPack(entryCell)){pagedShadowRequestPage(entryCell2,flags);}
  let marginPageB=clamp(vec2u(pagePos-marginOffset),vec2u(0u),vec2u(lastPage));
  let entryCell3=pagedShadowTableEntryOf(handle,mipLevel,marginPageB);
  if(pagedShadowTableCellPack(entryCell3)!=pagedShadowTableCellPack(entryCell)){pagedShadowRequestPage(entryCell3,flags);}
 }
}`

/** The mark of a page in a sun's clipmap and for a local light. */
const markingLightsText = `/** Marks the page of a position in a sun's clipmap, \`extraBias\` levels beyond the map's own bias and
 *  no level below \`minLevel\`. The biased level is raised to the clipmap's
 *  first: a level below it marks the first anyway, and the first (0 or more) keeps the difference
 *  from overflowing where a point at the clipmap's origin gives a level of -infinity. */
fn pagedShadowMarkPageDirectional(handle:PagedShadowHandle,shiftedPosition:vec3f,hasMargin:bool,marginOffset:vec2f,extraBias:f32,minLevel:i32){
 let pd=pagedShadowProjectionOf(handle);
 let mapLevel=max(pd.mapLevel,max(minLevel,pagedShadowMarkedLevel(pd,shiftedPosition,extraBias)));
 let levelIndex=mapLevel-pd.mapLevel;
 if(levelIndex<pd.levelsLeft){
  pagedShadowMarkPage(pagedShadowHandleOffset(pd.handle,levelIndex),0u,shiftedPosition,hasMargin,marginOffset,true);
 }
}
/** Marks the page of a position for a local light: radialNotSpot = a point light (radial, not a spot). */
fn pagedShadowMarkPageLocal(lightShiftedPosition:vec3f,radialNotSpot:bool,handleIn:PagedShadowHandle,shiftedPosition:vec3f,sceneDepth:f32,hasMargin:bool,marginOffset:vec2f,extraBias:f32){
 var handle=handleIn;
 if(radialNotSpot){
  let toLightSq=lightShiftedPosition-shiftedPosition;
  handle=pagedShadowHandleOffset(handle,i32(pagedShadowCubeFace(-toLightSq)));
 }
 let mipLevel=pagedShadowMarkLocalMipLevel(pagedShadowProjectionOf(handle),shiftedPosition,sceneDepth,extraBias);
 pagedShadowMarkPage(handle,mipLevel,shiftedPosition,hasMargin,marginOffset,false);
}
`

const markingHelpersText = (prefiltered: boolean) =>
  `${markingLevelText}\n${markingPageText(prefiltered)}\n${markingLightsText}`

/**
 * The page marking and the projection helpers it calls, against the primary
 * view in `pagedShadowMarking`, through the module's `pagedShadowPageRequestsStore` and `pagedShadowReceiverCoverOr`.
 */
const pageMarkingBlock = (throttled: boolean) =>
  wgslVariants((prefiltered) =>
    wgslBlock(
      `PAGED_SHADOW_PAGE_MARKING${throttled ? '_THROTTLED' : ''}${prefiltered ? '_PREFILTERED' : ''}_WGSL`,
      [
        ...prefilteredDeps(prefiltered),
        PAGED_SHADOW_CONSTANTS_WGSL,
        perspectiveDivide,
        PAGED_SHADOW_HANDLE_WGSL,
        PAGED_SHADOW_PAGE_ADDRESS_WGSL,
        PAGED_SHADOW_TABLE_ORIGIN_WGSL,
        PAGED_SHADOW_STRUCTS_WGSL,
        PAGED_SHADOW_PROJECTION_DATA_WGSL,
        PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
        pagedShadowLocalMipAt,
        PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL,
      ],
      `
${markedLevelText(throttled)}${markingHelpersText(prefiltered)}`,
    ),
  )

const PAGED_SHADOW_PAGE_MARKING_WGSL = pageMarkingBlock(false)

/** The page marking when the compute throttle is on (`markedLevelText`). */
const PAGED_SHADOW_PAGE_MARKING_THROTTLED_WGSL = pageMarkingBlock(true)

/** The page marking block of a program, throttled or not, with the prefiltered distant shadow or
 *  without. */
export const pagedShadowPageMarkingBlock = (throttled: boolean, prefiltered = false) =>
  (throttled ? PAGED_SHADOW_PAGE_MARKING_THROTTLED_WGSL : PAGED_SHADOW_PAGE_MARKING_WGSL)(
    prefiltered,
  )

/** The bindings of the translucent front layer in group 1 of the pass that marks from it: its depth, its flags and its normals. */
export const PAGED_SHADOW_FRONT_BINDING = { depth: 9, flags: 11, normals: 12 } as const
/** The bindings of the water in group 1 of the pass that marks its surface: its depth and its receivers. */
export const PAGED_SHADOW_WATER_BINDING = { depth: 10, receivers: 13 } as const

/** The front layer as its front pass wrote it (`FrontLayer.views`): the opaque depth where no translucent surface lies in front. */
const FRONT_LAYER_WGSL = `@group(1) @binding(${PAGED_SHADOW_FRONT_BINDING.depth}) var frontDepth:texture_depth_2d;
@group(1) @binding(${PAGED_SHADOW_FRONT_BINDING.flags}) var frontFlags:texture_2d<u32>;
@group(1) @binding(${PAGED_SHADOW_FRONT_BINDING.normals}) var frontNormals:texture_2d<f32>;`
/** The scene's depth with the water drawn into it (`WaterTargets.waterDepth`), and the water's receivers beside it. */
const WATER_LAYER_WGSL = `@group(1) @binding(${PAGED_SHADOW_WATER_BINDING.depth}) var waterDepth:texture_depth_2d;
@group(1) @binding(${PAGED_SHADOW_WATER_BINDING.receivers}) var waterReceivers:texture_2d<f32>;`

/** What the marks of a surface in front of the opaque one share: the place its depth has at the pixel, the point a traced receiver
 *  there reads its maps at (`pagedShadowReceiverPoint`, the read's own), and the marks of a position in every sun's clipmap. */
const SURFACE_MARKS_WGSL = `
fn pagedShadowSurfaceAt(svPosition:vec2f,deviceZ:f32)->vec3f{
 return (worldAt(svPosition,deviceZ)+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
}
fn pagedShadowMarkedReceiver(shifted:vec3f,normal:vec3f)->vec3f{
 let ortho=pagedShadowMarking.isOrtho!=0u;
 return pagedShadowReceiverPoint(shifted,normal,pagedShadow.normalBias,pagedShadowMarking.shiftedEye,ortho,pagedShadowMarking.viewForward,select(pagedShadowMarking.viewToClip[0][0],1.0,ortho));
}
fn pagedShadowMarkSunsAt(position:vec3f,marginSide:vec2f,extraBias:f32){
 let hasMargin=pagedShadowMarking.pageDilation.x>0.0;
 let marginOffset=pagedShadowMarking.pageDilation.x*marginSide;
 for(var index=0u;index<pagedShadowMarking.sunMapCount;index++){
  pagedShadowMarkPageDirectional(pagedShadowHandleFromId(pagedShadowDirectionalLightIds[index]),position,hasMargin,marginOffset,extraBias,${NO_MIN_LEVEL});
 }
}`

/**
 * The marks of the nearest translucent surface in front of a pixel: where the front pass drew nearer than the opaque depth, the point
 * its fragment's trace reads its maps at — that depth's, pushed along the normal the fragment shades with, after its normal map, unless
 * the surface is thin —, with the depth of field's bias at its own depth, in every sun's clipmap and, where the layer reads them, the
 * local lights' maps. A texel with no surface is an unlit fragment's, which reads no shadow, but while the front pass's stand-in
 * stage draws, which writes none for a lit surface that does not reflect: its raw point is then marked.
 */
const FRONT_MARKING_WGSL = `
fn pagedShadowMarkTranslucent(coord:vec2i,svPosition:vec2f,deviceZ:f32,marginSide:vec2f){
 let frontZ=textureLoad(frontDepth,coord,0);
 if(frontZ==deviceZ){return;}
 let surface=textureLoad(frontFlags,coord,0).r;
 let written=(surface&${SURFACE_MODEL_MASK}u)>1u;
 if(!written&&(pagedShadowMarking.surfaceReads&${MARKED_SURFACE_READS.frontSurface}u)!=0u){return;}
 var position=pagedShadowSurfaceAt(svPosition,frontZ);
 if(written&&(surface&${FRONT_THIN_FLAG}u)==0u){position=pagedShadowMarkedReceiver(position,normalize(textureLoad(frontNormals,coord,0).xyz));}
 let depthHere=pagedShadowViewDepthOfDeviceZ(frontZ,pagedShadowMarking.depthFromDeviceZ);
 let extraBias=pagedShadowDofResolutionBias(depthHere);
 pagedShadowMarkSunsAt(position,marginSide,extraBias);
 if((pagedShadowMarking.surfaceReads&${MARKED_SURFACE_READS.frontLocals}u)!=0u){pagedShadowMarkLocalsAt(position,svPosition,frontZ,depthHere,marginSide,extraBias,vec3f(0.0),false);}
}`

/**
 * The marks of the water's surface: where the water drew over the pixel, its depth there differs from the scene's. Each kind of light is
 * marked at the point the water's fragment reads it at: traced (`WATER_RECEIVER`), the point pushed along its shading normal, after its
 * normal map, with the depth of field's bias; else the raw point its one sample reads, with none.
 */
const WATER_MARKING_WGSL = `
fn pagedShadowMarkWater(coord:vec2i,svPosition:vec2f,deviceZ:f32,marginSide:vec2f){
 let waterZ=textureLoad(waterDepth,coord,0);
 if(waterZ==deviceZ){return;}
 let shifted=pagedShadowSurfaceAt(svPosition,waterZ);
 let depthHere=pagedShadowViewDepthOfDeviceZ(waterZ,pagedShadowMarking.depthFromDeviceZ);
 var traces=0u;
 var pushed=shifted;
 if((pagedShadowMarking.surfaceReads&${MARKED_SURFACE_READS.waterReceivers}u)!=0u){
  let receiver=textureLoad(waterReceivers,coord,0);
  traces=u32(receiver.w);
  pushed=pagedShadowMarkedReceiver(shifted,normalize(receiver.xyz));
 }
 let tracedBias=pagedShadowDofResolutionBias(depthHere);
 let suns=(traces&${WATER_RECEIVER.tracesSuns}u)!=0u;
 pagedShadowMarkSunsAt(select(shifted,pushed,suns),marginSide,select(0.0,tracedBias,suns));
 if((pagedShadowMarking.surfaceReads&${MARKED_SURFACE_READS.waterLocals}u)!=0u){
  let locals=(traces&${WATER_RECEIVER.tracesLocals}u)!=0u;
  pagedShadowMarkLocalsAt(select(shifted,pushed,locals),svPosition,waterZ,depthHere,marginSide,select(0.0,tracedBias,locals),vec3f(0.0),false);
 }
}`

/** The pass's calls of them, before a pixel that is not lit leaves: it marks the surfaces in front
 *  of it all the same. */
const marksBeforeLit = (front: boolean, water: boolean) =>
  `${front ? ' pagedShadowMarkTranslucent(coord,svPosition,deviceZ,marginSide);\n' : ''}${
    water ? ' pagedShadowMarkWater(coord,svPosition,deviceZ,marginSide);\n' : ''
  } if(!lit){return;}
`

/** The surfaces' bindings of the pixel pass's group 1, past the depth: the normals and the flags. */
const SURFACE_BINDINGS_WGSL = `@group(1) @binding(1) var normalRough:texture_2d<f32>;
@group(1) @binding(2) var flags:texture_2d<u32>;`

/** The bindings of the strands' pixel pass in group 1 beside the lights', the depth of the nearest
 *  strand at 0 (`pagedShadowPixelPageMarkingWgsl`), the tiles' counts and list after the parameters. */
export const PAGED_SHADOW_STRANDS_MARKING_BINDING = { hairDepth: 0, counts: 9, tiles: 10 } as const
const STRANDS_BINDINGS_WGSL = `@group(1) @binding(${PAGED_SHADOW_STRANDS_MARKING_BINDING.counts}) var<uniform> hairTileCounts:vec4u;
@group(1) @binding(${PAGED_SHADOW_STRANDS_MARKING_BINDING.tiles}) var<storage,read> hairTiles:array<u32>;`
if (HAIR_TILE_LISTS > 4 || HAIR_TILE_ALL !== 0)
  throw new Error(
    'the strands’ marking reads the tiles’ counts as one vec4u, the list of all of them from 0',
  )

/** The surfaces' pixel of a lane: a group a tile of the strided view, the deferred buffers read. */
const surfacePixelWgsl = (front: boolean, water: boolean) => `
 // A group a tile of the strided view, row after row of \`tilesX\`: its rank read back as the tile.
 let side=${PAGED_SHADOW_MARK_PIXELS_GROUP_XY}u;
 let tilesX=ceilDiv(ceilDiv(pagedShadowMarking.viewSize.x,pagedShadowMarking.markStride.x),side);
 let tile=flatIndex(group,n,1u);
 let stridedPixel=(vec2u(tile%tilesX,tile/tilesX)*side+lane.xy)*pagedShadowMarking.markStride;
 let pixelPos=pagedShadowMarking.viewRectMin+stridedPixel;
 if(any(pixelPos>=pagedShadowMarking.viewRectMin+pagedShadowMarking.viewSize)){return;}
 let coord=vec2i(pixelPos);
 // The input is the deferred buffers: the depth, the normal and the flags are read, then the pixel is
 // valid when lit: no surface (0/1) and unlit / as-is surfaces are left out
 // format leaves its unlit pixels out (the sky dome among them); backface culling is off for
 // subsurface surfaces.
 let surfaceFlags=textureLoad(flags,coord,0).r;
 let surfaceModel=surfaceFlags&${SURFACE_MODEL_MASK}u;
 let deviceZ=textureLoad(depth,coord,0);
 let worldNormal=normalize(textureLoad(normalRough,coord,0).xyz);
 ${
   front || water
     ? `let lit=surfaceModel>1u&&surfaceModel!=${AS_IS_FLAG}u;`
     : `if(surfaceModel<=1u||surfaceModel==${AS_IS_FLAG}u){return;}`
 }`

/** The strands' pixel of a lane: a group a tile of the list of all the tiles with strands, a lane a
 *  pixel of it, the pixels the stride picks (the view's pixels at whole multiples of it, wherever their
 *  tile lies) at the depth of the nearest strand; a pixel no strand holds (0) is not valid. */
const STRANDS_PIXEL_WGSL = `
 // A group a tile of the list of all the tiles with strands; its lanes the tile's pixels on the stride.
 let rank=flatIndex(group,n,1u);
 if(rank>=hairTileCounts[${HAIR_TILE_ALL}]){return;}
 let tile=hairTiles[rank];
 let local=hairTilePixel(tile,lane.xy);
 if(any(local>=pagedShadowMarking.viewSize)){return;}
 if(any(local%pagedShadowMarking.markStride!=vec2u(0u))){return;}
 let pixelPos=pagedShadowMarking.viewRectMin+local;
 let coord=vec2i(pixelPos);
 // The input is the depth of the nearest strand of the pixel's samples: one where a strand is.
 let deviceZ=textureLoad(hairDepth,coord,0).x;
 if(!(deviceZ>0.0)){return;}`

const pixelMarkingHead = (
  front: boolean,
  water: boolean,
  strands: boolean,
  locals: boolean,
) => /* wgsl */ `${strands ? STRANDS_BINDINGS_WGSL : SURFACE_BINDINGS_WGSL}
@group(1) @binding(3) var<uniform> view:View;
@group(1) @binding(4) var<storage,read> directLights:DirectLights;
@group(1) @binding(5) var<storage,read> tileLights:array<u32>;
@group(1) @binding(6) var<storage,read> pagedShadowLightIds:array<i32>;
@group(1) @binding(7) var<storage,read> pagedShadowDirectionalLightIds:array<u32>;
@group(1) @binding(8) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
${front ? FRONT_LAYER_WGSL : ''}
${water ? WATER_LAYER_WGSL : ''}
/** The engine's light \`light\`'s position, translated, as the loop reads it. */
fn pagedShadowLightShiftedPosition(light:DirectLight)->vec3f{
 return (light.positionRange.xyz+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
}
${locals || front || water ? markLocalsText(strands) : ''}
${front || water ? SURFACE_MARKS_WGSL : ''}
${front ? FRONT_MARKING_WGSL : ''}
${water ? WATER_MARKING_WGSL : ''}
@compute @workgroup_size(${PAGED_SHADOW_MARK_PIXELS_GROUP_XY},${PAGED_SHADOW_MARK_PIXELS_GROUP_XY}) fn pagedShadowMarkPagesFromPixels(
 @builtin(local_invocation_index) groupIndex:u32,
 @builtin(local_invocation_id) lane:vec3u,
 @builtin(workgroup_id) group:vec3u,
 @builtin(num_workgroups) n:vec3u){${strands ? STRANDS_PIXEL_WGSL : surfacePixelWgsl(front, water)}
 let sceneDepth=pagedShadowViewDepthOfDeviceZ(deviceZ,pagedShadowMarking.depthFromDeviceZ);
 // Position: the fragment position = pixel + 0.5, shifted from the view's own reconstruction.
 let svPosition=vec2f(pixelPos)+0.5;
 let world=worldAt(svPosition,deviceZ);
 let shiftedPosition=(world+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
 // Dither pattern for page dilation: one diagonal, by the group index.
 let marginSide=vec2f(select(-1.0,1.0,(groupIndex&1u)!=0u),select(-1.0,1.0,(groupIndex&2u)!=0u));`

const pixelMarkingDirectional = (front: boolean, water: boolean, strands: boolean) => /* wgsl */ `
${front || water ? marksBeforeLit(front, water) : ''}${strands ? '' : ' let backfaceCull=!pagedShadowSubsurfaceModel(surfaceFlags)&&pagedShadowMarking.cullBackfacing!=0u;\n'} // Where the depth of field blurs the image the maps are asked at a lower resolution.
 let localExtraBias=pagedShadowDofResolutionBias(sceneDepth);
 // The pixels of first-person objects are not self-shadowing and very near the camera: their request is
 // coarser, and never finer than a level (\`shadowFirstPersonPixelRequestBias\`,
 // \`shadowFirstPersonRequestMinLevelClamp\`). They still receive the environment's shadow.
 let firstPersonPixel=${strands ? 'false' : 'isFirstPerson(surfaceFlags)'};
 let marksFirstPerson=pagedShadowMarking.firstPersonBias>=0.0;
 let primaryExtraBias=localExtraBias+select(0.0,pagedShadowMarking.firstPersonBias,firstPersonPixel);
 let primaryMinLevel=select(${NO_MIN_LEVEL},pagedShadowMarking.firstPersonLevelClamp,firstPersonPixel);
 // Directional lights.
 {
  let hasMargin=pagedShadowMarking.pageDilation.x>0.0;
  let marginOffset=pagedShadowMarking.pageDilation.x*marginSide;
  for(var index=0u;index<pagedShadowMarking.sunMapCount;index++){
   let handle=pagedShadowHandleFromId(pagedShadowDirectionalLightIds[index]);
   let pd=pagedShadowProjectionOf(handle);
   var facesSun=true;
${strands ? '' : '   if(backfaceCull&&pagedShadowFacesAwayFromSun(worldNormal,pd.lightDirection,pd.emitterSize)){facesSun=false;}\n'}   // A first-person pixel is not shadowed by a first-person clipmap, and asks none when its bias is negative.
   if(firstPersonPixel&&(pd.firstPerson||!marksFirstPerson)){facesSun=false;}
   if(facesSun){pagedShadowMarkPageDirectional(handle,shiftedPosition,hasMargin,marginOffset,primaryExtraBias,primaryMinLevel);}
  }
 }`

/** The marks of a position in the maps of the local lights that reach it, over the shadowed lights of the light grid's cell (the pruned
 *  grid) at the pixel `svPosition` and the depth `deviceZ`: the opaque pixels', the strands', the translucent layer's and the water's
 *  one walk. With `backfaceCull`, a light the normal faces away from is left out (never a strand's). */
const markLocalsText = (strands: boolean) => /* wgsl */ `
fn pagedShadowMarkLocalsAt(shiftedPosition:vec3f,svPosition:vec2f,deviceZ:f32,sceneDepth:f32,marginSide:vec2f,extraBias:f32${strands ? '' : ',worldNormal:vec3f,backfaceCull:bool'}){
 let hasMargin=pagedShadowMarking.pageDilation.y>0.0;
 let marginOffset=pagedShadowMarking.pageDilation.y*marginSide;
 // The pruned list of the cell (\`pagedShadowPruneLightGrid\`, read as the engine's): the shadowed lights, those with a map of one page last; a pixel without a grid walks every light.
 let slice=cellSlice(pixelCell(svPosition-vec2f(pagedShadowMarking.viewRectMin),deviceZ));
 for(var index=0u;index<slice.y;index++){
  let lightIndex=listedLight(slice,index);
  // The simple lights follow the scene's in rank and hold no shadow map: none is marked, and a walk of every light ends at the first.
  if(lightIndex>=directLights.count){if(slice.x==TILE_NO_SLICE){break;}continue;}
  let light=directLights.items[lightIndex];
  // A distant light's page is marked by the coarse marking: those come last and end the walk.
  if(shadowSliceDistant(i32(light.params.y))){if(slice.x==TILE_NO_SLICE){continue;}break;}
  let handle=pagedShadowHandleFromId(bitcast<u32>(pagedShadowLightIds[lightIndex]));
  if(!pagedShadowHandleIsValid(handle)){continue;}
  if(isSun(light)){continue;}
  let lightShiftedPosition=pagedShadowLightShiftedPosition(light);
  let d=lightShiftedPosition-shiftedPosition;
  let rect=isRect(light);
  if(!localLightReaches(d,light.positionRange.w,light.directionCone.w,light.directionCone.xyz,rect)){continue;}
${
  strands
    ? ''
    : `  // The source radius: a point/spot's emitter radius, a rect's half width.
  let sourceRadius=select(light.shape.x,length(light.shape.xyz),rect);
  if(backfaceCull&&pagedShadowFacesAwayFromLocal(d,worldNormal,sourceRadius)){continue;}
`
}  pagedShadowMarkPageLocal(lightShiftedPosition,!isSpot(light),handle,shiftedPosition,sceneDepth,hasMargin,marginOffset,extraBias);
 }
}`

/** The local lights' marks of the pass's own pixel: the pixels of first-person objects where their bias is negative walk none. */
const pixelMarkingLocal = (strands: boolean) => /* wgsl */ `
 if(!firstPersonPixel||marksFirstPerson){
  pagedShadowMarkLocalsAt(shiftedPosition,svPosition,deviceZ,sceneDepth,marginSide,localExtraBias${strands ? '' : ',worldNormal,backfaceCull'});
 }
}`

/**
 * The page marks from pixels, entry `pagedShadowMarkPagesFromPixels`, 8x8, input
 * type GBuffer. Group 0: `PAGED_SHADOW_PIXELS_SPECS`. Group 1: 0 depth, 1 normalRough, 2 surface flags,
 * 3 the engine's deferred `View`, 4 directLights, 5 tileLights (the light grid pruned to the shadowed lights, `pagedShadowPruneLightGrid`), 6 per-light paged shadow map id (i32, -1 none,
 * indexed like `directLights.items`: the light's paged shadow map id), 7 directional paged shadow map ids, 8 `PagedShadowMarkingParams`.
 *
 * `front`, the project switch `shadowTranslucentQuality` above 0 and this image's front pass drawn before
 * the marking: the pass also marks the pages of the nearest translucent surface over the pixel
 * (`FRONT_MARKING_WGSL`), read in the layer's depth, flags and normals (`PAGED_SHADOW_FRONT_BINDING`). `water`,
 * an image whose thin water drew a depth before the marking: it also marks the water's surface
 * (`WATER_MARKING_WGSL`), read in the scene's depth with the water drawn into it and in the water's
 * receivers (`PAGED_SHADOW_WATER_BINDING`). Both in the suns' clipmaps and, where those surfaces read them
 * (`MARKED_SURFACE_READS`), the local lights' maps. A pixel that is not lit marks those surfaces alone. Without
 * them the program has neither the binding nor the code. `throttled`, the compute throttle is on this
 * frame: a sun's clipmap level takes the bias of its own map (`markedLevelText`).
 *
 * `input` `strands` (`inputType.ts`): the same marks over the strands' pixels
 * — a group a tile of the list of all the tiles with strands (an indirect dispatch over it), a lane a
 * pixel of it on the stride, valid where the depth of the nearest strand is (binding 0,
 * `PAGED_SHADOW_STRANDS_MARKING_BINDING`, the tiles' counts at 9, a uniform, and their list at 10) —, a strand
 * spared the back-face cull and the first-person rules, and reading no surface. Neither the front layer
 * nor the water is marked from them. The pixels are the tile's own.
 *
 * `locals` false leaves the pixels' own local lights' marks out: the pages of their maps are then marked from the sampled lighting's samples alone
 * (`lightSampling/pagedShadowSampleMarkingWgsl.ts`).
 */
export const pagedShadowPixelPageMarkingWgsl = (
  layout: PagedShadowLayout,
  front = false,
  water = false,
  throttled = false,
  input: PagedShadowInputType = 'gbuffer',
  locals = true,
) => {
  const strands = input === 'strands'
  return wgslProgram(
    `${strands ? '@group(1) @binding(0) var hairDepth:texture_2d<f32>;' : '@group(1) @binding(0) var depth:texture_depth_2d;'}
${pixelMarkingHead(front, water, strands, locals)}${pixelMarkingDirectional(front, water, strands)}${locals ? pixelMarkingLocal(strands) : '\n}'}
`,
    [
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_MARKING_PARAMS_WGSL,
      VIEW_WGSL,
      ...(strands ? [hairTilePixel] : [isFirstPerson]),
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_PIXELS_SPECS, layout),
      DIRECT_LIGHT_WGSL,
      localLightReaches,
      ...(strands ? [] : [pagedShadowSubsurfaceModel]),
      TILE_SLICE_WGSL,
      pixelCellWgsl(),
      SHADOW_SLICE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      pagedShadowPageMarkingBlock(throttled, layout.prefilteredDistant),
      WORLD_AT_WGSL,
      FLAT_INDEX_WGSL,
      ceilDivWgsl,
      ...(front || water ? [pagedShadowReceiverPoint] : []),
    ],
  )
}
