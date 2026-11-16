import { wgslBlock, wgslVariants } from '../../../../../math/src/wgsl/decl.ts'
import { OCCLUSION_MAIN, OCCLUSION_NONE } from '../../../visibility/tessellation/contract.ts'
import {
  binMarksWgsl,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
  pagedShadowOcclusionHiddenWgsl,
} from '../../shadows/pagedShadow/engine.ts'
import { PAGED_SHADOW_TESS_VIEW_WGSL } from './shadowViewWgsl.ts'

/** The group the occlusion's textures are bound at in the tessellation's programs: the pyramid, the kept page table, the marks and the stale rects. */
const PAGED_SHADOW_TESS_OCCLUSION_GROUP = 3

/**
 * THE SIGHT OF A SHADOW PATCH (`pagedShadowPatchHidden`, over what its record gives all its patches, `pagedShadowPatchSightOf`), the occlusion test of a patch by its map's pyramid, the render cull's own test of a
 * caster (`../../shadows/pagedShadow/occlusion/occlusionTestWgsl.ts`) on the patch's box (`pagedShadowPatchBox`, `shadowViewWgsl.ts`): the main pass (`OCCLUSION_MAIN`)
 * tests the box, at the placement's pose now, under the map's previous view against the previous frame's pyramid (`pagedShadowHiddenBefore`),
 * where the map has one for the mip, and hides what it hides — the pass keeps those patches for the post pass (`occludePatch`) —; the post
 * pass (`OCCLUSION_POST`) tests it against this frame's, built from what the main pass drew (`pagedShadowHiddenNow`), on every page the record's
 * marks name, and drops what it hides. A box short of the near plane is never hidden, and a pass with no pyramid (`OCCLUSION_NONE`) hides
 * nothing. The records name the map, its mip, its layer and its marks; the pyramid and the kept tables are group `PAGED_SHADOW_TESS_OCCLUSION_GROUP`.
 */
export const pagedShadowPatchSightWgsl = wgslVariants((prefiltered: boolean) =>
  wgslBlock(
    prefiltered ? 'PAGED_SHADOW_PATCH_SIGHT_PREFILTERED_WGSL' : 'PAGED_SHADOW_PATCH_SIGHT_WGSL',
    [
      PAGED_SHADOW_TESS_VIEW_WGSL,
      PAGED_SHADOW_RENDER_RECORD_WGSL,
      binMarksWgsl(prefiltered),
      pagedShadowOcclusionHiddenWgsl(PAGED_SHADOW_TESS_OCCLUSION_GROUP),
    ],
    `struct PagedShadowPatchSight{pd:PagedShadowProjectionData,h:PagedShadowHandle,mip:u32,levelTexels:i32,markMask:u32,staticLayer:bool,tests:bool,}
fn pagedShadowPatchSightOf(raw:PagedShadowProjectionRecord,record:vec4u)->PagedShadowPatchSight{
 var sight:PagedShadowPatchSight;
 sight.mip=pagedShadowRecordMip(record);
 sight.h=pagedShadowHandleFromId(pagedShadowRecordMap(record));
 sight.levelTexels=i32(PAGED_SHADOW_LEVEL0_TEXELS>>sight.mip);
 sight.markMask=pagedShadowRecordMarkMask(record);
 sight.staticLayer=pagedShadowRecordStatic(record)!=0u;
 sight.tests=tu.occlusion!=${OCCLUSION_NONE}u;
 if(tu.occlusion==${OCCLUSION_MAIN}u){
  sight.pd=pagedShadowUnpackProjection(raw,sight.h);
  sight.tests=pagedShadowPrevViewHolds(sight.pd,sight.mip);
 }
 return sight;
}
fn pagedShadowPatchHidden(placed:PagedShadowPatchBox,rec:PagedShadowPatchRecord,sight:PagedShadowPatchSight)->bool{
 if(!sight.tests){return false;}
 if(tu.occlusion==${OCCLUSION_MAIN}u){
  let axes=placed.extent;
  let before=pagedShadowPrevBoxInView(sight.pd,placed.center,vec3f(axes.x,0.0,0.0),vec3f(0.0,axes.y,0.0),vec3f(0.0,0.0,axes.z),rec.nearClip);
  return pagedShadowHiddenBefore(sight.pd,before,sight.mip,sight.levelTexels,sight.staticLayer);
 }
 return pagedShadowHiddenNow(sight.h,sight.mip,placed.cull,sight.levelTexels,pagedShadowRectPixels(vec4i(0,0,sight.levelTexels,sight.levelTexels),placed.cull),sight.markMask,sight.staticLayer);
}`,
  ),
)
