import { PAGED_SHADOW_CONSTANTS_WGSL } from './constants.ts'
import { PAGED_SHADOW_UNIFORMS_WGSL } from './uniforms.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { highHalf, lowBits, lowHalf } from '../../../../../math/src/wgsl/integer.ts'

/**
 * Page table addressing and lookup: the page handle, the page access and the projection sampling.
 *
 * The 2D tables (one texel per page entry) are storage buffers, linearised row by row: texel
 * (x, y) of mip m lives at `mipOffset[m] + y·(W>>m) + x` (`pagedShadowTableIndex`, `pagedShadowPageMarkIndex`,
 * `pagedShadowCoverIndex`). The texel address math (`pagedShadowTableLevelOrigin`,
 * `pagedShadowTableEntryAt`, `pagedShadowMipTailOffset`) is that of a 2D table, unchanged, so the same texel
 * holds the same entry.
 *
 * Each fragment lists the declarations its text uses; what a module's bindings provide
 * (`pagedShadowBindingsWgsl`) the module brings:
 * - `PAGED_SHADOW_HANDLE_WGSL`: the shadow map handle. No bindings.
 * - `PAGED_SHADOW_PAGE_ADDRESS_WGSL`: addressing, entry encode/decode, page info. Reads the `pagedShadow` uniform.
 * - `PAGED_SHADOW_PAGE_LOOKUP_WGSL`: page table reads, through `pagedShadowPageTableLoad(index)`.
 * - `PAGED_SHADOW_PAGE_MARKS_GATHER_WGSL` / `PAGED_SHADOW_COVER_GATHER_WGSL`: the 2x2 gathers, through
 *   `pagedShadowPageMarksLoad(index)` / `pagedShadowReceiverCoverLoad(index)`.
 */

/** The shadow map handle: its id and where its table lies — the origin and the finest mip its
 *  record carries (\`tableBlocks.ts\`), read once when the handle is made, through the module's
 *  \`pagedShadowProjectionData\`, so that no table lookup reads the record again (\`pagedShadowTableLevelOrigin\`). */
export const PAGED_SHADOW_HANDLE_WGSL = wgslBlock(
  'PAGED_SHADOW_HANDLE_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, NO_INDEX],
  `
struct PagedShadowHandle{id:u32,tableOrigin:u32,finestMip:u32,}
fn pagedShadowHandleFromId(id:u32)->PagedShadowHandle{
 return PagedShadowHandle(id,pagedShadowProjectionData[id].tableOrigin,pagedShadowProjectionData[id].finestMip);
}
fn pagedShadowHandleInvalid()->PagedShadowHandle{return PagedShadowHandle(NO_INDEX,0u,0u);}
/** The map \`offset\` ids on: a clipmap's next level, a cube's face. */
fn pagedShadowHandleOffset(h:PagedShadowHandle,offset:i32)->PagedShadowHandle{return pagedShadowHandleFromId(u32(i32(h.id)+offset));}
fn pagedShadowHandleIsValid(h:PagedShadowHandle)->bool{return h.id!=NO_INDEX;}
`,
)

