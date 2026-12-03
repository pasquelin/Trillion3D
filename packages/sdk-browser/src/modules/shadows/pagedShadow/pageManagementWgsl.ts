/**
 * Page table hierarchy kernels: the hierarchical page marks generation with the page rect bounds,
 * and the mapped mips propagation.
 *
 * Each page-mark / receiver-cover mip is not its own texture: the mips are concatenated in one
 * storage buffer (`pagedShadowPageMarkIndex(t, m)`, `pagedShadowCoverIndex(t, m)`), so one atomic binding
 * covers mip 0 (read) and the hierarchy (atomicOr).
 */
import { PAGED_SHADOW_COVER_GATHER_WGSL } from './pageGatherWgsl.ts'
import type { PagedShadowBindingSpec } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { type PagedShadowPmKernel, pagedShadowPmKernel } from './poolPagesWgsl.ts'
import {
  PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
  PAGED_SHADOW_PER_PAGE_GROUP_XY,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_STALE_RECT_INDEX_WGSL,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_COARSER_LEVEL_CELL_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { prefilteredDeps } from '../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/** Mask mips: 8x4 bits → 4x4, 8x8 (gathered 2x2) → 4x4, 4x4 → placed 2x2. */
export const PAGED_SHADOW_MIP_MASK_WGSL = wgslBlock(
  'PAGED_SHADOW_MIP_MASK_WGSL',
  [],
  `
fn pagedShadowFoldMask8x4(mask2x1:vec2u)->u32{
 // Two 4x4 16-bit masks at once.
 var packed=mask2x1.x|(mask2x1.y<<16u);
 packed|=packed>>4u;
 packed|=packed>>1u;
 packed&=0x5050505u;
 packed|=packed>>1u;
 packed&=0x3030303u;
 packed|=packed>>4u;
 packed|=packed>>14u;
 packed&=0xFFu;
 return packed;
}
/** Gather layout x (-,+), y (+,+), z (+,-), w (-,-). */
fn pagedShadowFoldMask8x8(mask2x2:vec4u)->u32{
 return (pagedShadowFoldMask8x4(vec2u(mask2x2.x,mask2x2.y))<<8u)|pagedShadowFoldMask8x4(vec2u(mask2x2.w,mask2x2.z));
}
fn pagedShadowFoldMask4x4(mask4x4:u32,oddCell:vec2u)->u32{
 let mask2x2=pagedShadowFoldMask8x4(vec2u(mask4x4,0u))&0x33u;
 let shift=oddCell.y*8u+oddCell.x*2u;
 return mask2x2<<shift;
}
`,
)

const flagPyramidHeadText = (
  prefiltered: boolean,
) => /* wgsl */ `/** True when this hierarchical texel already held Flag (someone else continues). */
fn pmOrMarkAtLevel(flag:u32,entryCell:PagedShadowTableCell,pyramidLevel:u32)->bool{
 let pyramidTexel=entryCell.tableXY>>vec2u(pyramidLevel);
 let heldBefore=pagedShadowPageMarksOr(pagedShadowPageMarkIndex(pyramidTexel,pyramidLevel),flag);
 return heldBefore==flag;
}
@compute @workgroup_size(PAGED_SHADOW_GROUP_WIDTH)
fn pagedShadowPageFlagPyramid(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=pagedShadow.poolPages){return;}
 let pageInfo=pagedShadowPoolPageInfo[id.x];
 if(pageInfo.flags==0u){return;}
 let handle=pagedShadowHandleFromId(pageInfo.mapId);
 let tableAt=pagedShadowTableEntryOf(handle,pageInfo.mipLevel,pageInfo.pageAddress);
 let flag=pagedShadowPageMarksLoad(pagedShadowPageMarkIndex(tableAt.tableXY,0u))&${
   prefiltered
     ? '(PAGED_SHADOW_PAGE_MARK_MASK|PAGED_SHADOW_PAGE_PRIMARY|PAGED_SHADOW_PAGE_SECONDARY)'
     : 'PAGED_SHADOW_PAGE_MARK_MASK'
 };
 if(flag==0u){return;}
 let projectionData=pagedShadowProjectionOf(handle);
 let mipLevel=pageInfo.mipLevel;
 let pageAddress=pageInfo.pageAddress;
 // Min/max rect of active pages.
 let b=(handle.id*PAGED_SHADOW_MIPS+mipLevel)*4u;
 atomicMin(&pagedShadowMappedRects[b+0u],pageAddress.x);
 atomicMin(&pagedShadowMappedRects[b+1u],pageAddress.y);
 atomicMax(&pagedShadowMappedRects[b+2u],pageAddress.x);
 atomicMax(&pagedShadowMappedRects[b+3u],pageAddress.y);
 // Rendering rects: only pages with something uncached, a rect a layer.
 for(var layer=0u;layer<2u;layer++){
  if((flag&select(PAGED_SHADOW_PAGE_DYNAMIC_STALE,PAGED_SHADOW_PAGE_STATIC_STALE,layer==1u))==0u){continue;}
  let s=pagedShadowStaleRectIndex(handle.id,mipLevel,layer==1u)*4u;
  atomicMin(&pagedShadowStaleRects[s+0u],pageAddress.x);
  atomicMin(&pagedShadowStaleRects[s+1u],pageAddress.y);
  atomicMax(&pagedShadowStaleRects[s+2u],pageAddress.x);
  atomicMax(&pagedShadowStaleRects[s+3u],pageAddress.y);
 }
 // A map of one page (a distant light's) has no hierarchy to build: the cull reads its one page.
 if(projectionData.distant){return;}`

const flagPyramidCoverText = /* wgsl */ `
 // H levels over each page-table mip; level 0 of this hierarchy is the page-table mip itself.
 // Up to the first level that already held the flag: another page carries it on from there.
 let levelsAbove=min(PAGED_SHADOW_MIPS-mipLevel,6u);
 for(var level=0u;level<levelsAbove;level++){
  if(pmOrMarkAtLevel(flag,tableAt,level+1u)){break;}
 }
 // A page past the receiver cover (the directional-only mask holds the clipmaps allocated first;
 // an unreferenced one allocated after the local maps can lie beyond it) has none: the
 // write is dropped there: a linear index would land in another map's row.
 if(projectionData.useCover&&pagedShadowCoverInBounds(tableAt.tableXY*2u,0u)){
  // 2x2 masks per page.
  var coverCell=tableAt.tableXY*2u;
  let mask8x8=pagedShadowGatherCover(coverCell,0u);
  var mask4x4=pagedShadowFoldMask8x8(mask8x8);
  coverCell=coverCell>>vec2u(1u);
  _=pagedShadowReceiverCoverOr(pagedShadowCoverIndex(coverCell,1u),mask4x4);
  // Self-similar from here: 4x4 → 2x2 into the next mip (mips 2..7).
  for(var mip=2u;mip<PAGED_SHADOW_MIPS;mip++){
   mask4x4=pagedShadowFoldMask4x4(mask4x4,coverCell&vec2u(1u));
   coverCell=coverCell>>vec2u(1u);
   _=pagedShadowReceiverCoverOr(pagedShadowCoverIndex(coverCell,mip),mask4x4);
  }
 }
}`

/** Builds the hierarchical page marks, one thread per pool page. */
function pageFlagPyramid(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'poolPageInfo', binding: 1 },
    { resource: 'projectionData', binding: 2 },
    { resource: 'pageMarks', binding: 3, access: 'atomic' },
    { resource: 'receiverCover', binding: 4, access: 'atomic' },
    { resource: 'staleRects', binding: 5, access: 'atomic' },
    { resource: 'mappedRects', binding: 6, access: 'atomic' },
  ]
  const body = wgslBlock(
    'pageFlagPyramid',
    [
      PAGED_SHADOW_MIP_MASK_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_STALE_RECT_INDEX_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_COVER_GATHER_WGSL,
      ...prefilteredDeps(layout.prefilteredDistant),
    ],
    `
${flagPyramidHeadText(layout.prefilteredDistant)}${flagPyramidCoverText}
`,
  )
  return pagedShadowPmKernel(layout, 'PageFlagPyramid', specs, body)
}

