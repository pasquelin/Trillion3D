/**
 * THE SHADOW RASTER'S DRAW: the records the cull emitted, sorted by tier (`renderBinWgsl.ts`), drawn
 * by the hardware raster a window at a time, as the reference's hardware raster draws a visible
 * cluster over its raster window: a viewport of `PAGED_SHADOW_RENDER_WINDOW_PAGES` pages a side, the record's
 * first page at its corner, into a dummy attachment of that size
 * (`renderTarget`): WebGPU has no 16384-wide viewport without a 16384² attachment. Each fragment finds
 * its page of the window and translates its pixel through the page table, drawn only on a page of the
 * record's rect that is a page to draw at this level, then joins the pool by a 32-bit
 * `atomicMax` — a static caster's into slice 0 as well.
 *
 * One non-indexed `drawIndirect` per corner tier (vertex pulling, `pagedShadowRenderArgsBin`): a tier's
 * pipeline draws `PAGED_SHADOW_RENDER_CORNERS` corners a record (an override), vertex k of record p being
 * `vertex_index` p · corners + k of one instance; corners past a row's own and the corners of a
 * tessellated record (bit 23) output a point no rasterizer covers.
 *
 * Face culling: the mesh's cull mode, by the rasterizer (`cullMode: 'back'`, `frontFace: 'ccw'`): each
 * vertex emits its triangle in the winding that makes a face toward the light counter-clockwise on
 * the framebuffer, the record's swapped bit (`pagedShadowRenderSwapped`, decided once a candidate and map by
 * the cull). A two-sided row (`FLAG_DOUBLE`) is in a tier of its own family (`pagedShadowRenderTierOf`),
 * whose pipelines cull no face (`cullMode: 'none'`): its corners are drawn once, in either winding.
 * A vertex decodes its own corner alone.
 *
 * Depth: a clipmap level has no near clip (`pagedShadowRecordNoNearClip`): its vertex hands the rasterizer
 * z = w / 2, so that the hardware never clips on depth, and the map's own clip position in `clip`;
 * the fragment's depth is the interpolated ratio of its z and w, clamped to [0,1].
 *
 * Masked materials keep the engine's cutout (`maskKeep`, the depth material's clip) at the paged shadow map
 * texel's derivatives, its dither at the map's own pixel (`pagedShadowRenderMapPixel`), whatever page holds
 * the texel; an unmasked row, which `maskKeep` keeps whole, is told by a flat word and reads no page. The depth itself is the interpolated clip z / w, clamped to [0,1] before the
 * bitcast, and joins the pool's word only where it is greater (`pagedShadowPoolAtomicMax`). A masked row is
 * tested against the depth the pool already holds before its cutout is evaluated
 * (`pagedShadowRenderBeats`): a fragment that cannot win evaluates no material.
 *
 * Group 0 = the engine's shadow page group (`lighting/shadows/casters/pageGroup.ts`, the visibility
 * layout less flags / uniform / instances / slot offsets). Group 1: 0 the sorted records (vertex),
 * 1 projection data (vertex), 2.. pool slices (fragment, atomic), then the page table (fragment) and
 * the uniforms (both stages).
 */
import { PAGED_SHADOW_CASTER_PROJECTION_WGSL } from './renderCasterWgsl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGE_GEOMETRY_WGSL, UV_READ } from '../../../../visibility/shader/pageGeometryWgsl.ts'
import { maskUvWgsl } from '../../../../visibility/shader/pageUvSetWgsl.ts'
import { VIS_BINDINGS } from '../../../../gpu/bind/bindLayout.ts'
import {
  PAGE_BINDING,
  PAGE_INFO_WGSL,
  maskKeepWgsl,
} from '../../../../visibility/shader/pageWgsl.ts'
import { FLAG_MASK } from '../../../../visibility/types.ts'
import {
  maskAlphaWgsl,
  SHADOW_TILE_POOL_WGSL,
  materialDeclarations,
  SHADOW_COLOR_SAMPLE_WGSL,
} from '../../../../materials/virtual/wgsl.ts'
import { DRAW_BIAS_CLIP_WGSL } from '../../classic/atlas/atlasTileWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { type PagedShadowBindingSpec, pagedShadowBindingsWgsl } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { NO_MASKS, maskKnowsPixel, type MaskSet } from '../../../../materials/graph/maskProgram.ts'
import { NO_WPO, type WpoSet } from '../../../../materials/graph/wpoProgram.ts'
import { wpoGraphWgsl } from '../../../../visibility/shader/wpoGraphWgsl.ts'
import { PAGED_SHADOW_RENDER_RECORD_WGSL } from './renderParamsWgsl.ts'
import {
  PAGED_SHADOW_RENDER_WINDOW_PAGES,
  PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'

/** Group 1 of the raster: projection data (vertex) at 1, the pool (fragment, atomic) from 2, the
 *  page table (fragment) after it, the uniforms (both stages) last. */
export const PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'projectionData', binding: 1 },
]
/** @internal Read by rasterSkips.test.ts and resources.test.ts. */
export const PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'pagePool', binding: 2, access: 'atomic' },
  { resource: 'pageTable', binding: 4 },
]
/** The overdraw slice the fragment counts into (6 is the classic atlas' depth bias, in the vertex stage). */
const PAGED_SHADOW_RENDER_RASTER_OVERDRAW_SPEC: PagedShadowBindingSpec = {
  resource: 'overdrawSlice',
  binding: 7,
  access: 'atomic',
}
/** The fragment's tables of a pool `layout`: the pool and the page table, and with the overdraw view the slice of counts. */
export const pagedShadowRenderFragmentSpecs = (layout: PagedShadowLayout): readonly PagedShadowBindingSpec[] =>
  layout.overdraw
    ? [...PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS, PAGED_SHADOW_RENDER_RASTER_OVERDRAW_SPEC]
    : PAGED_SHADOW_RENDER_RASTER_FRAGMENT_SPECS
