/**
 * THE OCCLUSION TEST OF A CASTER IN A MAP'S MIP (`../render/renderCullWgsl.ts`): its screen rect
 * tested, page by page, against the pyramid of the pool through a frame's kept tables
 * (`occlusionResources.ts`) — the previous frame's in the first cull, this frame's in the second.
 *
 * - `pagedShadowScreenRect`: the rect's pixels, and its texels in the pyramid —
 *   level 0 half the map's mip, then the level where the rect spans 4 texels at most
 *   (`pagedShadowLevelHoldingRect`) —, and its depth, the box's nearest (reversed Z: its greatest). A
 *   level past the one where a page is 4x4 texels (`pagedShadowPastPageLevel`) may span more than 2x2
 *   pages: the casters' cull and the patches test such a rect page by page, the shadow views'
 *   descent sees its box untested (`pagedShadowBoxPastPageLevel`).
 * - `pagedShadowPagesVisible`: the rect held at the level where a
 *   page is 4x4 texels, its pages clipped to the map's stale rect, then each page whose marks hold
 *   `testMask` and that the table maps at this mip read in the pyramid at its pool page — the
 *   rect clamped to the page —: visible when the rect's depth is not farther than the least of its
 *   4x4 texels. A page the table does not map at this mip hides the
 *   caster: unmapped pages count as occluded.
 * - `pagedShadowPrevViewHolds`, `pagedShadowPrevBoxInView`, `pagedShadowHiddenBefore`, the first cull: the box, under the
 *   placement's previous pose, projected once under the map's previous view (its sides untested), then
 *   tested in each mip and layer where it lies within its depth and short of its near plane against
 *   the previous frame's pyramid, through the map's previous id and table, every marked page tested;
 *   a map with no previous view for a mip hides nothing there.
 * - `pagedShadowHiddenNow`, the second: the box's rect this frame, its
 *   pages clipped as the cull clipped them, short of the near plane, against this frame's pyramid
 *   and tables, the pages of the caster's stale layer tested.
 *
 * Group 2 of the cull: 0 the pyramid (every level, by load), 1 the kept page table, 2 the kept
 * marks (level 0), 3 the kept stale rects (`PAGED_SHADOW_KEPT_RECTS_WIDTH` a row) — sampled textures, read by
 * load: the cull's eight storage buffers are spent.
 */
import { wgslBlock, type WgslDecl } from '../../../../../../math/src/wgsl/decl.ts'
import {
  PAGED_SHADOW_BOX_VIEW_WGSL,
  PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
} from '../invalidation/boxCullWgsl.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_KEPT_RECTS_WIDTH,
  PAGED_SHADOW_STALE_RECT_INDEX_WGSL,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'

/** The cull's occlusion group. */
const PAGED_SHADOW_OCCLUSION_GROUP = 2

/**
 * The pyramid read at one page's place (`pagedShadowPageVisibleHzb`) and the group it reads through
 * (`PAGED_SHADOW_OCCLUSION_GROUP`): what the cull's tests (`PAGED_SHADOW_OCCLUSION_TEST_WGSL`) and the cache
 * invalidation's (`../invalidation/castInvalidationWgsl.ts`) share.
 */
const pagesDeclarations = [
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
  PAGED_SHADOW_STALE_RECT_INDEX_WGSL,
  PAGED_SHADOW_BOX_VIEW_WGSL,
]
const pagesOfGroup = new Map<number, WgslDecl>()
/** The pyramid, the kept tables, the marks and the rects, declared at `group`. */
const occlusionBindingsText = (group: number) => `
@group(${group}) @binding(0) var occlusionPyramid:texture_2d_array<f32>;
@group(${group}) @binding(1) var occlusionTable:texture_2d<u32>;
@group(${group}) @binding(2) var occlusionMarks:texture_2d<u32>;
@group(${group}) @binding(3) var occlusionRects:texture_2d<u32>;`

