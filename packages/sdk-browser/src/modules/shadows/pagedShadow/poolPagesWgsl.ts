import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
/**
 * Pool page management kernels.
 *
 * Each kernel is a complete WGSL module built for one `PagedShadowLayout`: group 0 holds the paged shadow map resources
 * (binding specs exported with the kernel, built by `pagedShadowBindingsWgsl`), group 1 the loose shader
 * parameters (`PagedShadowPmParams`, one dynamic-offset slot per dispatch variant), group 2 the per-page
 * dispatcher (`perPageDispatch.ts`) for the per-page kernels.
 *
 * Invariants of the kernels (WebGPU has no wave operations and at most 256 threads per group):
 * - The free pages are the available list of the pool's page lists (`freePagesWgsl.ts`): the pages
 *   at the end of last frame's order, then the empty pages. The grant's pop uses one atomic per
 *   thread, so the pages a grant takes are the list's end whatever the thread order; only which
 *   request takes which varies.
 * - The indirect args of the 16-tiles-per-page kernels are (16, pages, 1), not (16·pages, 1, 1), so
 *   2·PoolPages·16 groups never exceed maxComputeWorkgroupsPerDimension (65535). The kernel
 *   rebuilds the 1D group index as wid.y·16 + wid.x: the same tiles, the same pixels.
 * - Stats only when the module is built with `stats: true` (the stats permutation): one more storage
 *   buffer, the eighth of the page grant (its dispatcher's ids included).
 */
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_COUNT_CLEARED,
  PAGED_SHADOW_COUNT_CLEARED_UNCACHED,
  PAGED_SHADOW_COUNT_DYNAMIC_KEPT,
  PAGED_SHADOW_COUNT_EMPTY_PAGES,
  PAGED_SHADOW_COUNT_GRANTED,
  PAGED_SHADOW_COUNT_WANTED,
  PAGED_SHADOW_COUNT_STATIC_KEPT,
  PAGED_SHADOW_COUNT_WPO_CONSIDERED,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_READ_WGSL } from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  PAGED_SHADOW_PREFILTERED_WGSL,
  prefilteredDeps,
} from '../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import { PAGED_SHADOW_LAYER_PAGE_WGSL } from '../../../lighting/shadows/pagedShadow/layerPageWgsl.ts'
import {
  type PagedShadowBindingSpec,
  pagedShadowBindingsWgsl,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import { pagedShadowPerPageDispatchWgsl } from './perPageDispatch.ts'
import {
  PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
  PAGED_SHADOW_PER_PAGE_GROUP_XY,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { PAGED_SHADOW_FREE_PAGES_WGSL, PAGED_SHADOW_PAGE_LISTS_WGSL } from './freePagesWgsl.ts'
import { PAGED_SHADOW_EDGE_BOUNDS_WGSL } from '../../../lighting/shadows/pagedShadow/edgeBoundsWgsl.ts'
import { PAGED_SHADOW_CLEAR_ARGS_EMPTY } from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { type WgslDecl, wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'

/** Bind group indices of every page management kernel. */
export const PAGED_SHADOW_PM_GROUP_RESOURCES = 0
export const PAGED_SHADOW_PM_GROUP_PARAMS = 1
export const PAGED_SHADOW_PM_GROUP_PER_PAGE = 2
/** Byte size of `PagedShadowPmParams`; its slots lie the device's `uniformStride` apart. */
export const PAGED_SHADOW_PM_PARAMS_BYTES = 28

/**
 * Loose parameters of the pool page kernels (update, address remap, ...): the next-map entries
 * this frame holds, whether last frame's pages are kept, whether a free page is taken by the age of
 * its last request (`shadowCacheAllocateViaLru`) and whether a page is cleared whole whatever it
 * holds (`shadowForceFullPageClears`) and whether the invalidations the pages carry are skipped
 * (`shadowCacheDebugSkipDynamicPageInvalidation`) (offsets 0, 4, 8, 12 and 16), and the page lists an
 * append copies from and to (`appendFrom`, `appendTo`, offsets 20 and 24: the slot of each append).
 */
const PAGED_SHADOW_PM_PARAMS_WGSL = wgslBlock(
  'PAGED_SHADOW_PM_PARAMS_WGSL',
  [],
  `
struct PagedShadowPmParams{
 nextMapCount:u32,
 hasPrevFrame:u32,
 lruAllocation:u32,
 fullClears:u32,
 skipDynamicInvalidation:u32,
 appendFrom:u32,
 appendTo:u32,
}
@group(${PAGED_SHADOW_PM_GROUP_PARAMS}) @binding(0) var<uniform> pagedShadowPm:PagedShadowPmParams;
`,
)

interface PagedShadowPmKernelOptions {
  /** Compile the statistics counters into the kernels (needs `res.stats` bound; one more storage buffer). */
  stats?: boolean
}

/** One compute kernel: its WGSL module, entry point and group-0 bindings. */
export interface PagedShadowPmKernel {
  label: string
  entryPoint: string
  specs: PagedShadowBindingSpec[]
  /** Uses group 2 (per-page dispatcher). */
  perPage: boolean
  code: string
}

/**
 * Assembles a module: the group-0 bindings of `specs`, params, optional per-page setup, optional
 * stats, then `body`, which lists the declarations its text uses.
 */
function pagedShadowPmModule(
  layout: PagedShadowLayout,
  specs: PagedShadowBindingSpec[],
  body: WgslDecl,
  options: { perPage?: boolean; stats?: boolean } = {},
) {
  const statsSpec = specs.find((s) => s.resource === 'stats')
  return wgslProgram(
    options.stats !== undefined
      ? statsSpec
        ? 'fn pagedShadowCount(i:u32){atomicAdd(&pagedShadowStats[i],1u);}'
        : 'fn pagedShadowCount(i:u32){}'
      : '',
    [
      pagedShadowBindingsWgsl(PAGED_SHADOW_PM_GROUP_RESOURCES, specs, layout),
      PAGED_SHADOW_PM_PARAMS_WGSL,
      ...(options.perPage ? [pagedShadowPerPageDispatchWgsl(PAGED_SHADOW_PM_GROUP_PER_PAGE)] : []),
      body,
    ],
  )
}

/** Kernel `label`: its entry point (`pagedShadow${label}` unless `options.entryPoint`), its group-0 `specs`
 *  and the module of `body` (`pagedShadowPmModule`), dispatched per page when `options.perPage`. */
export const pagedShadowPmKernel = (
  layout: PagedShadowLayout,
  label: string,
  specs: PagedShadowBindingSpec[],
  body: WgslDecl,
  options: { perPage?: boolean; stats?: boolean; entryPoint?: string } = {},
): PagedShadowPmKernel => ({
  label,
  entryPoint: options.entryPoint ?? `pagedShadow${label}`,
  specs,
  perPage: !!options.perPage,
  code: pagedShadowPmModule(layout, specs, body, options),
})

/** The bindings the kernels over the pool's pages start with: the uniforms and the pool's page information. */
const POOL_HEAD_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'poolPageInfo', binding: 1, access: 'read_write' },
]

/** Appends the stats binding at `binding` when enabled. */
function withStats(
  specs: PagedShadowBindingSpec[],
  stats: boolean | undefined,
  binding: number,
): PagedShadowBindingSpec[] {
  return stats ? [...specs, { resource: 'stats', binding, access: 'atomic' }] : specs
}

const STAT_WGSL = wgslBlock(
  'STAT_WGSL',
  [],
  `
${wgslConsts({
  PAGED_SHADOW_COUNT_WANTED,
  PAGED_SHADOW_COUNT_STATIC_KEPT,
  PAGED_SHADOW_COUNT_DYNAMIC_KEPT,
  PAGED_SHADOW_COUNT_CLEARED,
  PAGED_SHADOW_COUNT_GRANTED,
  PAGED_SHADOW_COUNT_EMPTY_PAGES,
  PAGED_SHADOW_COUNT_WPO_CONSIDERED,
  PAGED_SHADOW_COUNT_CLEARED_UNCACHED,
})}
`,
)

/** What the carry binds. */
const CARRY_SPECS: PagedShadowBindingSpec[] = [
  ...POOL_HEAD_SPECS,
  { resource: 'nextMaps', binding: 2 },
  { resource: 'pageRequests', binding: 3, prev: true },
  // The previous frame's records: where its tables lay (`pagedShadowTableLevelOrigin`).
  { resource: 'projectionData', binding: 4, prev: true, name: 'pagedShadowProjectionData' },
]

/** Moves last frame's pool pages to this frame's map ids and page addresses, before the marking pass;
 *  without a previous frame (`pagedShadowPm.hasPrevFrame`) every page is emptied. */
function carryPages(layout: PagedShadowLayout): PagedShadowPmKernel {
  const body = wgslBlock(
    'carryPages',
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
    ],
    `
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowCarryPages(@builtin(global_invocation_id) index:vec3u){
 if(index.x>=pagedShadow.poolPages){return;}
 let poolIndex=index.x;
 if(pagedShadowPm.hasPrevFrame==0u){
  pagedShadowPoolPageInfo[poolIndex].flags=0u;
  return;
 }
 let prevInfo=pagedShadowPoolPageInfo[poolIndex];
 var prevEntry=pagedShadowTableCellUnpack(0u);
 var keepsPage=false;
 if(prevInfo.flags!=0u){
  // Only a map id the next-map table holds this frame is followed.
  let prevHandle=pagedShadowHandleFromId(prevInfo.mapId);
  if(pagedShadowHandleIsValid(prevHandle)&&prevHandle.id<pagedShadowPm.nextMapCount){
   prevEntry=pagedShadowTableEntryOf(prevHandle,prevInfo.mipLevel,prevInfo.pageAddress);
   let nextMaps=pagedShadowNextMaps[prevHandle.id];
   if((nextMaps.flags&PAGED_SHADOW_NEXT_KEEPS_PAGES)!=0u){
    let handle=pagedShadowHandleFromId(u32(nextMaps.nextMapId));
    // A clipmap level's pages shift as its centre snaps; any other map's stay.
    let movedPage=vec2i(prevInfo.pageAddress)+nextMaps.pageShift;
    if(pagedShadowPageInRange(movedPage,prevInfo.mipLevel)){
     pagedShadowPoolPageInfo[poolIndex].mapId=handle.id;
     pagedShadowPoolPageInfo[poolIndex].pageAddress=vec2u(movedPage);
     keepsPage=true;
    }
   }
  }
 }
 if(keepsPage){
  // The stale bits the invalidation set on last frame's requests join the page's words, the finer
  // level come in with them, on a page that waits for one alone: marked as drawn, or told as staled.
  let prevRequest=pagedShadowPrevPageRequestsLoad(pagedShadowTableIndex(prevEntry.tableXY));
  let awaited=select(0u,PAGED_SHADOW_META_FINER,((prevInfo.flags|prevRequest)&PAGED_SHADOW_META_DEFERRED)!=0u);
  let staleBits=prevRequest&(PAGED_SHADOW_META_ANY_STALE|awaited);
  if(staleBits!=0u){
   pagedShadowPoolPageInfo[poolIndex].flags=prevInfo.flags|staleBits;
  }
 }else{
  pagedShadowPoolPageInfo[poolIndex].flags=0u;
 }
}
`,
  )
  return pagedShadowPmKernel(layout, 'CarryPages', CARRY_SPECS, body)
}

