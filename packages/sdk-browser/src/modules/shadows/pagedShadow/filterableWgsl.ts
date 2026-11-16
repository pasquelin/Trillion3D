/**
 * THE PREFILTERED DISTANT SHADOW'S FILTER KERNELS (`pageManagementEncode.ts` runs them after the
 * static merge, `prefilteredConstants.ts` is their interface): the pool pages of the clipmap levels that fall
 * back on a coarser level, their depths made a 0 or 1 occlusion, blurred, merged down the clipmap, in
 * bytes. A separable pass, a group a line of a page, loads the line once, with the two texels either
 * side of it, into workgroup memory; a bilinear read of a byte pool is made by hand.
 * - `filterableX` along the rows, into the temporary pool; `filterableY` down the columns, then the
 *   previous frame's value blended in, into the separate pool.
 * - `filterableBorder` and `filterableBorderMerged` fill the border of the separate and the merged pool.
 * - `filterableMergeDown` multiplies each texel by the bilinear read of every coarser level.
 */
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { inverse3 } from '../../../../../math/src/wgsl/matrix.ts'
import { FLAT_INDEX_WGSL } from '../../../gpu/dispatch/grid.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_FILTER_BYTE_WGSL, pagedShadowFilterableBytesWgsl } from './filterableBytesWgsl.ts'
import { propagateFilterable } from './filterablePropagateWgsl.ts'
import {
  PAGED_SHADOW_HISTORY_WGSL,
  PAGED_SHADOW_PREFILTERED_WGSL,
} from '../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { TILE_WGSL, type PagedShadowPmKernel, pagedShadowPmKernel } from './poolPagesWgsl.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WORD as WORD } from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import type { PagedShadowBindingSpec } from '../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'

/** The taps either side of a texel: the kernel is 2 · this + 1 wide. */
const PAGED_SHADOW_FILTER_EXTENT = 2
/** The texels a separable pass's workgroup holds of a line: the page's and the taps either side. */
const ROW_TEXELS = PAGED_SHADOW_PAGE_TEXELS + 2 * PAGED_SHADOW_FILTER_EXTENT
/** The coarser levels a merge down holds the page of in workgroup memory, past its own. */
const MERGE_LEVELS = 32

/** The pieces every kernel shares: which pool page a list entry names and the page next to a page. Reads
 *  the page lists (`pagedShadowFilterablePages`) and the tables of the module's bindings. */
const COMMON = wgslBlock(
  'PAGED_SHADOW_FILTER_COMMON_WGSL',
  [
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PREFILTERED_WGSL,
    PAGED_SHADOW_FILTER_BYTE_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TABLE_ORIGIN_WGSL,
    PAGED_SHADOW_PAGE_LOOKUP_WGSL,
    FLAT_INDEX_WGSL,
  ],
  /* wgsl */ `
/** The pool page that entry \`item\` of list \`list\` names (the lists lie one after the other, a pool's pages each). */
fn pagedShadowFilterPageIndex(list:u32,item:u32)->u32{return pagedShadowFilterablePagesLoad(list*pagedShadow.poolPages+item);}
/** A page of the map mapped at its own level: its pool address. */
struct PagedShadowFilterPage{valid:bool,address:vec2u,}
fn pagedShadowFilterPageAt(h:PagedShadowHandle,v:vec2i)->PagedShadowFilterPage{
 var r:PagedShadowFilterPage;
 if(!pagedShadowPageInRange(v,0u)){return r;}
 let e=pagedShadowUnpackTableEntry(pagedShadowTableWord(pagedShadowTableEntryOf(h,0u,vec2u(v))));
 if(e.thisLevelMapped){r.valid=true;r.address=e.physicalAddress;}
 return r;
}
`,
)

/** The separable passes' pieces: the group's page and line, the line the workgroup holds, the tap of
 *  a line past a page's edge and the kernel's weights. */