/** A box's rect on a map's mip, and its place on the pyramid. */
const OCCLUSION_RECT_TEXT = `/** A box's rect on a map's mip: its pixels (inclusive), its texels at pyramid level \`level\`, its
 *  depth. */
struct PagedShadowScreenRect{pixels:vec4i,texels:vec4i,level:i32,depth:f32,}
fn pagedShadowScreenRect(viewRect:vec4i,cull:PagedShadowBoxInView)->PagedShadowScreenRect{
 var r:PagedShadowScreenRect;
 r.depth=cull.clipHigh.z;
 r.pixels=pagedShadowRectPixels(viewRect,cull);
 // Pyramid level 0 is half the mip: a texel covers 2x2 pixels.
 r.texels=vec4i(r.pixels.xy,max(r.pixels.xy,r.pixels.zw))>>vec4u(1u);
 r.level=pagedShadowLevelHoldingRect(r.texels,4);
 r.texels=r.texels>>vec4u(u32(r.level));
 return r;
}
/** Whether pyramid level \`level\` lies past the one where a page is 4x4 texels (level 0 half the mip):
 *  a rect of 4x4 texels there may span more than 2x2 pages. */
fn pagedShadowPastPageLevel(level:i32)->bool{return level>i32(PAGED_SHADOW_LOG2_PAGE)-3;}
/** Whether box cull \`cull\` is too wide for a test of its pages in a mip of \`levelTexels\` a side: its
 *  rect's level past the page's (\`pagedShadowPastPageLevel\`). The shadow views' descent sees such a box
 *  untested: the culls of its nodes, instances and instance chunks leave a rect past that level unclamped: a test of its pages would
 *  walk them one by one, the whole stale rect of the map for a node over a district, and the box's children,
 *  narrower, are each tested in turn. */
fn pagedShadowBoxPastPageLevel(cull:PagedShadowBoxInView,levelTexels:i32)->bool{
 return pagedShadowPastPageLevel(pagedShadowScreenRect(vec4i(0,0,levelTexels,levelTexels),cull).level);
}
/** Whether a rect of 4x4 texels at most, at pyramid level \`level\`, is not farther than \`depth\`
 *  anywhere: its depth at least the least of them. */
fn pagedShadowPyramidVisible(texels:vec4i,level:i32,depth:f32,layer:u32)->bool{
 var least=1.0;
 for(var j=0;j<4;j++){
  for(var i=0;i<4;i++){
   let at=min(texels.xy+vec2i(i,j),texels.zw);
   least=min(least,textureLoad(occlusionPyramid,at,layer,level).x);
  }
 }
 return depth>=least;
}`

/** The rect at a page's level, and its visibility on a page through the pyramid. */
const OCCLUSION_PAGES_TEXT = `/** The rect held at the level where a page is 4x4 texels: past it, the texels from the pixels. */
fn pagedShadowPageLevelRect(rect:PagedShadowScreenRect)->PagedShadowScreenRect{
 var r=rect;
 if(pagedShadowPastPageLevel(r.level)){
  r.texels=vec4i(r.pixels.xy,max(r.pixels.xy,r.pixels.zw))>>vec4u(PAGED_SHADOW_LOG2_PAGE-2u);
  r.level=i32(PAGED_SHADOW_LOG2_PAGE)-3;
 }
 return r;
}
/** Whether a rect (held at its page level, \`pagedShadowPageLevelRect\`) is visible on page (\`x\`, \`y\`) of map
 *  \`h\`'s mip, in the pyramid at the page's physical place — the rect clamped to the page —; a page the
 *  table does not map at this mip is visible unless \`unmappedOccluded\`. */
fn pagedShadowPageVisibleHzb(h:PagedShadowHandle,mipLevel:u32,r:PagedShadowScreenRect,x:u32,y:u32,unmappedOccluded:bool,staticLayer:bool)->bool{
 let cell=pagedShadowTableEntryAt(pagedShadowTableLevelOrigin(h,mipLevel),mipLevel,vec2u(x,y));
 let entry=pagedShadowUnpackTableEntry(textureLoad(occlusionTable,cell.tableXY,0).x);
 if(!entry.thisLevelMapped){return !unmappedOccluded;}
 let pageShift=PAGED_SHADOW_LOG2_PAGE-1u-u32(r.level);
 let pageLast=i32((1u<<pageShift)-1u);
 // The rect in the page, clamped to it, then at its pool page.
 let pageOrigin=vec2i(vec2u(x,y)<<vec2u(pageShift));
 var t=clamp(r.texels-pageOrigin.xyxy,vec4i(0),vec4i(pageLast));
 t+=vec2i(entry.physicalAddress<<vec2u(pageShift)).xyxy;
 return pagedShadowPyramidVisible(t,r.level,r.depth,select(0u,pagedShadow.hzbStaticLayer,staticLayer));
}
`

/** The pyramid read at one page's place, over the occlusion group bound at group `group`: the cull's own (`PAGED_SHADOW_OCCLUSION_GROUP`) or, for a
 *  program that already holds that group, another (the patches' tessellation, `tessellation/shadowSightWgsl.ts`). */