/** Page-address arithmetic and the buffer linearisation of the 2D tables. */
export const PAGED_SHADOW_PAGE_ADDRESS_WGSL = wgslBlock(
  'PAGED_SHADOW_PAGE_ADDRESS_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_UNIFORMS_WGSL, lowHalf, highHalf, lowBits],
  `
fn pagedShadowLog2PagesAtLevel(level:u32)->u32{return PAGED_SHADOW_LOG2_LEVEL0_PAGES-level;}
fn pagedShadowPagesAtLevel(level:u32)->u32{return 1u<<pagedShadowLog2PagesAtLevel(level);}
fn pagedShadowTexelsAtLevel(level:u32)->u32{return PAGED_SHADOW_LEVEL0_TEXELS>>level;}
/** Where mip \`mipLevel\` of a table whose finest mip is \`finestMip\` lies in it: the finest at its
 *  origin, a side of S = 128 >> finest entries; the coarser ones in a row below it, each at the
 *  bits of S − 1 its rank leaves (S/2, S/4, … wide: X wraps with a power of two). */
fn pagedShadowMipTailOffset(mipLevel:u32,finestMip:u32)->vec2u{
 var r=vec2u(0u,0u);
 let rel=mipLevel-finestMip;
 if(rel>0u){
  let side=PAGED_SHADOW_LEVEL0_PAGES>>finestMip;
  r.y=side;
  let maxMask=side-1u;
  r.x=maxMask&(maxMask<<(PAGED_SHADOW_MIPS-finestMip-rel));
 }
 return r;
}
struct PagedShadowTableLevel{firstCell:vec2u,}
/** The texel address of one entry in the global 2D table. */
struct PagedShadowTableCell{tableXY:vec2u,}
fn pagedShadowTableCellPack(o:PagedShadowTableCell)->u32{return (o.tableXY.x<<16u)|o.tableXY.y;}
fn pagedShadowTableCellUnpack(p:u32)->PagedShadowTableCell{return PagedShadowTableCell(vec2u(highHalf(p),lowHalf(p)));}
fn pagedShadowTableEntryAt(levelOffset:PagedShadowTableLevel,level:u32,pageAddress:vec2u)->PagedShadowTableCell{
 return PagedShadowTableCell(levelOffset.firstCell+pageAddress);
}
fn pagedShadowPageInRange(pageAddress:vec2i,level:u32)->bool{
 return all(pageAddress>=vec2i(0))&&all(pageAddress<vec2i(i32(pagedShadowPagesAtLevel(level))));
}
/** Pool page index <-> pool page address (row = 128 pages). */
fn pagedShadowPoolIndexOf(a:vec2u)->u32{return (a.y<<pagedShadow.poolRowShift)+a.x;}
fn pagedShadowPoolPageOf(i:u32)->vec2u{return vec2u(i&pagedShadow.poolRowMask,i>>pagedShadow.poolRowShift);}

/** A page table entry: [0:9] phys X, [10:19] phys Y, [20:25] coarser levels, b30 drawable, b31 mapped at some level. */
struct PagedShadowTableEntry{
 physicalAddress:vec2u,
 coarserLevels:u32,
 anyLevelMapped:bool,
 thisLevelDrawable:bool,
 thisLevelMapped:bool,
}
fn pagedShadowPackTableEntry(physicalAddress:vec2u,validForRendering:bool)->u32{
 return (physicalAddress.y<<10u)|physicalAddress.x
  |select(PAGED_SHADOW_ENTRY_MAPPED_BIT,PAGED_SHADOW_ENTRY_MAPPED_BIT|PAGED_SHADOW_ENTRY_DRAWABLE_BIT,validForRendering);
}
/** Hierarchical pointer to a coarser mapped page, never valid for rendering (FillCoarserFallbacks). */
fn pagedShadowPackFallbackEntry(physicalAddress:vec2u,coarserLevels:u32)->u32{
 return PAGED_SHADOW_ENTRY_MAPPED_BIT|(coarserLevels<<PAGED_SHADOW_ENTRY_COARSER_SHIFT)|(physicalAddress.y<<10u)|physicalAddress.x;
}
fn pagedShadowUnpackTableEntry(v:u32)->PagedShadowTableEntry{
 var r:PagedShadowTableEntry;
 r.physicalAddress=vec2u(v&0x3FFu,(v>>10u)&0x3FFu);
 r.coarserLevels=(v>>PAGED_SHADOW_ENTRY_COARSER_SHIFT)&PAGED_SHADOW_ENTRY_COARSER_MASK;
 r.anyLevelMapped=(v&PAGED_SHADOW_ENTRY_MAPPED_BIT)!=0u;
 r.thisLevelDrawable=(v&PAGED_SHADOW_ENTRY_DRAWABLE_BIT)!=0u;
 r.thisLevelMapped=r.anyLevelMapped&&r.coarserLevels==0u;
 return r;
}

/** Linear index of page-table / page-request-flags texel (one mip). */
fn pagedShadowTableIndex(t:vec2u)->u32{return t.y*pagedShadow.pageTableSize.x+t.x;}
/** Linear index of page-marks texel at hierarchical mip m (texel already in mip m space). */
fn pagedShadowPageMarkIndex(t:vec2u,m:u32)->u32{return pagedShadowMarkMipOffset(m)+t.y*(pagedShadow.pageTableSize.x>>m)+t.x;}
fn pagedShadowPageMarkInBounds(t:vec2u,m:u32)->bool{return all(t<(pagedShadow.pageTableSize>>vec2u(m)));}
/** Linear index of receiver-cover texel at mip m (2x the page table resolution at mip 0). */
fn pagedShadowCoverIndex(t:vec2u,m:u32)->u32{return pagedShadowCoverMipOffset(m)+t.y*(pagedShadow.coverSize.x>>m)+t.x;}
fn pagedShadowCoverInBounds(t:vec2u,m:u32)->bool{return all(t<(pagedShadow.coverSize>>vec2u(m)));}
`,
)

/**
 * A map's table in the global one, from its handle's origin and finest mip (`tableBlocks.ts`): mip
 * `mipLevel`'s first entry, and a page's. A table holds the mips from its finest on.
 */