const ROW = wgslBlock(
  'PAGED_SHADOW_FILTER_ROW_WGSL',
  [COMMON],
  /* wgsl */ `
${wgslConsts({ PAGED_SHADOW_FILTER_EXTENT }, 'i32')}
/** The line of a page the filter holds, its texels with the two taps either side. */
var<workgroup> pagedShadowFilterRow:array<f32,${ROW_TEXELS}>;
/** What a separable pass's group works on: the pool page, its record, and the line of it. */
struct PagedShadowFilterGroup{page:u32,line:u32,info:PagedShadowPoolPageInfo,}
fn pagedShadowFilterGroupOf(wid:vec3u,count:vec3u)->PagedShadowFilterGroup{
 let index=flatIndex(wid,count,1u);
 let page=pagedShadowFilterPageIndex(PAGED_SHADOW_FILTER_LIST_SEPARABLE,index>>PAGED_SHADOW_LOG2_PAGE);
 return PagedShadowFilterGroup(page,index&PAGED_SHADOW_PAGE_TEXEL_MASK,pagedShadowPoolPageInfo[page]);
}
/** The texel a tap reads: the pool page \`page\` and the coordinate along the line. */
struct PagedShadowFilterTap{page:vec2u,along:u32,}
/** Tap \`k\` (from -2 to the page's side + 1) of a line of the page \`own\` (virtual page \`vPage\`) along
 *  \`axis\`: inside the page its own texel; past an edge the texel across it of the next page, or,
 *  with no page mapped there, the page's own edge texel. */
fn pagedShadowFilterTap(h:PagedShadowHandle,vPage:vec2u,own:vec2u,axis:vec2i,k:i32)->PagedShadowFilterTap{
 let side=i32(PAGED_SHADOW_PAGE_TEXELS);
 if(k>=0&&k<side){return PagedShadowFilterTap(own,u32(k));}
 let upper=k>=side;
 let next=pagedShadowFilterPageAt(h,vec2i(vPage)+axis*select(-1,1,upper));
 if(next.valid){return PagedShadowFilterTap(next.address,u32(select(k+side,k-side,upper)));}
 return PagedShadowFilterTap(own,select(0u,PAGED_SHADOW_PAGE_TEXEL_MASK,upper));
}
/** The tap the thread \`lane\` below four loads beside the page's texels: -2, -1, then the side and the side + 1. */
fn pagedShadowFilterBorderTap(lane:u32)->i32{
 let nearEdge=i32(lane&1u);
 return select(nearEdge-PAGED_SHADOW_FILTER_EXTENT,nearEdge+i32(PAGED_SHADOW_PAGE_TEXELS),lane>=2u);
}
/** The texel of a tap on the line \`lane\` along \`axis\`. */
fn pagedShadowFilterTexel(tap:PagedShadowFilterTap,lane:u32,axis:vec2i)->vec2u{
 return select(vec2u(tap.along,lane),vec2u(lane,tap.along),axis.y!=0);
}
/** The kernel's weight (over 16) of the tap \`offset\` from the texel: 1, 4, 6, 4, 1. */
fn pagedShadowFilterWeight(offset:i32)->f32{
 let a=abs(offset);
 return select(select(1.0,4.0,a==1),6.0,a==0);
}
/** The line's 5-tap sum at \`texel\`, over 16, of the row the workgroup holds. */
fn pagedShadowFilterRowSum(texel:u32)->f32{
 var sum=0.0;
 for(var offset=-PAGED_SHADOW_FILTER_EXTENT;offset<=PAGED_SHADOW_FILTER_EXTENT;offset++){
  sum+=pagedShadowFilterWeight(offset)*pagedShadowFilterRow[u32(i32(texel)+PAGED_SHADOW_FILTER_EXTENT+offset)];
 }
 return sum*(1.0/16.0);
}
/** Where the line's texel \`k\` lies in the row the workgroup holds. */
fn pagedShadowFilterRowSlot(k:i32)->u32{return u32(k+PAGED_SHADOW_FILTER_EXTENT);}
`,
)

/** Group-0 bindings every kernel shares, from binding 0: the tables the page work reads. */
const TABLE_SPECS: PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'poolPageInfo', binding: 1 },
  { resource: 'pageTable', binding: 2 },
  { resource: 'projectionData', binding: 3 },
]

/** The temporary pool of the separable passes: the merged pool's buffer, cleared before each use. */
const TEMP_SPEC = { resource: 'filterableMerged', name: 'pagedShadowFilterableTemp' } as const