export const PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 5 },
]

/** A clip position on the map placed on a record's window (`pagedShadowRenderWindowAt`): the hardware
 *  raster's, `PAGED_SHADOW_RENDER_WINDOW_PAGES` pages a side, and the software raster's,
 *  `PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE` (`renderSoftwareWgsl.ts`). */
export const PAGED_SHADOW_RENDER_WINDOW_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_WINDOW_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_RENDER_RECORD_WGSL],
  `/** A clip position on the map placed on record \`r\`'s window of \`side\` pages a side: the virtual
 *  pixel of its mip, its first page at the viewport's corner. */
fn pagedShadowRenderWindowAt(clip:vec4f,r:vec4u,side:u32)->vec4f{
 let s=f32(PAGED_SHADOW_LEVEL0_TEXELS>>pagedShadowRecordMip(r))/f32(side*PAGED_SHADOW_PAGE_TEXELS/2u);
 let first=vec2f(pagedShadowRecordFirstPage(r))*(2.0/f32(side));
 return vec4f(clip.x*s-clip.w*(first.x+1.0),clip.w*(first.y+1.0)-clip.y*s,clip.z,clip.w);
}
/** The hardware raster's window: \`PAGED_SHADOW_RENDER_WINDOW_PAGES\` pages a side. */
fn pagedShadowRenderWindowPosition(clip:vec4f,r:vec4u)->vec4f{return pagedShadowRenderWindowAt(clip,r,${PAGED_SHADOW_RENDER_WINDOW_PAGES}u);}
/** The position the hardware raster is given for a clip position: its window position, at z = w / 2
 *  for a record with no near clip (\`pagedShadowRecordNoNearClip\`), so that no depth clips it. */
fn pagedShadowRenderRasterPosition(clip:vec4f,r:vec4u)->vec4f{
 let p=pagedShadowRenderWindowPosition(clip,r);
 return select(p,vec4f(p.xy,0.5*p.w,p.w),pagedShadowRecordNoNearClip(r));
}
/** The map's own pixel at mip \`mip\` of a position on the map (before \`pagedShadowRenderRasterPosition\`
 *  places it on a window): the position a masked caster's dither is anchored on, whatever page holds
 *  the texel. \`clip\` is the map's UV times w (\`pagedShadowRenderClip\`), so its divide is the map's UV, y
 *  already down, the same pixel the software raster anchors on for a perspective map too. */
fn pagedShadowRenderMapPixel(clip:vec4f,mip:u32)->vec2f{
 let size=f32(PAGED_SHADOW_LEVEL0_TEXELS>>mip);
 return clip.xy/clip.w*(size-1.0)+0.5;
}`,
)

/** What a vertex stage hands the depth fragment (`pagedShadowRenderFs`), the tiers' and the voxels' alike,
 *  the position a dropped corner takes, the placing of a clip position on a record's window and the
 *  window as the fragment reads it. */