/** The bits of a page's request that a held page is compared in and keeps: the fine bit, and with the
 *  prefiltered distant shadow the auxiliary ones too (`PAGED_SHADOW_PAGE_AUX_MASK`). */
const requestMaskOf = (prefiltered: boolean) =>
  prefiltered ? 'PAGED_SHADOW_PAGE_AUX_MASK' : 'PAGED_SHADOW_PAGE_FINE'

/** The keep rule's invalidations: what a requested page holds of them, as the marks it is drawn
 *  with. */
const keepInvalidationText = (requestMask: string) => /* wgsl */ `
const PM_REQUEST_MASK:u32=${requestMask};
/** A page whose dynamic invalidations are held: one of a map of one page (a distant light's), which
 *  takes none (its pages are refreshed in turn), or a coarse page of a map whose coarse pages keep
 *  their dynamic layer, drawn again for its static layer alone, both layers then. */
fn pmSkipDynamic(prevMeta:u32,requestFine:u32,projection:PagedShadowProjectionData)->bool{
 let staticStale=(prevMeta&PAGED_SHADOW_META_STATIC_STALE)!=0u&&!projection.distant;
 let keepDynamic=requestFine==0u&&projection.coarseDynamicCached;
 return projection.distant||(keepDynamic&&!staticStale);
}
fn pmKeepInvalidated(prevMeta:u32,requestFine:u32,projection:PagedShadowProjectionData)->u32{
 let staticStale=(prevMeta&PAGED_SHADOW_META_STATIC_STALE)!=0u&&!projection.distant;
 // The debug switch skips the whole block: the invalidations the page holds are not applied.
 let skipInvalidation=pagedShadowPm.skipDynamicInvalidation!=0u;
 let dynamicHeld=pmSkipDynamic(prevMeta,requestFine,projection)||skipInvalidation;
 var marks=PAGED_SHADOW_PAGE_WANTED;
 if(!skipInvalidation&&staticStale){
  marks|=PAGED_SHADOW_PAGE_ANY_STALE;
 }else if(!dynamicHeld&&(prevMeta&PAGED_SHADOW_META_DYNAMIC_STALE)!=0u){
  marks|=PAGED_SHADOW_PAGE_DYNAMIC_STALE;
 }
 // A page a cluster was drawn into for want of its finer level waits until that level comes in: it
 // is then drawn again, both layers, within the frame's budget; over it, it tries again. A coarse page
 // that keeps its dynamic layer is drawn again as for a static change: what it shows stands still. One drawn
 // again whole all the same — staled, or asked fine where it was coarse — takes none of the budget.
 let drawnWhole=(marks&PAGED_SHADOW_PAGE_STATIC_STALE)!=0u||requestFine!=(prevMeta&PM_REQUEST_MASK);
 if((prevMeta&PAGED_SHADOW_META_FINER)!=0u&&!skipInvalidation&&!projection.distant&&!drawnWhole){
  if(pagedShadow.deferredBudget<0||(pagedShadow.deferredBudget>0&&atomicAdd(&pagedShadowRasterMarks[pagedShadow.poolPages*PAGED_SHADOW_DIRTY_SLICES],1u)<u32(pagedShadow.deferredBudget))){
   marks|=PAGED_SHADOW_PAGE_ANY_STALE;
  }
 }
 // A page drawn for the covered receivers alone may miss a caster: its dynamic layer is
 // drawn again each frame, but for a page whose dynamic invalidations are held.
 if(!dynamicHeld&&projection.useCover){
  marks|=PAGED_SHADOW_PAGE_DYNAMIC_STALE;
 }
 return marks;
}
`