const X_WGSL = wgslBlock(
  'filterableX',
  [ROW, pagedShadowFilterableBytesWgsl('pagedShadowFilterableTemp', { put: true })],
  /* wgsl */ `
/** The occlusion of a depth against the level's inner depth: 0 above it, else 1. */
fn pagedShadowFilterableOcclusion(depth:f32,testDepth:f32)->f32{return select(1.0,0.0,depth>testDepth);}
/** The occlusion of the pool texel \`texel\` of the page at \`address\`. */
fn pagedShadowFilterableDepthAt(address:vec2u,texel:vec2u,testDepth:f32)->f32{
 return pagedShadowFilterableOcclusion(bitcast<f32>(pagedShadowPoolLoad(address*PAGED_SHADOW_PAGE_TEXELS+texel,0u)),testDepth);
}
/** The thread \`texel\` of a row's group loads its occlusion, and the first four the taps beside the row. */
fn pagedShadowFilterableXLoad(g:PagedShadowFilterGroup,texel:u32){
 let h=pagedShadowHandleFromId(g.info.mapId);
 let own=pagedShadowPoolPageOf(g.page);
 let axis=vec2i(1,0);
 let testDepth=pagedShadowProjectionData[g.info.mapId].dynamicDepthCullRange.x;
 pagedShadowFilterRow[pagedShadowFilterRowSlot(i32(texel))]=pagedShadowFilterableDepthAt(own,vec2u(texel,g.line),testDepth);
 if(texel<4u){
  let k=pagedShadowFilterBorderTap(texel);
  let tap=pagedShadowFilterTap(h,g.info.pageAddress,own,axis,k);
  pagedShadowFilterRow[pagedShadowFilterRowSlot(k)]=pagedShadowFilterableDepthAt(tap.page,pagedShadowFilterTexel(tap,g.line,axis),testDepth);
 }
}
fn pagedShadowFilterableXStore(g:PagedShadowFilterGroup,texel:u32){
 pagedShadowFilterableTempPut(pagedShadowFilterTempByte(g.page,vec2u(texel,g.line)),pagedShadowFilterRowSum(texel));
}
@compute @workgroup_size(PAGED_SHADOW_PAGE_TEXELS)
fn pagedShadowFilterableX(@builtin(local_invocation_index) texel:u32,@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) count:vec3u){
 let g=pagedShadowFilterGroupOf(wid,count);
 pagedShadowFilterableXLoad(g,texel);
 workgroupBarrier();
 pagedShadowFilterableXStore(g,texel);
}`,
)

/** The first filter: the occlusion of the pages' dynamic depths, along each row, into the temp pool. */
function filterableX(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    ...TABLE_SPECS,
    { resource: 'pagePool', binding: 4, slices: 1 },
    { resource: 'filterablePages', binding: 5 },
    { ...TEMP_SPEC, binding: 6, access: 'atomic' },
  ]
  return pagedShadowPmKernel(layout, 'FilterableX', specs, X_WGSL)
}

/** The previous frame's map `id` as the history holds it: the words of its record the filter reads. */
const PREVIOUS_MAP = wgslBlock(
  'PAGED_SHADOW_FILTER_PREVIOUS_MAP_WGSL',
  [COMMON, PAGED_SHADOW_HISTORY_WGSL],
  /* wgsl */ `
struct PagedShadowPrevMap{
 handle:PagedShadowHandle,
 mapLevel:i32,
 levelsLeft:i32,
 levelBias:f32,
 flags:u32,
 shiftHigh:vec3f,
 shiftLow:vec3f,
 origin:vec3f,
 toUv:mat4x4f,
}
fn pagedShadowPrevWord(id:u32,word:u32)->u32{
 return pagedShadowFilterableHistoryLoad(pagedShadowHistoryRecordsWord()+id*${PAGED_SHADOW_PROJECTION_RECORD_BYTES / 4}u+word);
}
fn pagedShadowPrevFloat(id:u32,word:u32)->f32{return bitcast<f32>(pagedShadowPrevWord(id,word));}
fn pagedShadowPrevVec3(id:u32,word:u32)->vec3f{
 return vec3f(pagedShadowPrevFloat(id,word),pagedShadowPrevFloat(id,word+1u),pagedShadowPrevFloat(id,word+2u));
}
fn pagedShadowPrevVec4(id:u32,word:u32)->vec4f{return vec4f(pagedShadowPrevVec3(id,word),pagedShadowPrevFloat(id,word+3u));}
fn pagedShadowPrevMapOf(id:u32)->PagedShadowPrevMap{
 var m:PagedShadowPrevMap;
 m.handle=PagedShadowHandle(id,pagedShadowPrevWord(id,${WORD.tableOrigin}u),pagedShadowPrevWord(id,${WORD.finestMip}u));
 m.mapLevel=bitcast<i32>(pagedShadowPrevWord(id,${WORD.mapLevel}u));
 m.levelsLeft=bitcast<i32>(pagedShadowPrevWord(id,${WORD.levelsLeft}u));
 m.levelBias=pagedShadowPrevFloat(id,${WORD.levelBias}u);
 m.flags=pagedShadowPrevWord(id,${WORD.flags}u);
 m.shiftHigh=pagedShadowPrevVec3(id,${WORD.originShiftHigh}u);
 m.shiftLow=pagedShadowPrevVec3(id,${WORD.originShiftLow}u);
 m.origin=pagedShadowPrevVec3(id,${WORD.clipmapOrigin}u);
 let w=${WORD.shiftedToMapUv}u;
 m.toUv=mat4x4f(pagedShadowPrevVec4(id,w),pagedShadowPrevVec4(id,w+4u),pagedShadowPrevVec4(id,w+8u),pagedShadowPrevVec4(id,w+12u));
 return m;
}`,
)