export const PAGED_SHADOW_RENDER_OUT_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_OUT_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_RENDER_RECORD_WGSL, PAGED_SHADOW_RENDER_WINDOW_WGSL],
  `struct PagedShadowRenderOut{
 @builtin(position) position:vec4f,
 @location(0) @interpolate(flat) row:u32,
 @location(1) uv:vec2f,
 /** The window (\`pagedShadowRenderWindowOf\`). */
 @location(2) @interpolate(flat) window:vec3u,
 /** The map's clip position, before it is placed on the window: its z / w is the depth, its x and y
  *  the map's pixel (\`pagedShadowRenderMapPixel\`). */
 @location(3) clip:vec4f,
 /** Whether the row is masked (\`maskKeep\` keeps every fragment of another). */
 @location(4) @interpolate(flat) masked:u32,
}
/** A dropped corner: every corner of a dropped triangle lands on this one point outside the
 *  viewport, a zero-area triangle no rasterizer covers (a NaN constant does not compile in Tint). */
fn pagedShadowRenderNan()->vec4f{return vec4f(-4.0,-4.0,0.5,1.0);}
/** The window record \`r\` draws, as its fragment reads it: the page table's index of its first page
 *  (the bin put it in the record's \`w\`), whether it draws the static layer (bit 0) and its mip (the
 *  bits above), and the pages its rect spans past the first (\`pagedShadowRecordExtent\`). */
fn pagedShadowRenderWindowOf(r:vec4u)->vec3u{
 return vec3u(r.w,pagedShadowRecordStatic(r)|(pagedShadowRecordMip(r)<<1u),pagedShadowRecordExtent(r));
}
/** The mip of a window (\`pagedShadowRenderWindowOf\`). */
fn pagedShadowRenderWindowMip(window:vec3u)->u32{return window.y>>1u;}
`,
)

/** The word a depth \`z\` joins the pool as: clamped to [0,1], its bits, which order as the floats do
 *  (non-negative): the hardware fragment's (\`pagedShadowRenderJoin\`) and the software raster's. And whether
 *  that word can join the pool at \`texel\` of \`slice\`: it is greater than the word already held, the
 *  only depth the join writes (\`pagedShadowPoolAtomicMax\`). A word only grows, so a depth that cannot win now
 *  never will: a masked row asks before it evaluates its cutout. */
export const PAGED_SHADOW_RENDER_DEPTH_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_DEPTH_WGSL',
  [],
  `fn pagedShadowRenderDepth(z:f32)->u32{return bitcast<u32>(clamp(z,0.0,1.0));}
fn pagedShadowRenderBeats(texel:vec2u,slice:u32,depth:u32)->bool{return depth>pagedShadowPoolLoad(texel,slice);}
`,
)

/** The pool address a page that is not one to draw takes: a window's table of origins holds it there. */
export const PAGED_SHADOW_RENDER_NO_PAGE_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_NO_PAGE_WGSL',
  [],
  'const PAGED_SHADOW_RENDER_NO_PAGE:u32=0xFFFFFFFFu;',
)

/** Where a page of a record's window lies in the pool: the hardware fragment's and the software raster's
 *  (`renderSoftwareWgsl.ts`) one lookup. */
export const PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL, PAGED_SHADOW_RENDER_NO_PAGE_WGSL],
  `/** The pool address of page \`local\` of the window whose first page is the page table's index \`first\`
 *  (the bin put it in the record's \`w\`), a row of the table apart: its physical address, x | y << 16,
 *  read from its page table word; \`PAGED_SHADOW_RENDER_NO_PAGE\` where it is not one to draw at its level. */
fn pagedShadowRenderPageOrigin(first:u32,local:vec2u)->u32{
 let entry=pagedShadowUnpackTableEntry(pagedShadowPageTableLoad(first+local.y*pagedShadow.pageTableSize.x+local.x));
 return select(PAGED_SHADOW_RENDER_NO_PAGE,entry.physicalAddress.x|(entry.physicalAddress.y<<16u),entry.thisLevelDrawable);
}
/** The same for slot \`slot\` of the record's software window (\`pagedShadowRenderWindowHas\`: one in the record's rect). */
fn pagedShadowRenderWindowOrigin(r:vec4u,slot:u32)->u32{
 let side=${PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE}u;
 return pagedShadowRenderPageOrigin(r.w,vec2u(slot%side,slot/side));
}
`,
)