/** The keep rule for a page this frame wants: stamped, listed as requested, its marks and words
 *  settled. */
const keepRequestedText = /* wgsl */ `
fn pmKeepRequested(poolIndex:u32,prevMeta:u32,requestWord:u32,at:vec2u,projection:PagedShadowProjectionData)->u32{
 let entryIndex=pagedShadowTableIndex(at);
 let requestFine=requestWord&PM_REQUEST_MASK;
 var nextMarks=pmKeepInvalidated(prevMeta,requestFine,projection);
 // Requested: stamped wanted now, out of the LRU list and into the requested one.
 pagedShadowCount(PAGED_SHADOW_COUNT_WANTED);
 pmPush(PM_LIST_REQUESTED,poolIndex);
 pagedShadowPoolPageInfo[poolIndex].lastWantedStamp=pagedShadow.frameStamp;
 // A page asked fine where it was held coarse, or the reverse, is drawn again whole.
 if(requestFine!=(prevMeta&PM_REQUEST_MASK)){
  nextMarks|=PAGED_SHADOW_PAGE_STATIC_STALE|PAGED_SHADOW_PAGE_DYNAMIC_STALE;
 }
 if((nextMarks&PAGED_SHADOW_PAGE_STATIC_STALE)==0u){pagedShadowCount(PAGED_SHADOW_COUNT_STATIC_KEPT);}
 if((nextMarks&PAGED_SHADOW_PAGE_DYNAMIC_STALE)==0u){pagedShadowCount(PAGED_SHADOW_COUNT_DYNAMIC_KEPT);}
 nextMarks|=requestFine;
 let viewBits=select(0u,PAGED_SHADOW_META_VIEW_UNCACHED,projection.uncached);
 // The cleared bits carry over.
 // A page the layers asked is told so, for the images that hold it (layerMarks/heldPagesWgsl.ts).
 var nextMeta=nextMarks|viewBits|(prevMeta&PAGED_SHADOW_META_ANY_CLEARED)|(requestWord&PAGED_SHADOW_PAGE_LAYER);
 // A page whose static layer is not drawn now still holds the coarser level it waits to replace.
 nextMeta|=select(prevMeta&(PAGED_SHADOW_META_DEFERRED|PAGED_SHADOW_META_FINER),0u,(nextMarks&PAGED_SHADOW_PAGE_STATIC_STALE)!=0u);
 let drawsNow=(nextMarks&PAGED_SHADOW_PAGE_ANY_STALE)!=0u;
 // A page an offset is allowed on, cached whole: its dynamic layer is marked stale so that the raster's cull considers it (an
 // offset that starts to move invalidates it), but it is neither cleared nor drawn: its entry is not drawable and its words say
 // nothing is stale.
 if(!pmSkipDynamic(prevMeta,requestFine,projection)&&(prevMeta&PAGED_SHADOW_META_FORCE_CACHED)!=0u){
  nextMarks|=PAGED_SHADOW_PAGE_DYNAMIC_STALE;
  pagedShadowCount(PAGED_SHADOW_COUNT_WPO_CONSIDERED);
 }
 // The page's entry (cleared again where a new map takes the page).
 pagedShadowPageTableStore(entryIndex,pagedShadowPackTableEntry(pagedShadowPoolPageOf(poolIndex),drawsNow));
 pagedShadowPageMarksStore(pagedShadowPageMarkIndex(at,0u),nextMarks);
 return nextMeta;
}
`

/** The keep rule of one page and the kernel over the order of the pages: a page not asked keeps its
 *  words, or is emptied past its age. */