/** What a group's page needs of its map and the previous frame's, the same for every texel of it: read
 *  by one thread, held in workgroup memory. */
const BLEND_GROUP = wgslBlock(
  'PAGED_SHADOW_FILTER_BLEND_GROUP_WGSL',
  [PREVIOUS_MAP, PAGED_SHADOW_PROJECTION_DATA_WGSL, PAGED_SHADOW_PROJECTION_DATA_READ_WGSL, inverse3],
  /* wgsl */ `
/** The previous frame's first map of the page's clipmap (\`previous\`, none when negative) and its record, the page's map taken
 *  back from its UV and depth (a map's UV matrix being orthographic, its last row (0, 0, 0, 1)) and its origin shift. */
struct PagedShadowBlendGroup{previous:i32,base:PagedShadowPrevMap,fromMap:mat3x3f,uvOffset:vec3f,depth:f32,shiftHigh:vec3f,shiftLow:vec3f,}
var<workgroup> pagedShadowBlendGroup:PagedShadowBlendGroup;
fn pagedShadowFilterableBlendSetup(info:PagedShadowPoolPageInfo){
 let pd=pagedShadowProjectionOf(pagedShadowHandleFromId(info.mapId));
 let baseId=i32(info.mapId)-i32(pagedShadowClipmapLevelIndex(pd));
 let previous=i32(pagedShadowFilterableHistoryLoad(pagedShadowHistoryIdsWord()+u32(baseId)-pagedShadowHistorySunBase()))-1;
 pagedShadowBlendGroup.previous=previous;
 if(previous<0){return;}
 let toUv=pd.shiftedToMapUv;
 pagedShadowBlendGroup.base=pagedShadowPrevMapOf(u32(previous));
 pagedShadowBlendGroup.fromMap=inverse3(mat3x3f(toUv[0].xyz,toUv[1].xyz,toUv[2].xyz));
 pagedShadowBlendGroup.uvOffset=toUv[3].xyz;
 pagedShadowBlendGroup.depth=(pd.dynamicDepthCullRange.x+pd.dynamicDepthCullRange.y)*0.5;
 pagedShadowBlendGroup.shiftHigh=pd.originShiftHigh;
 pagedShadowBlendGroup.shiftLow=pd.originShiftLow;
}`,
)

