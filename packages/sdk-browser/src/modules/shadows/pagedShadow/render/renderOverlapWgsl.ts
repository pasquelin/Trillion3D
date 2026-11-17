import { PAGED_SHADOW_COVER_GATHER_WGSL } from '../pageGatherWgsl.ts'
import { wgslBlock, wgslVariants } from '../../../../../../math/src/wgsl/decl.ts'
import { lowBits } from '../../../../../../math/src/wgsl/integer.ts'
import { pagedShadowBoxCullBlock } from '../invalidation/boxCullWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'

const renderOverlapText = `
/** A mask of \`runWidth\` bits at \`runStart\`. */
fn pagedShadowBitRun(runWidth:u32,runStart:u32)->u32{
 return lowBits(runWidth&31u)<<(runStart&31u);
}
/** Whether a rect of the 8x8 receiver cover intersects the 2x2 quadrant masks: x (-,+), y (+,+), z (+,-), w (-,-). */
fn pagedShadowMaskRectHits(mask2x2:vec4u,mn:vec2u,mx:vec2u)->bool{
 let xBits=mx.x-mn.x+1u;
 let xRun=pagedShadowBitRun(xBits,mn.x);
 let xLow=xRun&0xFu;
 let xHigh=xRun>>4u;
 let yLast4=mx.y<<2u;
 let yFirst4=mn.y<<2u;
 let yBits=yLast4-yFirst4+1u;
 let yRun=pagedShadowBitRun(yBits,yFirst4);
 let rowsLow=0x1111u&yRun;
 let rowsHigh=0x1111u&(yRun>>16u);
 let cellBits=vec4u(xLow*rowsHigh,xHigh*rowsHigh,xHigh*rowsLow,xLow*rowsLow);
 return (mask2x2.x&cellBits.x)!=0u||(mask2x2.y&cellBits.y)!=0u||(mask2x2.z&cellBits.z)!=0u||(mask2x2.w&cellBits.w)!=0u;
}
/** Whether any valid page overlaps a pixel rect clamped to the valid page region, and, with the
 *  receiver cover, a receiver of the rect. */
fn pagedShadowTouchesMappedPixels(h:PagedShadowHandle,mipLevel:u32,pixels:vec4i,askedMarks:u32,fineCaster:bool,useCover:bool)->bool{
 if(!pagedShadowTouchesMappedPixelRect(h,mipLevel,pixels,askedMarks,fineCaster)){return false;}
 if(!useCover){return true;}
 let pagesRect=vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE);
 let entryCell=pagedShadowTableEntryOf(h,mipLevel,pagesRect.xy);
 let halfPageRect=vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE-1u);
 let coverLevel=u32(pagedShadowLevelHoldingRect(vec4i(halfPageRect),2));
 let coverCell=entryCell.tableXY*2u+(halfPageRect.xy&vec2u(1u));
 let offsetMip=halfPageRect.xy>>vec2u(coverLevel);
 let offset=offsetMip<<vec2u(PAGED_SHADOW_LOG2_COVER_CELLS+coverLevel-1u);
 let cellRect=vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE-PAGED_SHADOW_LOG2_COVER_CELLS);
 let subRect=cellRect-offset.xyxy;
 let subRectAtLevel=subRect>>vec4u(coverLevel);
 let cover8x8=pagedShadowGatherCover(coverCell,coverLevel);
 return pagedShadowMaskRectHits(cover8x8,subRectAtLevel.xy,subRectAtLevel.zw);
}
`

/** The page-overlap pieces the cull reads (`renderCullWgsl.ts`), over the box cull of a set whose layout
 *  says whether it holds the prefiltered distant shadow (`pagedShadowBoxCullBlock`). */
export const pagedShadowRenderOverlapBlock = wgslVariants((prefiltered) =>
  wgslBlock(
    prefiltered
      ? 'PAGED_SHADOW_RENDER_OVERLAP_PREFILTERED_WGSL'
      : 'PAGED_SHADOW_RENDER_OVERLAP_WGSL',
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_COVER_GATHER_WGSL,
      pagedShadowBoxCullBlock(prefiltered),
      lowBits,
    ],
    renderOverlapText,
  ),
)