const keepPageText = /* wgsl */ `
/** A page not drawn this frame keeps its words, stale bits included, marked unseen. */
fn pmKeepUnseen(prevMeta:u32,at:vec2u)->u32{
 // Wanted, fine as it was drawn: the invalidation finds it — a fine caster's box too —, so a
 // caster that moves while nobody asks the page is not missed when it is asked again at the
 // same detail and served from the cache; the raster does not draw it.
 pagedShadowPageMarksStore(pagedShadowPageMarkIndex(at,0u),PAGED_SHADOW_PAGE_WANTED|(prevMeta&PAGED_SHADOW_PAGE_FINE));
 return (prevMeta&~PAGED_SHADOW_PAGE_LAYER)|PAGED_SHADOW_META_UNSEEN;
}
/** The words page \`poolIndex\` is left with, and whether this frame asked it (1): no word when it is
 *  empty or unwanted past its age. */
fn pmKeepPage(poolIndex:u32)->vec2u{
 let prevInfo=pagedShadowPoolPageInfo[poolIndex];
 if(prevInfo.flags==0u){return vec2u(0u,0u);}
 let handle=pagedShadowHandleFromId(prevInfo.mapId);
 // Whether this frame's marking asked for the page again.
 let at=pagedShadowTableEntryOf(handle,prevInfo.mipLevel,prevInfo.pageAddress).tableXY;
 let requestWord=pagedShadowPageRequestsLoad(pagedShadowTableIndex(at));
 let wantedNow=requestWord!=0u;
 let wantedAge=i32(pagedShadow.frameStamp-prevInfo.lastWantedStamp);
 // A page of an unseen light stays whatever its age, until another map takes it.
 let projection=pagedShadowProjectionOf(handle);
 if(!(wantedNow||projection.lightUnseen||wantedAge<=i32(pagedShadow.pageKeepFrames))){return vec2u(0u,0u);}
 // The page keeps its map id and address: the slot already holds them.
 if(!wantedNow||projection.lightUnseen){return vec2u(pmKeepUnseen(prevInfo.flags,at),0u);}
 return vec2u(pmKeepRequested(poolIndex,prevInfo.flags,requestWord,at,projection),1u);
}
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowKeepPages(@builtin(global_invocation_id) index:vec3u){
 if(index.x>=pagedShadow.poolPages){return;}
 // The page of this entry of last frame's order (the requested list), or the pool's own without one.
 // That order is whole only if every pass of the lists ran last frame (its count is the pool's):
 // a partial one would give a page to two entries, so the frame starts again from the pool's own order,
 // every page emptied, as the first frame does.
 let listIndex=index.x;
 var poolIndex=listIndex;
 var prevFrame=pagedShadowPm.hasPrevFrame!=0u;
 if(prevFrame&&pagedShadowPm.lruAllocation!=0u){
  prevFrame=pagedShadowPrevFreePages[pmListAt(PM_LIST_REQUESTED,pagedShadow.poolPages)]==pagedShadow.poolPages;
  if(prevFrame){poolIndex=pagedShadowPrevFreePages[pmListAt(PM_LIST_REQUESTED,listIndex)];}
 }
 var kept=vec2u(0u,0u);
 if(prevFrame){kept=pmKeepPage(poolIndex);}
 var removed=kept.y!=0u;
 // A page left with no word is empty: it leaves the LRU list for the empty one, which joins the
 // available pages at their end, taken first.
 if(kept.x==0u){
  pagedShadowCount(PAGED_SHADOW_COUNT_EMPTY_PAGES);
  pmPush(PM_LIST_EMPTY,poolIndex);
  removed=true;
 }
 pagedShadowPoolPageInfo[poolIndex].flags=kept.x;
 // The LRU list in its order, what left it marked.
 pmListSet(PM_LIST_LRU,listIndex,select(poolIndex,PM_NONE,removed));
}
`

/** The keep rule, a thread an entry of last frame's order of the pool's pages (the pool's own
 *  without `lruAllocation`): a page this frame wants keeps its words, is stamped wanted now and goes
 *  to the requested list; one unwanted for `shadowCacheMaxPageAgeSinceLastRequest`, its light seen,
 *  is emptied and goes to the empty list; any other keeps its cached words and its place in the LRU
 *  list (`freePagesWgsl.ts`). */
function keepPages(layout: PagedShadowLayout, o: PagedShadowPmKernelOptions): PagedShadowPmKernel {
  const specs = withStats(
    [
      ...POOL_HEAD_SPECS,
      { resource: 'pageRequests', binding: 2 },
      { resource: 'pageTable', binding: 3, access: 'read_write' },
      { resource: 'pageMarks', binding: 4, access: 'read_write' },
      { resource: 'projectionData', binding: 5 },
      // The deferred invalidations' count of the frame, after the raster marks' slices.
      { resource: 'rasterMarks', binding: 6, access: 'atomic' },
      // The page lists this frame builds, and last frame's requested list: its order.
      { resource: 'freePages', binding: 7, access: 'atomic' },
      { resource: 'freePages', binding: 8, prev: true },
    ],
    o.stats,
    9,
  )
  const requestMask = requestMaskOf(layout.prefilteredDistant)
  const body = wgslBlock(
    'keepPages',
    [
      PAGED_SHADOW_LAYER_PAGE_WGSL,
      STAT_WGSL,
      PAGED_SHADOW_FREE_PAGES_WGSL,
      ...prefilteredDeps(layout.prefilteredDistant),
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
    ],
    `
${keepInvalidationText(requestMask)}${keepRequestedText}${keepPageText}
`,
  )
  return pagedShadowPmKernel(layout, 'KeepPages', specs, body, { stats: !!o.stats })
}

/** The page lists' passes (`freePagesWgsl.ts`), one module, a kernel each entry: the lists reset
 *  before the keep rule, the LRU list packed after it, and the append of one list to another (the
 *  empty pages, then the available ones at the frame's end), a copy and its counts. */
function pageLists(layout: PagedShadowLayout) {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'freePages', binding: 1, access: 'atomic' },
  ]
  const kernel = (label: string) =>
    pagedShadowPmKernel(layout, label, specs, PAGED_SHADOW_PAGE_LISTS_WGSL)
  return {
    initPageLists: kernel('InitPageLists'),
    packAvailable: kernel('PackAvailable'),
    appendCopy: kernel('AppendCopy'),
    appendCounts: kernel('AppendCounts'),
  }
}

const grantPageText = (
  requestMask: string,
  packEntry: string,
) => /* wgsl */ `fn pmGrantPage(handle:PagedShadowHandle,entryAt:PagedShadowTableCell,mipLevel:u32,pageAddress:vec2u){
 let entryIndex=pagedShadowTableIndex(entryAt.tableXY);
 let flagsIndex=pagedShadowPageMarkIndex(entryAt.tableXY,0u);
 let requestWord=pagedShadowPageRequestsLoad(entryIndex);
 if(requestWord==0u){return;}
 // A page already mapped needs no other.
 let pageMarks=pagedShadowPageMarksLoad(flagsIndex)&PAGED_SHADOW_PAGE_MARK_MASK;
 if(pageMarks!=0u){return;}
 pagedShadowCount(PAGED_SHADOW_COUNT_WANTED);
 // The available list's end: an empty page first, then the one left unrequested longest.
 let poolIndex=pmPop(PM_LIST_AVAILABLE);
 if(poolIndex<0i){
  // No free page: the request stays unmapped.
  return;
 }
 pagedShadowCount(PAGED_SHADOW_COUNT_GRANTED);
 let poolSlot=u32(poolIndex);
 pmPush(PM_LIST_REQUESTED,poolSlot);
 let poolPageXY=pagedShadowPoolPageOf(poolSlot);
 // The map that held this pool page loses its entry first.
 let prevInfo=pagedShadowPoolPageInfo[poolSlot];
 if((prevInfo.flags&PAGED_SHADOW_PAGE_WANTED)!=0u){
  let prevOffset=pagedShadowTableEntryOf(pagedShadowHandleFromId(prevInfo.mapId),prevInfo.mipLevel,prevInfo.pageAddress);
  pagedShadowPageTableStore(pagedShadowTableIndex(prevOffset.tableXY),0u);
  pagedShadowPageMarksStore(pagedShadowPageMarkIndex(prevOffset.tableXY,0u),0u);
 }
 let requestFine=requestWord&${requestMask};
 let flags=PAGED_SHADOW_PAGE_WANTED|PAGED_SHADOW_PAGE_DYNAMIC_STALE|PAGED_SHADOW_PAGE_STATIC_STALE|requestFine;
 // A new page is drawn whole.
 pagedShadowPageTableStore(entryIndex,${packEntry});
 pagedShadowPageMarksStore(flagsIndex,flags);
 let projection=pagedShadowProjectionOf(handle);
 let viewBits=select(0u,PAGED_SHADOW_META_VIEW_UNCACHED,projection.uncached);
 // A reused page keeps none of its cleared bits.
 pagedShadowPoolPageInfo[poolSlot].flags=flags|viewBits|(requestWord&PAGED_SHADOW_PAGE_LAYER);
 pagedShadowPoolPageInfo[poolSlot].lastWantedStamp=pagedShadow.frameStamp;
 pagedShadowPoolPageInfo[poolSlot].mapId=handle.id;
 pagedShadowPoolPageInfo[poolSlot].mipLevel=mipLevel;
 pagedShadowPoolPageInfo[poolSlot].pageAddress=pageAddress;
}`