const fallbacksDirectionalText = /* wgsl */ `fn pmFallbacksDirectional(setup:PagedShadowMapWalk,projectionData:PagedShadowProjectionData){
 let loopEnd=pagedShadowPagesAcross(0u);
 for(var pageY=setup.walkStart.y;pageY<loopEnd;pageY+=setup.walkStep){
  for(var pageX=setup.walkStart.x;pageX<loopEnd;pageX+=setup.walkStep){
   let firstLevelPage=vec2u(pageX,pageY);
   // Clipmap levels are separate maps: gather the first mapped coarser level, write only our own entry.
   let firstEntryIndex=pagedShadowTableIndex(pagedShadowTableEntryOf(setup.handle,0u,firstLevelPage).tableXY);
   let firstEntry=pagedShadowUnpackTableEntry(pagedShadowPageTableLoad(firstEntryIndex));
   if(!firstEntry.thisLevelMapped){
    let levelsAfter=u32(projectionData.levelsLeft);
    for(var levelHop=1u;levelHop<levelsAfter;levelHop++){
     let levelHandle=pagedShadowHandleOffset(setup.handle,i32(levelHop));
     let levelInfo=pagedShadowProjectionOf(levelHandle);
     let levelPage=pagedShadowCoarserLevelCell(vec2i(firstLevelPage),projectionData.cornerSteps,levelInfo.cornerSteps,levelHop,levelHop);
     if(pagedShadowPageInRange(levelPage,0u)){
      let levelEntry=pagedShadowUnpackTableEntry(pagedShadowPageTableLoad(pagedShadowTableIndex(pagedShadowTableEntryOf(levelHandle,0u,vec2u(levelPage)).tableXY)));
      if(levelEntry.thisLevelMapped){
       pagedShadowPageTableStore(firstEntryIndex,pagedShadowPackFallbackEntry(levelEntry.physicalAddress,levelHop));
       break;
      }
     }
    }
   }
  }
 }
}`