/** The previous frame's filtered value at a place, from its separate pool. */
const PREVIOUS_SAMPLE = wgslBlock(
  'PAGED_SHADOW_FILTER_PREVIOUS_SAMPLE_WGSL',
  [BLEND_GROUP, pagedShadowFilterableBytesWgsl('pagedShadowPrevFilterableSeparate', { bilinear: true })],
  /* wgsl */ `
struct PagedShadowPrevSample{valid:bool,value:f32,}
/** The value at \`here\`, a place in the frame of the map of the group's page, in the previous frame's clipmap: that of
 *  the level the place falls in. The bias is the previous records' (the reference reads the current buffer at the
 *  previous ids, ProjectionCommon.ush:62-71, an unrelated map once ids move). Valid where the previous receiver cover
 *  holds the texel (the maps that keep one) and the page was a secondary request. */
fn pagedShadowFilterablePrevious(here:vec3f)->PagedShadowPrevSample{
 var r:PagedShadowPrevSample;
 let b=pagedShadowBlendGroup.base;
 let inBase=here+pagedShadowSubtractHighLow(b.shiftHigh,b.shiftLow,pagedShadowBlendGroup.shiftHigh,pagedShadowBlendGroup.shiftLow);
 let toOrigin=inBase-b.origin;
 let level=pagedShadowLevelOfDistanceSq(dot(toOrigin,toOrigin));
 var bias=b.levelBias;
 let slot=pagedShadowClipmapIndexOfLevel(b.mapLevel,level);
 if(slot<b.levelsLeft){bias=pagedShadowPrevFloat(b.handle.id+u32(slot),${WORD.levelBias}u);}
 let index=max(0,i32(floor(level+bias))-b.mapLevel);
 if(index>=b.levelsLeft){return r;}
 let m=pagedShadowPrevMapOf(b.handle.id+u32(index));
 let inLevel=inBase+pagedShadowSubtractHighLow(m.shiftHigh,m.shiftLow,b.shiftHigh,b.shiftLow);
 let texel=(m.toUv*vec4f(inLevel,1.0)).xy*f32(PAGED_SHADOW_LEVEL0_TEXELS);
 let at=pagedShadowLevelTexelAt(texel);
 if(!pagedShadowPageInRange(at.vPage,0u)){return r;}
 let cell=pagedShadowTableEntryOf(m.handle,0u,vec2u(at.vPage));
 if((m.flags&PAGED_SHADOW_MAP_COVERAGE)!=0u){
  let texelAt=vec2u(floor(texel));
  let quadrant=(texelAt>>vec2u(PAGED_SHADOW_LOG2_PAGE-1u))&vec2u(1u);
  let bit=(texelAt>>vec2u(PAGED_SHADOW_LOG2_PAGE-PAGED_SHADOW_LOG2_COVER_CELLS))&vec2u(PAGED_SHADOW_COVER_CELL_MASK);
  let mask=pagedShadowFilterableHistoryLoad(pagedShadowHistoryCoverWord()+pagedShadowCoverIndex(cell.tableXY*2u+quadrant,0u));
  if((mask&(1u<<(bit.y*4u+bit.x)))==0u){return r;}
 }
 let entry=pagedShadowFilterableHistoryLoad(pagedShadowHistoryTableWord()+pagedShadowTableIndex(cell.tableXY));
 if(!pagedShadowEntrySecondary(entry)){return r;}
 let page=pagedShadowPoolIndexOf(pagedShadowUnpackTableEntry(entry).physicalAddress);
 r.value=pagedShadowPrevFilterableSeparateBilinear(page,at.inPage);
 r.valid=true;
 return r;
}`,
)

/** The history blend of texel \`local\` of a page: the filtered value \`current\` moved toward the previous
 *  frame's at the texel's place by (1 - blend), at least a 255th; \`current\` where that place has none. */
const BLEND = wgslBlock(
  'PAGED_SHADOW_FILTER_BLEND_WGSL',
  [PREVIOUS_SAMPLE],
  /* wgsl */ `
fn pagedShadowFilterableBlend(current:f32,info:PagedShadowPoolPageInfo,local:vec2u)->f32{
 if(pagedShadowBlendGroup.previous<0){return current;}
 let texel=vec2f(info.pageAddress*PAGED_SHADOW_PAGE_TEXELS+local)+0.5;
 let here=pagedShadowBlendGroup.fromMap*(vec3f(texel/f32(PAGED_SHADOW_LEVEL0_TEXELS),pagedShadowBlendGroup.depth)-pagedShadowBlendGroup.uvOffset);
 let previous=pagedShadowFilterablePrevious(here);
 if(!previous.valid){return current;}
 var delta=(current-previous.value)*(1.0-paged-shadowHistoryBlend());
 if(abs(delta)<1.0/255.0){delta=sign(delta)/255.0;}
 return saturate(previous.value+delta);
}`,
)