const grantKernelText = () => /* wgsl */ `
@compute @workgroup_size(${PAGED_SHADOW_PER_PAGE_GROUP_XY},${PAGED_SHADOW_PER_PAGE_GROUP_XY})
fn pagedShadowGrantPages(@builtin(global_invocation_id) dispatchThreadId:vec3u,@builtin(num_workgroups) numWorkgroups:vec3u){
 let setup=pagedShadowMapWalkOf(dispatchThreadId,numWorkgroups);
 if(!setup.valid){return;}
 for(var mipLevel=setup.firstMip;mipLevel<setup.endMip;mipLevel++){
  let loopEnd=pagedShadowPagesAcross(mipLevel);
  for(var pageY=setup.walkStart.y;pageY<loopEnd;pageY+=setup.walkStep){
   for(var pageX=setup.walkStart.x;pageX<loopEnd;pageX+=setup.walkStep){
    let entryCell=pagedShadowTableEntryOf(setup.handle,mipLevel,vec2u(pageX,pageY));
    pmGrantPage(setup.handle,entryCell,mipLevel,vec2u(pageX,pageY));
   }
  }
 }
}`

/** Maps the newly requested pages onto available pool pages, driven by the per-page dispatcher. */
function grantPages(layout: PagedShadowLayout, o: PagedShadowPmKernelOptions): PagedShadowPmKernel {
  const specs = withStats(
    [
      ...POOL_HEAD_SPECS,
      { resource: 'freePages', binding: 2, access: 'atomic' },
      { resource: 'pageRequests', binding: 3 },
      { resource: 'pageTable', binding: 4, access: 'read_write' },
      { resource: 'pageMarks', binding: 5, access: 'read_write' },
      { resource: 'projectionData', binding: 6 },
    ],
    o.stats,
    7,
  )
  const requestMask = requestMaskOf(layout.prefilteredDistant)
  // The page asked by a finer level's page is the secondary request's.
  const packEntry = layout.prefilteredDistant
    ? 'pagedShadowPackSecondaryTableEntry(poolPageXY,(requestFine&PAGED_SHADOW_PAGE_SECONDARY)!=0u)'
    : 'pagedShadowPackTableEntry(poolPageXY,true)'
  const body = wgslBlock(
    'grantPages',
    [
      PAGED_SHADOW_LAYER_PAGE_WGSL,
      STAT_WGSL,
      ...prefilteredDeps(layout.prefilteredDistant),
      PAGED_SHADOW_FREE_PAGES_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
    ],
    `
${grantPageText(requestMask, packEntry)}${grantKernelText()}
`,
  )
  return pagedShadowPmKernel(layout, 'GrantPages', specs, body, { perPage: true, stats: !!o.stats })
}

/** Sets the clears' indirect arguments to their empty form (`PAGED_SHADOW_CLEAR_ARGS_EMPTY`), before the kernel
 *  that lists the pages to clear adds to them. */
function resetClearArgs(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [{ resource: 'clearArgs', binding: 0, access: 'atomic' }]
  const body = wgslBlock(
    'resetClearArgs',
    [],
    `
@compute @workgroup_size(1)
fn pagedShadowResetClearArgs(){
${PAGED_SHADOW_CLEAR_ARGS_EMPTY.map((word, k) => ` atomicStore(&pagedShadowClearArgs[${k}],${word}u);`).join('\n')}
}
`,
  )
  return pagedShadowPmKernel(layout, 'ResetClearArgs', specs, body)
}

/** Lists the pages to clear. Args (16, pages, 1): see header. */
function listClears(layout: PagedShadowLayout, o: PagedShadowPmKernelOptions): PagedShadowPmKernel {
  const specs = withStats(
    [
      ...POOL_HEAD_SPECS,
      { resource: 'clearArgs', binding: 2, access: 'atomic' },
      { resource: 'pagesToClear', binding: 3, access: 'read_write' },
    ],
    o.stats,
    4,
  )
  const body = wgslBlock(
    'listClears',
    [STAT_WGSL, PAGED_SHADOW_CONSTANTS_WGSL],
    `
/** Emits one page slot per call (16 tile groups each). */
fn pmListClear(poolIndex:u32){
 let slot=atomicAdd(&pagedShadowClearArgs[1],1u);
 pagedShadowPagesToClearStore(slot,poolIndex);
}
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowListClears(@builtin(global_invocation_id) id:vec3u){
 let poolIndex=id.x;
 if(poolIndex>=pagedShadow.poolPages){return;}
 let pageInfo=pagedShadowPoolPageInfo[poolIndex];
 let unreferenced=(pageInfo.flags&PAGED_SHADOW_META_UNSEEN)!=0u;
 let fullyCached=(pageInfo.flags&PAGED_SHADOW_PAGE_ANY_STALE)==0u;
 let forceCached=(pageInfo.flags&PAGED_SHADOW_META_FORCE_CACHED)!=0u;
 if((pageInfo.flags&PAGED_SHADOW_PAGE_WANTED)==0u){
  // No map holds the page.
 }else if(unreferenced||fullyCached||forceCached){
  // Kept whole, or its light unseen, or cached whole though an offset is allowed on it: the page is
  // left as it is.
 }else{
  var clearedFlags=0u;
  // Its static layer, unless cleared already and full clears are off.
  if((pageInfo.flags&PAGED_SHADOW_PAGE_STATIC_STALE)!=0u&&(pageInfo.flags&PAGED_SHADOW_META_VIEW_UNCACHED)==0u){
   if(pagedShadowPm.fullClears!=0u||(pageInfo.flags&PAGED_SHADOW_META_STATIC_CLEARED)==0u){
    pmListClear(poolIndex+pagedShadow.poolPages);
    pagedShadowCount(PAGED_SHADOW_COUNT_CLEARED);
    clearedFlags|=PAGED_SHADOW_META_STATIC_CLEARED|PAGED_SHADOW_META_STATIC_DRAWN;
   }
  }
  // Its dynamic layer, unless cleared already; always when the static one was (its copy is stale).
  // A page of a map drawn uncached, its static layer never cleared, is counted apart.
  if(pagedShadowPm.fullClears!=0u||(pageInfo.flags&PAGED_SHADOW_META_DYNAMIC_CLEARED)==0u||clearedFlags!=0u){
   pmListClear(poolIndex);
   pagedShadowCount(select(PAGED_SHADOW_COUNT_CLEARED,PAGED_SHADOW_COUNT_CLEARED_UNCACHED,(pageInfo.flags&PAGED_SHADOW_META_VIEW_UNCACHED)!=0u));
   clearedFlags|=PAGED_SHADOW_META_DYNAMIC_CLEARED|PAGED_SHADOW_META_DYNAMIC_DRAWN;
  }
  pagedShadowPoolPageInfo[poolIndex].flags=pageInfo.flags|clearedFlags;
 }
}
`,
  )
  return pagedShadowPmKernel(layout, 'ListClears', specs, body, { stats: !!o.stats })
}

