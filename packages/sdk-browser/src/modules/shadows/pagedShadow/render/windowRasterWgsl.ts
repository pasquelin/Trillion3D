import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGE_INFO_WGSL } from '../../../../visibility/shader/pageWgsl.ts'
import { FLAG_BACK } from '../../../../visibility/types.ts'
import { PAGED_SHADOW_PAGE_TEXELS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { PAGED_SHADOW_CASTER_PROJECTION_WGSL } from './renderCasterWgsl.ts'
import {
  PAGED_SHADOW_RENDER_NO_PAGE_WGSL,
  PAGED_SHADOW_RENDER_WINDOW_WGSL,
} from './renderRasterWgsl.ts'
import { PAGED_SHADOW_RENDER_RECORD_WGSL } from './renderParamsWgsl.ts'
import { PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'

/**
 * THE WINDOW THE SOFTWARE RASTER DRAWS ON, shared by its two users: the casters' records
 * (`renderSoftwareWgsl.ts`) and the displaced surfaces' patches (`../../../displacement/shadows/shadowDiceWgsl.ts`). It owns the group's
 * state — the record the group rasters (`swGroup`, read by its first lane), its map's view for each lane (`swRaw`) and the pool origin
 * of each page of the window (`swPool`, `SW_SIDE` pages a side; the page's physical address, x | y << 16, or `PAGED_SHADOW_RENDER_NO_PAGE`
 * where it is not one to draw or past the record's rect: the group's page table cache) —, the frame the setup rasters on, a world
 * point's clip position on the record's window as the hardware raster's vertex places it (`pagedShadowSoftwarePlace`), and the write of a
 * covered pixel (`pagedShadowSoftwarePixelText`).
 */
export const PAGED_SHADOW_SOFTWARE_WINDOW_FRAME = wgslFn(
  'rasterViewport',
  [],
  `fn rasterViewport()->vec2f{return vec2f(${PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE * PAGED_SHADOW_PAGE_TEXELS}.0);}`,
)

/** @internal The slots of the group's table of page origins: the window's pages, `SW_SIDE` a side. */
export const PAGED_SHADOW_SOFTWARE_SLOTS =
  PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE * PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE

/** The group's state and the placing of a point on the window (see above). */
export const PAGED_SHADOW_SOFTWARE_PLACE_WGSL = wgslBlock(
  'PAGED_SHADOW_SOFTWARE_PLACE_WGSL',
  [
    PAGE_INFO_WGSL,
    PAGED_SHADOW_CASTER_PROJECTION_WGSL,
    PAGED_SHADOW_PROJECTION_RECORD_WGSL,
    PAGED_SHADOW_RENDER_NO_PAGE_WGSL,
    PAGED_SHADOW_RENDER_RECORD_WGSL,
    PAGED_SHADOW_RENDER_WINDOW_WGSL,
  ],
  `const SW_SIDE:u32=${PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE}u;
const SW_SLOTS:u32=${PAGED_SHADOW_SOFTWARE_SLOTS}u;
var<workgroup> swGroup:vec4u;
var<workgroup> swPool:array<u32,SW_SLOTS>;
var<private> swRaw:PagedShadowProjectionRecord;
/** A world point's clip position on the window, its clip depth moved toward the light by 'depthLift' (the draw bias times the depth the map spans per unit of distance) over its clip w. */
fn pagedShadowSoftwarePlaceLifted(world:vec3f,depthLift:f32)->vec4f{
 let shifted=pagedShadowRenderShifted(swRaw,world);
 var clip=pagedShadowRenderClip(swRaw,shifted);
 clip.z-=select(0.0,depthLift/clip.w,clip.w>0.0);
 return pagedShadowRenderWindowAt(clip,swGroup,${PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE}u);
}
fn pagedShadowSoftwarePlace(world:vec3f)->vec4f{return pagedShadowSoftwarePlaceLifted(world,0.0);}
/** The sides the setup reads of a row: its back-side flag left out, as the record's swapped bit
 *  holds it with the placement's mirroring (\`pagedShadowRenderSwapped\`), a two-sided row's kept. */
fn pagedShadowSoftwareSides(page:PageInfo)->PageInfo{var p=page;p.flags&=~${FLAG_BACK}u;return p;}`,
)

/**
 * A covered pixel of the record's window (`writePixel`, the one the setup's rasters call —
 * `../../../../visibility/raster/clusterWgsl.ts`): on a page of it that is one to draw, kept by the program's
 * `pixelKeeps(t, pixel, c, texel, slice, depth)` (the casters' masked rows are cut here; the patches' are cut at their vertices and keep
 * every pixel), its depth joins the texel of its layer's slice — the bound one, or where `merged` the dynamic or the static one
 * by the record — by `atomicMax` (`pagedShadowRenderJoin`'s rule). With `overdraw` the texel is counted first (`pagedShadowOverdrawAdd`), as the hardware fragment counts it (`pagedShadowRenderCount`): every covered pixel of a page that is one to draw.
 */
export const pagedShadowSoftwarePixelText = (merged: boolean, overdraw = false) => /* wgsl */ `
fn writePixel(t:Tri,pixel:vec2i,c:vec3f,mode:u32){
 if(pixel.x>t.maxPixel.x||pixel.y>t.maxPixel.y){return;}
 let local=vec2u(pixel)>>vec2u(PAGED_SHADOW_LOG2_PAGE);
 let origin=swPool[local.y*SW_SIDE+local.x];
 if(origin==PAGED_SHADOW_RENDER_NO_PAGE){return;}
 let texel=vec2u(origin&0xFFFFu,origin>>16u)*PAGED_SHADOW_PAGE_TEXELS+(vec2u(pixel)&vec2u(PAGED_SHADOW_PAGE_TEXEL_MASK));
 ${overdraw ? 'pagedShadowOverdrawAdd(texel);\n ' : ''}let slice=${merged ? 'select(0u,pagedShadow.staticSlice,pagedShadowRecordStatic(swGroup)!=0u)' : '0u'};
 let depth=pagedShadowRenderDepth(t.depth.x+t.depth.y*c.y+t.depth.z*c.z);
 if(!pixelKeeps(t,pixel,c,texel,slice,depth)){return;}
 pagedShadowPoolAtomicMax(texel,slice,depth);
}
`