const Y_WGSL = wgslBlock(
  'filterableY',
  [
    ROW,
    BLEND,
    pagedShadowFilterableBytesWgsl('pagedShadowFilterableTemp', { at: true }),
    pagedShadowFilterableBytesWgsl('pagedShadowFilterableSeparate', { put: true }),
  ],
  /* wgsl */ `
/** The thread \`texel\` of a column's group loads the temporary value, and the first four the taps beside the column; the
 *  first, with the history on, the group's share of the blend. */
fn pagedShadowFilterableYLoad(g:PagedShadowFilterGroup,texel:u32){
 let h=pagedShadowHandleFromId(g.info.mapId);
 let own=pagedShadowPoolPageOf(g.page);
 let axis=vec2i(0,1);
 pagedShadowFilterRow[pagedShadowFilterRowSlot(i32(texel))]=pagedShadowFilterableTempAt(pagedShadowFilterTempByte(g.page,vec2u(g.line,texel)));
 if(texel<4u){
  let k=pagedShadowFilterBorderTap(texel);
  let tap=pagedShadowFilterTap(h,g.info.pageAddress,own,axis,k);
  pagedShadowFilterRow[pagedShadowFilterRowSlot(k)]=pagedShadowFilterableTempAt(pagedShadowFilterTempByte(pagedShadowPoolIndexOf(tap.page),pagedShadowFilterTexel(tap,g.line,axis)));
 }
 if(texel==0u&&pagedShadowHistoryBlend()>0.0){pagedShadowFilterableBlendSetup(g.info);}
}
fn pagedShadowFilterableYStore(g:PagedShadowFilterGroup,texel:u32){
 var value=pagedShadowFilterRowSum(texel);
 if(pagedShadowHistoryBlend()>0.0){value=pagedShadowFilterableBlend(value,g.info,vec2u(g.line,texel));}
 pagedShadowFilterableSeparatePut(pagedShadowFilterByte(g.page,vec2u(g.line,texel)+PAGED_SHADOW_FILTERABLE_BORDER),value);
}
@compute @workgroup_size(PAGED_SHADOW_PAGE_TEXELS)
fn pagedShadowFilterableY(@builtin(local_invocation_index) texel:u32,@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) count:vec3u){
 let g=pagedShadowFilterGroupOf(wid,count);
 pagedShadowFilterableYLoad(g,texel);
 workgroupBarrier();
 pagedShadowFilterableYStore(g,texel);
}`,
)

/** The second filter: down each column, then blended with the previous frame's, into the separate pool. */
function filterableY(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    ...TABLE_SPECS,
    { resource: 'filterablePages', binding: 4 },
    { ...TEMP_SPEC, binding: 5 },
    { resource: 'filterableSeparate', binding: 6, access: 'atomic' },
    { resource: 'filterableSeparate', binding: 7, prev: true },
    { resource: 'filterableHistory', binding: 8 },
  ]
  return pagedShadowPmKernel(layout, 'FilterableY', specs, Y_WGSL)
}

const BORDER_WGSL = wgslBlock(
  'filterableBorder',
  [COMMON, pagedShadowFilterableBytesWgsl('pagedShadowFilterableTarget', { at: true, put: true })],
  /* wgsl */ `
/** The border texel \`lane\` along the edge \`dir\` (a side or a corner) of the page, copied from the texel
 *  of the edge across it of the next page, or from the page's own edge where none is mapped. */
fn pagedShadowFilterBorderCopy(h:PagedShadowHandle,page:u32,vPage:vec2u,dir:vec2i,lane:u32){
 let edge=vec2u(max(dir,vec2i(0)))*PAGED_SHADOW_PAGE_TEXEL_MASK;
 var sourcePage=page;
 var sourceEdge=edge;
 let next=pagedShadowFilterPageAt(h,vec2i(vPage)+dir);
 if(next.valid){
  sourcePage=pagedShadowPoolIndexOf(next.address);
  sourceEdge=vec2u(max(-dir,vec2i(0)))*PAGED_SHADOW_PAGE_TEXEL_MASK;
 }
 let along=vec2u(abs(dir).yx)*lane;
 let border=vec2i(i32(PAGED_SHADOW_FILTERABLE_BORDER));
 let destination=vec2u(border+vec2i(edge)+dir)+along;
 let source=PAGED_SHADOW_FILTERABLE_BORDER+sourceEdge+along;
 pagedShadowFilterableTargetPut(pagedShadowFilterByte(page,destination),pagedShadowFilterableTargetAt(pagedShadowFilterByte(sourcePage,source)));
}
@compute @workgroup_size(PAGED_SHADOW_PAGE_TEXELS)
fn pagedShadowFilterableBorder(@builtin(local_invocation_index) lane:u32,@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) count:vec3u){
 let page=pagedShadowFilterPageIndex(PAGED_SHADOW_FILTER_LIST_SEPARABLE,flatIndex(wid,count,1u));
 let info=pagedShadowPoolPageInfo[page];
 let h=pagedShadowHandleFromId(info.mapId);
 pagedShadowFilterBorderCopy(h,page,info.pageAddress,vec2i(0,-1),lane);
 pagedShadowFilterBorderCopy(h,page,info.pageAddress,vec2i(0,1),lane);
 pagedShadowFilterBorderCopy(h,page,info.pageAddress,vec2i(-1,0),lane);
 pagedShadowFilterBorderCopy(h,page,info.pageAddress,vec2i(1,0),lane);
 if(lane<4u){
  let corner=vec2i(i32(lane&1u),i32(lane>>1u))*2-vec2i(1);
  pagedShadowFilterBorderCopy(h,page,info.pageAddress,corner,0u);
 }
}`,
)