/** Tile setup of the 16-tiles-per-page kernels (16x16 threads, 32x32 texels per tile): the clears
 *  and the occlusion pyramid's build (`occlusion/occlusionWgsl.ts`). */
export const TILE_WGSL = wgslBlock(
  'TILE_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL],
  `
const PM_TILE_LANES:u32=16u;
const PM_LOG2_TILE:u32=5u;
const PM_LOG2_TILES_ACROSS:u32=PAGED_SHADOW_LOG2_PAGE-PM_LOG2_TILE;
const PM_LOG2_TILES:u32=2u*PM_LOG2_TILES_ACROSS;
const PM_TILES:u32=1u<<PM_LOG2_TILES;
const PM_TILES_ACROSS_MASK:u32=(1u<<PM_LOG2_TILES_ACROSS)-1u;
const PM_TILES_MASK:u32=(1u<<PM_LOG2_TILES)-1u;
/** The 1D group index of a (16, pages, 1) dispatch. */
fn pmGroupIndex(wid:vec3u)->u32{return wid.y*PM_TILES+wid.x;}
struct PmTile{poolPageIndex:u32,poolSlice:u32,poolPage:vec2u,tileOrigin:vec2u,}
/** The tile setup of a listed page: entries >= poolPages address the static slice. */
fn pmTileOf(groupIndex:u32,listedPage:u32)->PmTile{
 var r:PmTile;
 let tileIndex=groupIndex&PM_TILES_MASK;
 r.tileOrigin=vec2u(tileIndex&PM_TILES_ACROSS_MASK,tileIndex>>PM_LOG2_TILES_ACROSS)<<vec2u(PM_LOG2_TILE);
 r.poolPageIndex=listedPage;
 r.poolSlice=0u;
 if(r.poolPageIndex>=pagedShadow.poolPages){
  r.poolPageIndex-=pagedShadow.poolPages;
  r.poolSlice=1u;
 }
 r.poolPage=pagedShadowPoolPageOf(r.poolPageIndex);
 return r;
}
fn pmTileOffset(s:PmTile)->vec2u{return (s.poolPage<<vec2u(PAGED_SHADOW_LOG2_PAGE))+s.tileOrigin;}
`,
)

/** Clears or initialises the listed pages, one tile per group. */
function clearPages(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'poolPageInfo', binding: 1 },
    { resource: 'pagesToClear', binding: 2 },
    { resource: 'pagePool', binding: 3, access: 'read_write' },
  ]
  const body = wgslBlock(
    'clearPages',
    [TILE_WGSL, PAGED_SHADOW_CONSTANTS_WGSL],
    `
@compute @workgroup_size(16,16)
fn pagedShadowClearPages(@builtin(local_invocation_id) tileThreadId:vec3u,@builtin(workgroup_id) wid:vec3u){
 let groupIndex=pmGroupIndex(wid);
 let setup=pmTileOf(groupIndex,pagedShadowPagesToClearLoad(groupIndex>>PM_LOG2_TILES));
 let pageInfo=pagedShadowPoolPageInfo[setup.poolPageIndex];
 let firstTexel=pmTileOffset(setup)+tileThreadId.xy;
 let slice=setup.poolSlice;
 let staticCached=(pageInfo.flags&PAGED_SHADOW_PAGE_STATIC_STALE)==0u;
 let stride=PM_TILE_LANES;
 var o=array<vec2u,4>(vec2u(0u,0u),vec2u(stride,0u),vec2u(0u,stride),vec2u(stride,stride));
 if(staticCached&&(pageInfo.flags&PAGED_SHADOW_META_VIEW_UNCACHED)==0u){
  // Initialize from the static page (slice + 1: the static slice follows the dynamic one).
  for(var k=0u;k<4u;k++){pagedShadowPoolStore(firstTexel+o[k],slice,pagedShadowPoolLoad(firstTexel+o[k],slice+1u));}
 }else{
  for(var k=0u;k<4u;k++){pagedShadowPoolStore(firstTexel+o[k],slice,0u);}
 }
}
`,
  )
  return pagedShadowPmKernel(layout, 'ClearPages', specs, body)
}

/** The pages the prefiltered distant shadow filters, listed as the pages to merge are: a page held and
 *  seen, asked by a finer level's page (`PAGED_SHADOW_PAGE_SECONDARY`), of a map that holds the prefiltered
 *  shadow. Each goes in the separable passes' list (a thread group a row of it, `PAGED_SHADOW_FILTER_ARGS_SEPARABLE`),
 *  in the merge down's (`PAGED_SHADOW_FILTER_ARGS_MERGE`) and in the border's count (`PAGED_SHADOW_FILTER_ARGS_BORDER`). */
const SELECT_FILTERABLE = {
  specs: [
    { resource: 'filterableArgs', binding: 4, access: 'atomic' },
    { resource: 'filterablePages', binding: 5, access: 'read_write' },
  ] as PagedShadowBindingSpec[],
  deps: [
    PAGED_SHADOW_PREFILTERED_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  ],
  text: /* wgsl */ `
 if((flags&PAGED_SHADOW_PAGE_WANTED)!=0u&&(flags&PAGED_SHADOW_META_UNSEEN)==0u&&(flags&PAGED_SHADOW_PAGE_SECONDARY)!=0u){
  if(pagedShadowMapPrefiltered(pagedShadowProjectionOf(pagedShadowHandleFromId(pagedShadowPoolPageInfo[poolIndex].mapId)))){
   let separableAt=atomicAdd(&pagedShadowFilterableArgs[PAGED_SHADOW_FILTER_ARGS_SEPARABLE*PAGED_SHADOW_FILTER_ARGS_SET_WORDS+1u],1u);
   pagedShadowFilterablePagesStore(PAGED_SHADOW_FILTER_LIST_SEPARABLE*pagedShadow.poolPages+separableAt,poolIndex);
   let mergeAt=atomicAdd(&pagedShadowFilterableArgs[PAGED_SHADOW_FILTER_ARGS_MERGE*PAGED_SHADOW_FILTER_ARGS_SET_WORDS+1u],1u);
   pagedShadowFilterablePagesStore(PAGED_SHADOW_FILTER_LIST_FILTERABLE*pagedShadow.poolPages+mergeAt,poolIndex);
   atomicAdd(&pagedShadowFilterableArgs[PAGED_SHADOW_FILTER_ARGS_BORDER*PAGED_SHADOW_FILTER_ARGS_SET_WORDS],1u);
  }
 }`,
}