function pagedShadowOcclusionPagesWgsl(group: number) {
  let block = pagesOfGroup.get(group)
  if (!block)
    pagesOfGroup.set(
      group,
      (block = wgslBlock(
        group === PAGED_SHADOW_OCCLUSION_GROUP
          ? 'PAGED_SHADOW_OCCLUSION_PAGES_WGSL'
          : `PAGED_SHADOW_OCCLUSION_PAGES_WGSL_${group}`,
        pagesDeclarations,
        /* wgsl */ `${occlusionBindingsText(group)}\n${OCCLUSION_RECT_TEXT}\n${OCCLUSION_PAGES_TEXT}`,
      )),
    )
  return block
}
export const PAGED_SHADOW_OCCLUSION_PAGES_WGSL = pagedShadowOcclusionPagesWgsl(
  PAGED_SHADOW_OCCLUSION_GROUP,
)

const hiddenOfGroup = new Map<number, WgslDecl>()
/** The kept stale rect of a map's mip and the visibility of a rect on its pages. */
const OCCLUSION_PAGES_VISIBLE_TEXT = `
/** The kept stale rect of a (map, mip, layer). */
fn pagedShadowKeptRect(id:u32,mipLevel:u32,staticLayer:bool)->vec4u{
 let index=pagedShadowStaleRectIndex(id,mipLevel,staticLayer);
 return textureLoad(occlusionRects,vec2u(index%${PAGED_SHADOW_KEPT_RECTS_WIDTH}u,index/${PAGED_SHADOW_KEPT_RECTS_WIDTH}u),0);
}
/** The marks every page holds some of: a test on every mapped page. */
const PAGED_SHADOW_ANY_PAGE_MARKS:u32=0xffffffffu;
/** Whether a rect of map \`h\`'s mip is visible on one of its pages whose marks hold \`testMask\`, in
 *  the pyramid, through the kept tables bound. */
fn pagedShadowPagesVisible(h:PagedShadowHandle,mipLevel:u32,rect:PagedShadowScreenRect,testMask:u32,staticLayer:bool)->bool{
 if(!pagedShadowHandleIsValid(h)){return true;}
 let r=pagedShadowPageLevelRect(rect);
 let bounds=pagedShadowKeptRect(h.id,mipLevel,staticLayer);
 let unclipped=vec4u(r.pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE);
 let pages=vec4u(max(unclipped.xy,bounds.xy),min(unclipped.zw,bounds.zw));
 let levelOrigin=pagedShadowTableLevelOrigin(h,mipLevel);
 for(var y=pages.y;y<=pages.w;y++){
  for(var x=pages.x;x<=pages.z;x++){
   let cell=pagedShadowTableEntryAt(levelOrigin,mipLevel,vec2u(x,y));
   if((textureLoad(occlusionMarks,cell.tableXY,0).x&testMask)==0u){continue;}
   if(pagedShadowPageVisibleHzb(h,mipLevel,r,x,y,true,staticLayer)){return true;}
  }
 }
 return false;
}`

/** The tests of a box against the previous view's pyramid and this frame's. */
const OCCLUSION_HIDDEN_TEXT = `/** Whether a map has a previous view to test mip \`mipLevel\` against: its previous table (a mip finer
 *  than the previous map's finest has no level in it) and its previous view. */
fn pagedShadowPrevViewHolds(pd:PagedShadowProjectionData,mipLevel:u32)->bool{
 return pagedShadowHandleIsValid(PagedShadowHandle(pd.prevMapId,pd.prevTableOrigin,pd.prevFinestMip))&&mipLevel>=pd.prevFinestMip;
}
/** The box (\`center\`, \`a0\` to \`a2\`, in this frame's shifted space, the centre and the half axes
 *  where the previous image drew it) under the map's previous view, its sides untested: projected
 *  once, whatever the mip and the layer it is tested in (\`pagedShadowHiddenBefore\`). */
fn pagedShadowPrevBoxInView(pd:PagedShadowProjectionData,center:vec3f,a0:vec3f,a1:vec3f,a2:vec3f,nearClip:bool)->PagedShadowBoxInView{
 var viewToClip=mat4x4f();
 viewToClip[2][2]=pd.prevClipDepth.x;
 viewToClip[3][2]=pd.prevClipDepth.y;
 viewToClip[3][3]=pd.prevClipDepth.z;
 return pagedShadowCasterBoxInView(center,a0,a1,a2,pd.prevShiftedToClip,viewToClip,pd.prevClipDepth.z>=1.0,nearClip);
}
/** Whether the first cull holds a caster back: its box under the previous view (\`cull\`, \`pagedShadowPrevBoxInView\`),
 *  of a map that has one for the mip (\`pagedShadowPrevViewHolds\`), hidden in mip \`mipLevel\` (\`levelTexels\` a
 *  side) as the previous frame's pyramid holds it. */
fn pagedShadowHiddenBefore(pd:PagedShadowProjectionData,cull:PagedShadowBoxInView,mipLevel:u32,levelTexels:i32,staticLayer:bool)->bool{
 if(!cull.inDepth||cull.pastNear){return false;}
 let rect=pagedShadowScreenRect(vec4i(0,0,levelTexels,levelTexels),cull);
 return !pagedShadowPagesVisible(PagedShadowHandle(pd.prevMapId,pd.prevTableOrigin,pd.prevFinestMip),mipLevel,rect,PAGED_SHADOW_ANY_PAGE_MARKS,staticLayer);
}
/** Whether the second cull leaves a caster out: its box's \`cull\` in mip \`mipLevel\` of map \`h\`,
 *  its pixels clipped to its stale rect (\`clipped\`), hidden in this frame's pyramid on every page of
 *  its stale layer (\`markMask\`). */
fn pagedShadowHiddenNow(h:PagedShadowHandle,mipLevel:u32,cull:PagedShadowBoxInView,levelTexels:i32,clipped:vec4i,markMask:u32,staticLayer:bool)->bool{
 if(cull.pastNear){return false;}
 var rect=pagedShadowScreenRect(vec4i(0,0,levelTexels,levelTexels),cull);
 rect.pixels=clipped;
 return !pagedShadowPagesVisible(h,mipLevel,rect,markMask,staticLayer);
}
`