/** The border pass over `pool`, the pool of the separable filter or the merged one. */
function filterableBorder(layout: PagedShadowLayout, pool: 'filterableSeparate' | 'filterableMerged') {
  const specs: PagedShadowBindingSpec[] = [
    ...TABLE_SPECS,
    { resource: 'filterablePages', binding: 4 },
    { resource: pool, binding: 5, access: 'atomic', name: 'pagedShadowFilterableTarget' },
  ]
  const label = pool === 'filterableMerged' ? 'FilterableBorderMerged' : 'FilterableBorder'
  return pagedShadowPmKernel(layout, label, specs, BORDER_WGSL, { entryPoint: 'pagedShadowFilterableBorder' })
}

const MERGE_WGSL = wgslBlock(
  'filterableMergeDown',
  [
    COMMON,
    TILE_WGSL,
    PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
    pagedShadowFilterableBytesWgsl('pagedShadowFilterableSeparate', { at: true, bilinear: true }),
    pagedShadowFilterableBytesWgsl('pagedShadowFilterableMerged', { put: true }),
  ],
  /* wgsl */ `
/** The levels the clipmap's coarser pages are held for: the pool page + 1 of the one that adds its shadow, else 0, and
 *  the bias that takes a texel of the first level to the level's. */
var<workgroup> pagedShadowMergePage:array<u32,${MERGE_LEVELS}>;
var<workgroup> pagedShadowMergeBias:array<vec2f,${MERGE_LEVELS}>;
/** The levels of the page's clipmap from its own, the held ones at most. */
fn pagedShadowMergeLevels(dest:PagedShadowProjectionData)->u32{return min(u32(dest.levelsLeft),${MERGE_LEVELS}u);}
/** What a merge down's group works on: the tile, its pool page's record and the map's. */
struct PagedShadowMergeGroup{tile:PmTile,info:PagedShadowPoolPageInfo,dest:PagedShadowProjectionData,}
fn pagedShadowMergeGroupOf(wid:vec3u,count:vec3u)->PagedShadowMergeGroup{
 let index=flatIndex(wid,count,1u);
 let tile=pmTileOf(index,pagedShadowFilterPageIndex(PAGED_SHADOW_FILTER_LIST_FILTERABLE,index>>PM_LOG2_TILES));
 let info=pagedShadowPoolPageInfo[tile.poolPageIndex];
 return PagedShadowMergeGroup(tile,info,pagedShadowProjectionOf(pagedShadowHandleFromId(info.mapId)));
}
/** The thread \`lane\` of a tile finds the page of the level \`lane + 1\` that covers the tile's first texel,
 *  and whether it was written. */
fn pagedShadowFilterableMergeSource(g:PagedShadowMergeGroup,lane:u32){
 let level=lane+1u;
 if(level>=pagedShadowMergeLevels(g.dest)){return;}
 let source=pagedShadowHandleOffset(g.dest.handle,i32(level));
 let scale=1.0/f32(1u<<level);
 // The corner steps are a quarter of the map's texels each, as the level's texels are read in (PAGED_SHADOW_LEVEL0_TEXELS), not of its pages.
 let quarter=f32(PAGED_SHADOW_LEVEL0_TEXELS>>2u);
 let bias=vec2f(pagedShadowProjectionData[source.id].cornerSteps)*quarter-vec2f(g.dest.cornerSteps)*quarter*scale;
 let tileTexel=vec2f(g.info.pageAddress*PAGED_SHADOW_PAGE_TEXELS+g.tile.tileOrigin);
 let sourcePage=pagedShadowFilterPageAt(source,pagedShadowLevelTexelAt(tileTexel*scale+bias).vPage);
 var held=0u;
 if(sourcePage.valid){
  let sourceIndex=pagedShadowPoolIndexOf(sourcePage.address);
  // A coarser page that was written adds its shadow.
  if((pagedShadowPoolPageInfo[sourceIndex].flags&PAGED_SHADOW_META_DYNAMIC_CLEARED)==0u){held=sourceIndex+1u;}
 }
 pagedShadowMergePage[level]=held;
 pagedShadowMergeBias[level]=bias;
}
/** The 2 x 2 texels of the thread \`lane\` of the tile, merged down the levels held. */
fn pagedShadowFilterableMergeStore(g:PagedShadowMergeGroup,lane:vec2u){
 let page=g.tile.poolPageIndex;
 let local=g.tile.tileOrigin+lane;
 var o=array<vec2u,4>(vec2u(0u,0u),vec2u(PM_TILE_LANES,0u),vec2u(0u,PM_TILE_LANES),vec2u(PM_TILE_LANES,PM_TILE_LANES));
 var merged=array<f32,4>(1.0,1.0,1.0,1.0);
 // A page whose dynamic layer was written starts at its own value.
 if((g.info.flags&PAGED_SHADOW_META_DYNAMIC_CLEARED)==0u){
  for(var k=0u;k<4u;k++){merged[k]=pagedShadowFilterableSeparateAt(pagedShadowFilterByte(page,local+o[k]+PAGED_SHADOW_FILTERABLE_BORDER));}
 }
 let texel=vec2f(g.info.pageAddress*PAGED_SHADOW_PAGE_TEXELS+local)+0.5;
 var scale=0.5;
 for(var level=1u;level<pagedShadowMergeLevels(g.dest);level++){
  let source=pagedShadowMergePage[level];
  if(source!=0u){
   let at=texel*scale+pagedShadowMergeBias[level];
   for(var k=0u;k<4u;k++){
    merged[k]*=pagedShadowFilterableSeparateBilinear(source-1u,(at+vec2f(o[k])*scale)%f32(PAGED_SHADOW_PAGE_TEXELS));
   }
  }
  scale*=0.5;
 }
 for(var k=0u;k<4u;k++){pagedShadowFilterableMergedPut(pagedShadowFilterByte(page,local+o[k]+PAGED_SHADOW_FILTERABLE_BORDER),merged[k]);}
}
@compute @workgroup_size(PM_TILE_LANES,PM_TILE_LANES)
fn pagedShadowFilterableMergeDown(@builtin(local_invocation_id) lane:vec3u,@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) count:vec3u){
 let g=pagedShadowMergeGroupOf(wid,count);
 pagedShadowFilterableMergeSource(g,lane.y*PM_TILE_LANES+lane.x);
 workgroupBarrier();
 pagedShadowFilterableMergeStore(g,lane.xy);
}`,
)

/** The merge down the clipmap: each texel of the tile's page times the coarser levels', into the merged pool. */
function filterableMergeDown(layout: PagedShadowLayout): PagedShadowPmKernel {
  const specs: PagedShadowBindingSpec[] = [
    ...TABLE_SPECS,
    { resource: 'filterablePages', binding: 4 },
    { resource: 'filterableSeparate', binding: 5 },
    { resource: 'filterableMerged', binding: 6, access: 'atomic' },
  ]
  return pagedShadowPmKernel(layout, 'FilterableMergeDown', specs, MERGE_WGSL)
}

/** The kernels of the prefiltered distant shadow for `layout`: the requests' propagation, then the
 *  filters in the order they run. */
export function pagedShadowFilterableKernels(layout: PagedShadowLayout) {
  return {
    propagateFilterable: propagateFilterable(layout),
    filterableX: filterableX(layout),
    filterableY: filterableY(layout),
    filterableBorder: filterableBorder(layout, 'filterableSeparate'),
    filterableMergeDown: filterableMergeDown(layout),
    filterableBorderMerged: filterableBorder(layout, 'filterableMerged'),
  }
}