/** The pages whose edge bounds the frame builds (`edgeBuild`): a page held by a map that is seen, its
 *  slice 0 cleared, drawn or merged this frame (`PAGED_SHADOW_META_DYNAMIC_DRAWN`, `PAGED_SHADOW_META_STATIC_DRAWN`:
 *  the clears and the raster's marks set them, the keep rule takes them off a page each frame), the
 *  map a sun's — the edge test answers a sun's window alone (`trace/traceFilteredWgsl.ts`, `pagedShadowPcfEdge`);
 *  a page a sun's map is granted is cleared, so built, that frame —, listed after the pool's pages in
 *  `pagesToClear` and counted in the build's arguments. */
const SELECT_EDGES = /* wgsl */ `
 if((flags&PAGED_SHADOW_PAGE_WANTED)!=0u&&(flags&PAGED_SHADOW_META_UNSEEN)==0u&&(flags&(PAGED_SHADOW_META_DYNAMIC_DRAWN|PAGED_SHADOW_META_STATIC_DRAWN))!=0u&&pagedShadowProjectionData[pagedShadowPoolPageInfo[poolIndex].mapId].lightKind==LIGHT_KIND_DIRECTIONAL){
  let edgeAt=atomicAdd(&pagedShadowClearArgs[PAGED_SHADOW_EDGE_ARGS_WORD+1u],1u);
  pagedShadowPagesToClearStore(pagedShadow.poolPages+edgeAt,poolIndex);
 }`

/**
 * Lists the pages whose static layer was drawn this frame, to merge it into the dynamic layer
 * (`clearArgs` and `pagesToClear` again, empty after the frame's clears): a page held by a map that
 * is seen, whose view is cached, with its static layer drawn or cleared (`PAGED_SHADOW_META_STATIC_DRAWN`).
 * With the prefiltered distant shadow it also lists the pages the filters process
 * (`SELECT_FILTERABLE`), and, unless the maps are classic ones (no filtered read reads them), the
 * pages whose edge bounds are built (`SELECT_EDGES`); either reads the maps' records.
 */
function selectMerges(layout: PagedShadowLayout): PagedShadowPmKernel {
  const { specs, deps, text } = layout.prefilteredDistant
    ? SELECT_FILTERABLE
    : { specs: [], deps: [], text: '' }
  const body = wgslBlock(
    'selectMerges',
    [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_EDGE_BOUNDS_WGSL, ...deps],
    `
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowSelectMerges(@builtin(global_invocation_id) id:vec3u){
 let poolIndex=id.x;
 if(poolIndex>=pagedShadow.poolPages){return;}
 let flags=pagedShadowPoolPageInfo[poolIndex].flags;${text}${layout.classic ? '' : SELECT_EDGES}
 if((flags&PAGED_SHADOW_PAGE_WANTED)!=0u&&(flags&PAGED_SHADOW_META_UNSEEN)==0u&&(flags&PAGED_SHADOW_META_VIEW_UNCACHED)==0u&&(flags&PAGED_SHADOW_META_STATIC_DRAWN)!=0u){
  let slot=atomicAdd(&pagedShadowClearArgs[1],1u);
  pagedShadowPagesToClearStore(slot,poolIndex);
 }
}
`,
  )
  const plain: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'poolPageInfo', binding: 1 },
    { resource: 'clearArgs', binding: 2, access: 'atomic' },
    { resource: 'pagesToClear', binding: 3, access: 'read_write' },
  ]
  const records: PagedShadowBindingSpec[] =
    layout.prefilteredDistant || !layout.classic ? [{ resource: 'projectionData', binding: 6 }] : []
  return pagedShadowPmKernel(layout, 'SelectMerges', [...plain, ...specs, ...records], body)
}

/** Merges the static layer of the listed pages into the dynamic one, one tile per group: the deeper
 *  of the two texels (reversed depth: the greater word) becomes the dynamic layer's. */
function mergePages(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'pagesToClear', binding: 1 },
    { resource: 'pagePool', binding: 2, access: 'read_write' },
  ]
  const body = wgslBlock(
    'mergePages',
    [TILE_WGSL, PAGED_SHADOW_CONSTANTS_WGSL],
    `
@compute @workgroup_size(16,16)
fn pagedShadowMergePages(@builtin(local_invocation_id) tileThreadId:vec3u,@builtin(workgroup_id) wid:vec3u){
 let groupIndex=pmGroupIndex(wid);
 let setup=pmTileOf(groupIndex,pagedShadowPagesToClearLoad(groupIndex>>PM_LOG2_TILES));
 let firstTexel=pmTileOffset(setup)+tileThreadId.xy;
 let stride=PM_TILE_LANES;
 var o=array<vec2u,4>(vec2u(0u,0u),vec2u(stride,0u),vec2u(0u,stride),vec2u(stride,stride));
 for(var k=0u;k<4u;k++){
  let texel=firstTexel+o[k];
  pagedShadowPoolStore(texel,0u,max(pagedShadowPoolLoad(texel,0u),pagedShadowPoolLoad(texel,1u)));
 }
}
`,
  )
  return pagedShadowPmKernel(layout, 'MergePages', specs, body)
}

/** Builds the edge bounds of the pages the selection listed (`SELECT_EDGES`, `PAGED_SHADOW_EDGE_BOUNDS_WGSL`),
 *  after the merge: a group a 32×32-texel tile of a listed page — sixteen a page, the clears'
 *  (16, pages, 1) —, a thread a 4×4 tile of it, the greatest and the least word of slice 0 there. */