/** The tests of a box against the pyramid that need no stale rect: the first cull's (`pagedShadowHiddenBefore`) and the second's (`pagedShadowHiddenNow`), over the
 *  occlusion group at `group` (`pagedShadowOcclusionPagesWgsl`). */
export function pagedShadowOcclusionHiddenWgsl(group: number) {
  let block = hiddenOfGroup.get(group)
  if (!block)
    hiddenOfGroup.set(
      group,
      (block = wgslBlock(
        group === PAGED_SHADOW_OCCLUSION_GROUP
          ? 'PAGED_SHADOW_OCCLUSION_HIDDEN_WGSL'
          : `PAGED_SHADOW_OCCLUSION_HIDDEN_WGSL_${group}`,
        [
          pagedShadowOcclusionPagesWgsl(group),
          PAGED_SHADOW_PROJECTION_DATA_WGSL,
          PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
        ],
        /* wgsl */ `${OCCLUSION_PAGES_VISIBLE_TEXT}\n${OCCLUSION_HIDDEN_TEXT}`,
      )),
    )
  return block
}

export const PAGED_SHADOW_OCCLUSION_TEST_WGSL = wgslBlock(
  'PAGED_SHADOW_OCCLUSION_TEST_WGSL',
  [
    pagedShadowOcclusionHiddenWgsl(PAGED_SHADOW_OCCLUSION_GROUP),
    PAGED_SHADOW_PROJECTION_DATA_WGSL,
    PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
  ],
  /* wgsl */ `

/** Clips a pixel rect to the uncached page rect bounds of a map's mip, its static or dynamic
 *  layer's (\`pagedShadowStaleRects\`, which the module's host declares); \`both\`: to the union of the two. */
fn pagedShadowClipToStaleRect(pixels:vec4i,h:PagedShadowHandle,mipLevel:u32,staticLayer:bool,both:bool)->vec4i{
 var rect=pagedShadowStaleRects[pagedShadowStaleRectIndex(h.id,mipLevel,staticLayer)];
 if(both){
  let other=pagedShadowStaleRects[pagedShadowStaleRectIndex(h.id,mipLevel,!staticLayer)];
  rect=vec4u(min(rect.xy,other.xy),max(rect.zw,other.zw));
 }
 let bounds=vec4i(vec4u(rect.xy<<vec2u(PAGED_SHADOW_LOG2_PAGE),(rect.zw<<vec2u(PAGED_SHADOW_LOG2_PAGE))+vec2u(PAGED_SHADOW_PAGE_TEXELS-1u)));
 return vec4i(max(pixels.xy,bounds.xy),min(pixels.zw,bounds.zw));
}
/** The pixels box cull \`cull\` covers of a map's mip \`mipLevel\` (\`pagedShadowRectPixels\`). */
fn pagedShadowMipPixels(cull:PagedShadowBoxInView,mipLevel:u32)->vec4i{
 let texels=i32(PAGED_SHADOW_LEVEL0_TEXELS>>mipLevel);
 return pagedShadowRectPixels(vec4i(0,0,texels,texels),cull);
}
/** The pixels box cull \`cull\` covers of map \`h\`'s mip \`mip\` (\`pagedShadowMipPixels\`), clipped to a layer's stale rect
 *  (\`pagedShadowClipToStaleRect\`). */
fn pagedShadowStalePixels(cull:PagedShadowBoxInView,h:PagedShadowHandle,mipLevel:u32,staticLayer:bool,both:bool)->vec4i{
 return pagedShadowClipToStaleRect(pagedShadowMipPixels(cull,mipLevel),h,mipLevel,staticLayer,both);
}
`,
)