export const PAGED_SHADOW_TABLE_ORIGIN_WGSL = wgslBlock(
  'PAGED_SHADOW_TABLE_ORIGIN_WGSL',
  [PAGED_SHADOW_HANDLE_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL, lowHalf, highHalf],
  `
fn pagedShadowTableLevelOrigin(h:PagedShadowHandle,mipLevel:u32)->PagedShadowTableLevel{
 let o=h.tableOrigin;
 return PagedShadowTableLevel(vec2u(lowHalf(o),highHalf(o))+pagedShadowMipTailOffset(mipLevel,h.finestMip));
}
fn pagedShadowTableEntryOf(h:PagedShadowHandle,level:u32,pageAddress:vec2u)->PagedShadowTableCell{
 return pagedShadowTableEntryAt(pagedShadowTableLevelOrigin(h,level),level,pageAddress);
}
`,
)

/** Page lookups, through the module's `pagedShadowPageTableLoad(index:u32)->u32` (`pagedShadowBindingsWgsl`). */
export const PAGED_SHADOW_PAGE_LOOKUP_WGSL = wgslBlock(
  'PAGED_SHADOW_PAGE_LOOKUP_WGSL',
  [
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TABLE_ORIGIN_WGSL,
  ],
  `
/** The entry's word, undecoded: what a reader keeps to decode it again. */
fn pagedShadowTableWord(o:PagedShadowTableCell)->u32{return pagedShadowPageTableLoad(pagedShadowTableIndex(o.tableXY));}
fn pagedShadowTableEntryAtOffset(o:PagedShadowTableCell)->PagedShadowTableEntry{return pagedShadowUnpackTableEntry(pagedShadowTableWord(o));}
struct PagedShadowLocalPage{
 valid:bool,
 coarserLevels:u32,
 mapTexelXY:vec2u,
 mapTexelPos:vec2f,
 poolTexel:vec2u,
}
/** The best-resolution mapped page at a UV, following the coarser-level count (local lights). */
fn pagedShadowLocalPageAt(h:PagedShadowHandle,mapUvAt:vec2f,finestMip:u32)->PagedShadowLocalPage{
 let vPage=vec2u(mapUvAt*f32(PAGED_SHADOW_LEVEL0_PAGES));
 return pagedShadowLocalPageFrom(pagedShadowTableWord(pagedShadowTableEntryOf(h,finestMip,vPage>>vec2u(finestMip))),mapUvAt,finestMip);
}
/** \`pagedShadowLocalPageAt\` of the entry word \`word\` read at mip \`finestMip\`. */
fn pagedShadowLocalPageFrom(word:u32,mapUvAt:vec2f,finestMip:u32)->PagedShadowLocalPage{
 let e=pagedShadowUnpackTableEntry(word);
 var r:PagedShadowLocalPage;
 r.valid=e.anyLevelMapped;
 r.coarserLevels=e.coarserLevels+finestMip;
 r.mapTexelPos=mapUvAt*f32(pagedShadowTexelsAtLevel(r.coarserLevels));
 r.mapTexelXY=vec2u(r.mapTexelPos);
 r.poolTexel=e.physicalAddress*PAGED_SHADOW_PAGE_TEXELS+(r.mapTexelXY&vec2u(PAGED_SHADOW_PAGE_TEXEL_MASK));
 return r;
}
`,
)

/**
 * The shared structs. Their WGSL storage layout is the host's stride:
 * PagedShadowPoolPageInfo 24 bytes (flags 0, lastWantedStamp 4, mapId 8,
 * mipLevel 12, pageAddress 16), PagedShadowNextMap 16 bytes (flags 0, nextMapId 4,
 * pageShift 8).
 */
export const PAGED_SHADOW_STRUCTS_WGSL = wgslBlock(
  'PAGED_SHADOW_STRUCTS_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  `
struct PagedShadowPoolPageInfo{
 flags:u32,
 lastWantedStamp:u32,
 mapId:u32,
 mipLevel:u32,
 pageAddress:vec2u,
}
struct PagedShadowNextMap{
 flags:u32,
 nextMapId:i32,
 pageShift:vec2i,
}
/** The mip level of a local light's footprint (extraBias >= 0). */
fn pagedShadowLocalMipLevel(footprint:f32,mapBias:f32,pressureBias:f32,extraBias:f32)->u32{
 let mipLevelFloat=log2(footprint)+mapBias+pressureBias+extraBias;
 var mipLevel=u32(max(floor(mipLevelFloat),0.0));
 mipLevel=min(mipLevel,PAGED_SHADOW_MIPS-1u);
 return mipLevel;
}
`,
)
