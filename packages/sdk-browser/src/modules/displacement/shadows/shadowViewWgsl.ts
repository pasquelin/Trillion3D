import { wgslBlock, wgslVariants } from '../../../../../math/src/wgsl/decl.ts'
import { transformHalfExtent } from '../../../../../math/src/wgsl/geometry.ts'
import { BOX3 } from '../patchWgsl.ts'
import { TESS_VIEW } from '../viewWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_BOX_VIEW_WGSL,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
  PAGED_SHADOW_VIEW_LENS_WGSL,
} from '../../shadows/pagedShadow/engine.ts'
import {
  PAGED_SHADOW_PROJECTION_RECORD_WGSL,
  pagedShadowShiftedToClip,
} from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'

/**
 * THE VIEW OF A SHADOW MAP WINDOW, for the patches of a displaced surface (`TessView`): a record of
 * the raster (`pagedShadowRenderCull`) names the map view that draws it — its projection record, `raw`, and
 * its mip — and the window of pages of that mip it draws.
 *
 * `pagedShadowTessView`: the matrix taking the world to the map's clip space, its translation folded in; the
 * direction depth is measured along (the weight row of the matrix: a perspective view's weight is its
 * depth) and the point it is zero at, the light; the near plane, taken from the projection's depth
 * terms; and the pixels a unit subtends at depth one per pixel an edge may span — the projection's
 * scale over the map's mip, in pixels, over the cut's threshold (`tu.edgesPerPixel`), times the
 * shadow maps' level-of-detail scale (`tu.lodScale`, from `shadowLodScale`), which also scales the
 * fade distance. An orthographic view (a sun's) has no depth to scale by.
 *
 * `pagedShadowTessRecordOf`: what every kernel that judges or draws a patch starts from, for the record
 * that names it (`PagedShadowTessRecord`): its page, the page's displacement record, its map view's
 * projection record and the view (`pagedShadowTessView`, at the record's mip); where the program wires a
 * world position offset, it also sets the level the offset is judged by (`wpoThreshold`) from that
 * projection. The program declares `pages` and the page geometry, `displacementOf` and the maps'
 * projections (`pagedShadowProjectionData`).
 *
 * `pagedShadowPatchRecordOf`: what a record gives every patch of its surface, worked out once for it (`PagedShadowPatchRecord`).
 * `pagedShadowPatchBox` and `pagedShadowTessOnWindow`: a patch's box — in a row's local space, `world` its placement — in
 * the map's view by the render cull's own test of a caster's box (`pagedShadowBoxInView`), and whether it reaches the
 * window the record draws: its pixels at the record's mip against the window's. A patch past the map's
 * frustum, or off the window, is gone. The program declares `tu`.
 */