const fallbacksLocalText = (g: number) => /* wgsl */ `
fn pmFallbacksLocal(setup:PagedShadowMapWalk){
 let minLevel=i32(setup.firstMip);
 let loopEnd=pagedShadowPagesAcross(setup.firstMip);
 for(var pageY=setup.walkStart.y;pageY<loopEnd;pageY+=setup.walkStep){
  for(var pageX=setup.walkStart.x;pageX<loopEnd;pageX+=setup.walkStep){
   let finestPage=vec2u(pageX,pageY);
   // Local lights propagate mapped pages to their finer unmapped mips.
   var mappedLevel=-1i;
   var mappedPool=vec2u(0u);
   for(var level=i32(PAGED_SHADOW_MIPS)-1i;level>=minLevel;level--){
    let levelDelta=u32(level-minLevel);
    let vPage=finestPage>>vec2u(levelDelta);
    let entryIndex=pagedShadowTableIndex(pagedShadowTableEntryOf(setup.handle,u32(level),vPage).tableXY);
    let page=pagedShadowUnpackTableEntry(pagedShadowPageTableLoad(entryIndex));
    if(page.thisLevelMapped){
     mappedLevel=level;
     mappedPool=page.physicalAddress;
    }else if(mappedLevel>=0i){
     // One writer per entry; readers ignore it (never thisLevelMapped).
     if(all((vPage<<vec2u(levelDelta))==finestPage)){
      let mipOffset=u32(mappedLevel-level);
      pagedShadowPageTableStore(entryIndex,pagedShadowPackFallbackEntry(mappedPool,mipOffset));
     }
    }
   }
  }
 }
}
@compute @workgroup_size(${g},${g})
fn pagedShadowFillCoarserFallbacks(@builtin(global_invocation_id) dispatchThreadId:vec3u,@builtin(num_workgroups) numWorkgroups:vec3u){
 let setup=pagedShadowMapWalkOf(dispatchThreadId,numWorkgroups);
 if(!setup.valid){return;}
 let projectionData=pagedShadowProjectionOf(setup.handle);
 if(projectionData.lightKind==LIGHT_KIND_DIRECTIONAL){
  pmFallbacksDirectional(setup,projectionData);
 }else{
  pmFallbacksLocal(setup);
 }
}`

/** The mapped mip propagator, per-page dispatch. */
function fillCoarserFallbacks(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'uniforms', binding: 0 },
    { resource: 'pageTable', binding: 1, access: 'read_write' },
    { resource: 'projectionData', binding: 2 },
  ]
  const g = PAGED_SHADOW_PER_PAGE_GROUP_XY
  const body = wgslBlock(
    'fillCoarserFallbacks',
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_COARSER_LEVEL_CELL_WGSL,
      PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
    ],
    `
${fallbacksDirectionalText}${fallbacksLocalText(g)}
`,
  )
  return pagedShadowPmKernel(layout, 'FillCoarserFallbacks', specs, body, { perPage: true })
}

/** Every PM kernel for `layout`. */
export function pagedShadowPageManagementKernels(layout: PagedShadowLayout) {
  return {
    pageFlagPyramid: pageFlagPyramid(layout),
    fillCoarserFallbacks: fillCoarserFallbacks(layout),
  }
}