/** The fragment's half of the window: a pixel's pool texel and the join of its depth. */
export const PAGED_SHADOW_RENDER_JOIN_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_JOIN_WGSL',
  [
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_RENDER_RECORD_WGSL,
    PAGED_SHADOW_RENDER_DEPTH_WGSL,
    PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL,
  ],
  `/** The pool texel of pixel \`pixel\` of \`window\` (\`pagedShadowRenderWindowOf\`), through the page table: none
 *  (false) where the pixel's page is out of the record's rect or is not one to draw at this level. */
fn pagedShadowRenderPoolTexel(window:vec3u,pixel:vec2f,texel:ptr<function,vec2u>)->bool{
 let p=vec2u(pixel);
 let local=p>>vec2u(PAGED_SHADOW_LOG2_PAGE);
 if(any(local>pagedShadowExtentPages(window.z))){return false;}
 let origin=pagedShadowRenderPageOrigin(window.x,local);
 if(origin==PAGED_SHADOW_RENDER_NO_PAGE){return false;}
 *texel=vec2u(origin&0xFFFFu,origin>>16u)*PAGED_SHADOW_PAGE_TEXELS+(p&vec2u(PAGED_SHADOW_PAGE_TEXEL_MASK));
 return true;
}
/** The slice of the pool the window's layer joins its depths to (\`staticSlice\` for the static layer):
 *  a static caster writes the static slice alone; the pages that drew it merge it into slice 0, what
 *  every reader samples, after the raster (\`pagedShadowMergePages\`). */
fn pagedShadowRenderSlice(window:vec3u)->u32{return select(0u,pagedShadow.staticSlice,(window.y&1u)!=0u);}
/** The word \`depth\` (\`pagedShadowRenderDepth\`) joined to the pool at \`texel\`, in the window's layer's slice. */
fn pagedShadowRenderJoin(window:vec3u,texel:vec2u,depth:u32){
 pagedShadowPoolAtomicMax(texel,pagedShadowRenderSlice(window),depth);
}
`,
)

/**
 * The draw counted at a pool texel (`pagedShadowRenderCount`), by the hardware fragment and the software raster, wherever a covered pixel lands on a page that is one to draw and before any test of
 * depth or cutout: one more draw of the texel in the overdraw slice (`overdrawSlice`) where the pool has one, nothing where it has not.
 */
export const pagedShadowRenderCountWgsl = (layout: PagedShadowLayout) =>
  wgslBlock(
    `pagedShadowRenderCountWgsl(${layout.overdraw})`,
    [],
    layout.overdraw
      ? 'fn pagedShadowRenderCount(texel:vec2u){pagedShadowOverdrawAdd(texel);}'
      : 'fn pagedShadowRenderCount(texel:vec2u){}',
  )

/** How a vertex stage places a record: the window it hands the fragment, the condition (if any) that drops the record whole, and the position of a clip position on the target. */
export interface RasterPlace {
  readonly window: string
  readonly position: string
  /** The clip position the fragment reads (before the placing), from `rawClip` and what the stage holds (`record`, `raw`, `page`, `h`, `id`, `world`); and the condition under which the stage reads the row's surface (normals, UVs). */
  readonly clip: string
  readonly surface: string
}
/** The pool's: the record's window of pages, none dropped, the depth bias of its map (`DRAW_BIAS_CLIP_WGSL`; none in a frame of paged shadow maps, whose atlas binding holds zeros). */
export const POOL_PLACE: RasterPlace = {
  window: 'pagedShadowRenderWindowOf(record)',
  position: 'pagedShadowRenderRasterPosition(clip,record)',
  clip: 'pagedShadowAtlasBiasedClip(rawClip,record,raw,page,h,id)',
  surface: 'pageSurfaceRead(page)||pagedShadowAtlasBiased(record)',
}