export const PAGED_SHADOW_TESS_VIEW_WGSL = wgslBlock(
  'PAGED_SHADOW_TESS_VIEW_WGSL',
  [
    TESS_VIEW,
    BOX3,
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PROJECTION_RECORD_WGSL,
    pagedShadowShiftedToClip,
    PAGED_SHADOW_BOX_VIEW_WGSL,
    PAGED_SHADOW_VIEW_LENS_WGSL,
    transformHalfExtent,
    PAGED_SHADOW_RENDER_RECORD_WGSL,
  ],
  `/** The view of a map whose record is \`raw\` and whose lens at the mip drawn is \`lens\` (\`pagedShadowViewLens\`); the dicing,
 *  which holds the lens apart (\`WINDOW_VIEW_WORDS\`), reads it so. */
fn pagedShadowTessViewWith(raw:PagedShadowProjectionRecord,lens:PagedShadowViewLens)->TessView{
 let shift=raw.originShiftHigh+raw.originShiftLow;
 var clip=raw.shiftedToMapUv;
 clip[3]=raw.shiftedToMapUv*vec4f(shift,1.0);
 return TessView(clip,vec3f(clip[0].w,clip[1].w,clip[2].w),-shift,lens.near,lens.focal*tu.edgesPerPixel*tu.lodScale,lens.perspective);
}
fn pagedShadowTessView(raw:PagedShadowProjectionRecord,mip:u32)->TessView{return pagedShadowTessViewWith(raw,pagedShadowViewLens(raw.lightViewToClip,mip));}
// What a record gives every patch of its surface, worked out once for the record: the map's matrices and shift, whether it cuts at a near plane, and the
// record's window of pages at its mip, as a rect of the map's pixels.
struct PagedShadowPatchRecord{viewToClip:mat4x4f,toClip:mat4x4f,shift:vec3f,ortho:bool,nearClip:bool,level:i32,first:vec2i,last:vec2i,}
fn pagedShadowPatchRecordOf(raw:PagedShadowProjectionRecord,record:vec4u)->PagedShadowPatchRecord{
 let level=i32(PAGED_SHADOW_LEVEL0_TEXELS>>pagedShadowRecordMip(record));
 let first=vec2i(pagedShadowRecordFirstPage(record))*i32(PAGED_SHADOW_PAGE_TEXELS);
 let last=(vec2i(pagedShadowRecordLastPage(record))+vec2i(1))*i32(PAGED_SHADOW_PAGE_TEXELS)-vec2i(1);
 return PagedShadowPatchRecord(raw.lightViewToClip,pagedShadowShiftedToClip(raw.shiftedToMapUv),raw.originShiftHigh+raw.originShiftLow,raw.lightViewToClip[3][3]>=1.0,!pagedShadowRecordNoNearClip(record),level,first,last);
}
// A patch's box in a map's view: the box in the map's clip space by the render cull's own test of a caster's box, and
// its centre and half extents in the map's shifted space, which the occlusion test projects again under the previous view.
struct PagedShadowPatchBox{cull:PagedShadowBoxInView,center:vec3f,extent:vec3f,}
fn pagedShadowPatchBox(box:Box3,world:mat4x4f,rec:PagedShadowPatchRecord)->PagedShadowPatchBox{
 let extent=transformHalfExtent(world,0.5*(box.hi-box.lo));
 let center=(world*vec4f(0.5*(box.lo+box.hi),1.0)).xyz+rec.shift;
 let point=pagedShadowBoxCullPoint(center,extent,rec.ortho,rec.nearClip);
 return PagedShadowPatchBox(pagedShadowBoxInView(rec.toClip*vec4f(point,1.0),rec.toClip[0],rec.toClip[1],rec.toClip[2],extent,rec.viewToClip,rec.ortho,rec.nearClip),center,extent);
}
fn pagedShadowTessOnWindow(placed:PagedShadowPatchBox,rec:PagedShadowPatchRecord)->bool{
 if(!placed.cull.inMapView){return false;}
 let pixels=pagedShadowRectPixels(vec4i(0,0,rec.level,rec.level),placed.cull);
 return all(pixels.xy<=rec.last)&&all(pixels.zw>=rec.first);
}
`,
)

/** The start of a kernel that judges or draws a patch (`pagedShadowTessRecordOf`), for a program that wires
 *  a world position offset (`wpo`) or not. */
export const pagedShadowTessRecordWgsl = wgslVariants((wpo: boolean) =>
  wgslBlock(
    wpo ? 'PAGED_SHADOW_TESS_RECORD_WPO_WGSL' : 'PAGED_SHADOW_TESS_RECORD_WGSL',
    [PAGED_SHADOW_TESS_VIEW_WGSL],
    `struct PagedShadowTessRecord{page:PageInfo,rec:DisplacementRecord,raw:PagedShadowProjectionRecord,view:TessView,}
fn pagedShadowTessRecordOf(record:vec4u)->PagedShadowTessRecord{
 let page=pages[record.x];
 let raw=pagedShadowProjectionData[pagedShadowRecordMap(record)];
${wpo ? ' wpoThreshold=raw.wpoThreshold;\n' : ''} return PagedShadowTessRecord(page,displacementOf(page),raw,pagedShadowTessView(raw,pagedShadowRecordMip(record)));
}`,
  ),
)