function edgeBuild(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'pagesToClear', binding: 1 },
    { resource: 'pagePool', binding: 2, slices: 1 },
    { resource: 'edgeBounds', binding: 3, access: 'read_write' },
  ]
  const body = wgslBlock(
    'edgeBuild',
    [TILE_WGSL, PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_EDGE_BOUNDS_WGSL],
    `
@compute @workgroup_size(8,8)
fn pagedShadowEdgeBuild(@builtin(local_invocation_id) local:vec3u,@builtin(workgroup_id) wid:vec3u){
 let groupIndex=pmGroupIndex(wid);
 let setup=pmTileOf(groupIndex,pagedShadowPagesToClearLoad(pagedShadow.poolPages+(groupIndex>>PM_LOG2_TILES)));
 let tile=(setup.tileOrigin>>vec2u(PAGED_SHADOW_EDGE_TILE_SHIFT))+local.xy;
 let first=(setup.poolPage<<vec2u(PAGED_SHADOW_LOG2_PAGE))+(tile<<vec2u(PAGED_SHADOW_EDGE_TILE_SHIFT));
 // A depth's word orders as the depth does (non-negative floats).
 var nearest=0u;
 var farthest=0xFFFFFFFFu;
 for(var y=0u;y<4u;y++){
  for(var x=0u;x<4u;x++){
   let word=pagedShadowPoolLoad(first+vec2u(x,y),0u);
   nearest=max(nearest,word);
   farthest=min(farthest,word);
  }
 }
 let at=pagedShadowEdgeWord(setup.poolPageIndex,tile);
 pagedShadowEdgeBoundsStore(at,PAGED_SHADOW_EDGE_INFINITY-min(nearest,PAGED_SHADOW_EDGE_INFINITY));
 pagedShadowEdgeBoundsStore(at+1u,select(farthest,PAGED_SHADOW_EDGE_NO_FARTHEST,nearest>PAGED_SHADOW_EDGE_INFINITY));
}
`,
  )
  return pagedShadowPmKernel(layout, 'EdgeBuild', specs, body)
}

/** The status feedback → `res.feedback` = [PAGED_SHADOW_FEEDBACK_POOL, free pages (i32), pressure bias (f32 bits)]. */
function poolFeedback(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'freePages', binding: 1, access: 'atomic' },
    { resource: 'feedback', binding: 2, access: 'read_write' },
  ]
  const body = wgslBlock(
    'poolFeedback',
    [PAGED_SHADOW_FREE_PAGES_WGSL, PAGED_SHADOW_CONSTANTS_WGSL],
    `
@compute @workgroup_size(1)
fn pagedShadowPoolFeedback(){
 pagedShadowFeedbackStore(0u,0u);
 // Pages still available.
 pagedShadowFeedbackStore(1u,bitcast<u32>(pmFreeCount()));
 // This frame's pressure bias.
 pagedShadowFeedbackStore(2u,bitcast<u32>(pagedShadow.pressureBias));
}
`,
  )
  return pagedShadowPmKernel(layout, 'PoolFeedback', specs, body)
}

/**
 * A page's raster marks folded into its metadata and cleared, its words returned: each mark read and cleared; a page drawn this frame
 * is cleared no longer and drawn, its invalidations joining its stale bits. Read through the
 * module's `rasterMarks` (read-write) and `poolPageInfo` (read-write): the fold after the raster
 * (`foldRasterMarks`) and the occlusion pyramid's page selection (`occlusion/occlusionWgsl.ts`).
 */
export const PAGED_SHADOW_FOLD_RASTER_MARKS_WGSL = wgslBlock(
  'PAGED_SHADOW_FOLD_RASTER_MARKS_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  `
fn pmFoldRasterMarks(poolIndex:u32)->u32{
 let n=pagedShadow.poolPages;
 let dynamicDrawn=pagedShadowRasterMarksLoad(poolIndex+0u*n)!=0u;
 let staticDrawn=pagedShadowRasterMarksLoad(poolIndex+1u*n)!=0u;
 let invalidatesDynamic=pagedShadowRasterMarksLoad(poolIndex+2u*n)!=0u;
 let invalidatesStatic=pagedShadowRasterMarksLoad(poolIndex+3u*n)!=0u;
 let offsetAllowed=pagedShadowRasterMarksLoad(poolIndex+4u*n)!=0u;
 let lodDelta=pagedShadowRasterMarksLoad(poolIndex+5u*n)!=0u;
 for(var s=0u;s<PAGED_SHADOW_DIRTY_SLICES;s++){pagedShadowRasterMarksStore(poolIndex+s*n,0u);}
 var flags=pagedShadowPoolPageInfo[poolIndex].flags;
 if(flags!=0u){
  // Drawn this frame: cleared no longer.
  if(dynamicDrawn){
   flags&=~PAGED_SHADOW_META_DYNAMIC_CLEARED;
   flags|=PAGED_SHADOW_META_DYNAMIC_DRAWN;
  }
  if(staticDrawn){
   flags&=~PAGED_SHADOW_META_STATIC_CLEARED;
   flags|=PAGED_SHADOW_META_STATIC_DRAWN;
  }
  flags|=select(0u,PAGED_SHADOW_META_DYNAMIC_STALE,invalidatesDynamic)
   |select(0u,PAGED_SHADOW_META_STATIC_STALE,invalidatesStatic)
   |select(0u,PAGED_SHADOW_META_FORCE_CACHED,offsetAllowed)
   |select(0u,PAGED_SHADOW_META_DEFERRED,lodDelta);
  pagedShadowPoolPageInfo[poolIndex].flags=flags;
 }
 return flags;
}
`,
)

/**
 * After the render, a thread a page: folds the raster marks into the page metadata
 * (`PAGED_SHADOW_FOLD_RASTER_MARKS_WGSL`). Slice 0 is whole after the
 * raster: a static caster drawing a page's static layer writes slice 0 too
 * (`render/renderRasterWgsl.ts`), the page's dynamic layer cleared and drawn again that frame. An
 * unreferenced page is not drawn this frame: its marks are an older frame's. With the occlusion
 * culling on, the pyramid's last page selection folded them already: none is left.
 */
function foldRasterMarks(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'rasterMarks', binding: 1, access: 'read_write' },
    { resource: 'poolPageInfo', binding: 2, access: 'read_write' },
  ]
  const body = wgslBlock(
    'foldRasterMarks',
    [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_FOLD_RASTER_MARKS_WGSL],
    `
// The frame clears the marks before its raster too (\`pagedShadowEncode.ts\`).
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowFoldRasterMarks(@builtin(global_invocation_id) id:vec3u){
 let poolIndex=id.x;
 if(poolIndex>=pagedShadow.poolPages){return;}
 pmFoldRasterMarks(poolIndex);
}
`,
  )
  return pagedShadowPmKernel(layout, 'FoldRasterMarks', specs, body)
}

/** Every page management kernel for `layout`. */
export function pagedShadowPoolPageKernels(
  layout: PagedShadowLayout,
  options: PagedShadowPmKernelOptions = {},
) {
  return {
    carryPages: carryPages(layout),
    keepPages: keepPages(layout, options),
    ...pageLists(layout),
    grantPages: grantPages(layout, options),
    resetClearArgs: resetClearArgs(layout),
    listClears: listClears(layout, options),
    clearPages: clearPages(layout),
    poolFeedback: poolFeedback(layout),
    foldRasterMarks: foldRasterMarks(layout),
    selectMerges: selectMerges(layout),
    mergePages: mergePages(layout),
    edgeBuild: edgeBuild(layout),
  }
}