/** The vertex stage of the casters' draw, placing each record as `place` says. */
export const renderRasterVertex = (
  wpo: WpoSet,
  place: RasterPlace = POOL_PLACE,
) => /* wgsl */ `${PAGE_BINDING.indices}
${PAGE_BINDING.positions}
${PAGE_BINDING.pages}
${materialDeclarations()}
@group(1) @binding(0) var<storage,read> pagedShadowRenderRecords:array<vec4u>;
/** The corners a record of this pipeline's tier draws (\`PAGED_SHADOW_RENDER_TIER_CORNERS << tier\`). */
override PAGED_SHADOW_RENDER_CORNERS:u32=96u;
@vertex fn pagedShadowRenderVs(@builtin(vertex_index) vertexIndex:u32)->PagedShadowRenderOut{
 let record=pagedShadowRenderRecords[vertexIndex/PAGED_SHADOW_RENDER_CORNERS];
 let recordCorner=vertexIndex%PAGED_SHADOW_RENDER_CORNERS;
 var out:PagedShadowRenderOut;
 out.row=record.x;out.uv=vec2f(0.0);out.window=${place.window};out.clip=vec4f(0.0);
 // A tessellated record's triangles are not drawn: its patches are (\`pagedShadowTessellatedVs\`).
 if(pagedShadowRecordTessellated(record)){out.position=pagedShadowRenderNan();return out;}
 let page=pages[record.x];
 out.masked=page.flags&${FLAG_MASK}u;
 if(recordCorner>=page.indexCount){out.position=pagedShadowRenderNan();return out;}
 let raw=pagedShadowProjectionData[pagedShadowRecordMap(record)];
${wpo.programs.length ? ' // The map decides whether the offset of an object is drawn in it (`wpoAllowed`).\n wpoThreshold=raw.wpoThreshold;\n' : ''} let h=pageHeaderFor(page,${place.surface});
 let tri=pageTriangle(page,h,recordCorner/3u);
 var corner=recordCorner%3u;
 if(corner!=0u&&pagedShadowRecordSwapped(record)){corner=3u-corner;}
 let id=select(select(tri.z,tri.y,corner==1u),tri.x,corner==0u);
 let world=pagedShadowRenderWorld(page,h,id);
 // Translated world of the PAGED_SHADOW view, then its clip, placed on the record's window.
 let shifted=pagedShadowRenderShifted(raw,world);
 let rawClip=pagedShadowRenderClip(raw,shifted);
 let clip=${place.clip};
 out.position=${place.position};out.clip=clip;
 // The fragment's cutout reads the UV of a masked row alone (\`maskKeep\`).
 if((page.flags&${UV_READ}u)==${UV_READ}u){out.uv=pageMaskUv(page,h,id);}
 return out;
}`

const renderRasterFragment = (masks: MaskSet) => /* wgsl */ `
/** The depth fragment: its page and pool texel and the material clip of a masked row, then an atomic
 *  max into the pool. */
@fragment fn pagedShadowRenderFs(in:PagedShadowRenderOut){
 let gx=dpdx(in.uv);let gy=dpdy(in.uv);
 var texel:vec2u;
 if(!pagedShadowRenderPoolTexel(in.window,in.position.xy,&texel)){discard;}
 pagedShadowRenderCount(texel);
 let depth=pagedShadowRenderDepth(in.clip.z/in.clip.w);
 // A masked row evaluates its cutout only for a depth that can win.
 if(in.masked!=0u&&!pagedShadowRenderBeats(texel,pagedShadowRenderSlice(in.window),depth)){discard;}
 if(in.masked!=0u&&!${
   maskKnowsPixel(masks)
     ? 'maskKeepAt(pages[in.row],in.uv,1.0,gx,gy,pagedShadowRenderMapPixel(in.clip,pagedShadowRenderWindowMip(in.window)))'
     : 'maskKeep(pages[in.row],in.uv,1.0,gx,gy)'
 }){discard;}
 pagedShadowRenderJoin(in.window,texel,depth);
}`

/** The depth fragment and vertex of the casters' draw; a surface whose graph wires an `opacityMask` is
 *  cut by the graph's mask at the texel (`masks`), dithered where its surface asks (`maskKeepAt`, at
 *  the map's virtual pixel), and one that wires a `worldPositionOffset` casts the shadow of the
 *  vertices it moves (`wpo`). */
export const pagedShadowRenderRasterWgsl = (
  layout: PagedShadowLayout,
  masks: MaskSet = NO_MASKS,
  wpo: WpoSet = NO_WPO,
) =>
  wgslProgram(
    /* wgsl */ `
${renderRasterVertex(wpo)}${renderRasterFragment(masks)}
`,
    [
      PAGED_SHADOW_RENDER_OUT_WGSL,
      PAGED_SHADOW_RENDER_JOIN_WGSL,
      PAGE_INFO_WGSL,
      PAGED_SHADOW_CASTER_PROJECTION_WGSL,
      SHADOW_TILE_POOL_WGSL,
      SHADOW_COLOR_SAMPLE_WGSL,
      maskKeepWgsl(maskAlphaWgsl(true, SHADOW_TILE_POOL_WGSL), masks),
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      DRAW_BIAS_CLIP_WGSL,
      pagedShadowBindingsWgsl(1, PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS, layout),
      pagedShadowRenderCountWgsl(layout),
      pagedShadowBindingsWgsl(1, pagedShadowRenderFragmentSpecs(layout), layout),
      pagedShadowBindingsWgsl(1, PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS, layout),
      PAGE_GEOMETRY_WGSL,
      maskUvWgsl(VIS_BINDINGS.normals),
      ...(wpo.programs.length ? [wpoGraphWgsl(wpo)] : []),
    ],
  )
