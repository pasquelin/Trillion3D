/**
 * The shadow maps' door to the displaced relief's chain (`modules/displacement/shadows/`), which
 * draws the displaced casters into the maps the shadows' code made, and only into those: the maps'
 * program texts its kernels compose (the raster's records, views, depth, pages, software windows and
 * caster projection, the bins' marks, the boxes' cull and lenses, the occlusion's test, the atlas
 * tiles' lift), the groups' entries its layouts share with the maps' passes, the maps' raster
 * context it binds and the level of detail it dices at; and the depth word a texel joins the pool
 * as, which the grass blades' shadows join theirs by (`modules/terrain/grass/blades/shadowWgsl.ts`),
 * and the suns' clipmaps a view planned and a level's radius, which the blades' shadows tell their
 * changes by (`modules/terrain/grass/blades/shadowLevels.ts`).
 * The displacement's code and the blades' alone read it, fetched with their families; no frame of
 * the renderer does (`../engine.ts` is the renderer's door).
 */
export { DRAW_LIFT_WGSL, atlasTileWgsl } from '../classic/atlas/atlasTileWgsl.ts'
export {
  pagedShadowClipmapLevelRadiusCm,
  pagedShadowViewSuns,
  type PagedShadowClipmap,
} from './clipmap.ts'
export { shadowLodScale } from './frame/shadowLodScale.ts'
export {
  PAGED_SHADOW_BOX_VIEW_WGSL,
  PAGED_SHADOW_VIEW_LENS_WGSL,
} from './invalidation/boxCullWgsl.ts'
export { pagedShadowOcclusionEntries } from './occlusion/occlusionPass.ts'
export { pagedShadowOcclusionHiddenWgsl } from './occlusion/occlusionTestWgsl.ts'
export { binMarksWgsl } from './render/renderBinWgsl.ts'
export { PAGED_SHADOW_CASTER_PROJECTION_WGSL } from './render/renderCasterWgsl.ts'
export { pagedShadowRenderParamsEntry } from './render/renderParams.ts'
export {
  PAGED_SHADOW_RENDER_PARAMS_WGSL,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
  PAGED_SHADOW_RENDER_TESSELLATE_DIRECTIONAL,
  PAGED_SHADOW_RENDER_TESSELLATE_LOCAL,
  PAGED_SHADOW_VIEW_WORDS_WGSL,
} from './render/renderParamsWgsl.ts'
export {
  PAGED_SHADOW_RENDER_DEPTH_WGSL,
  PAGED_SHADOW_RENDER_NO_PAGE_WGSL,
  PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL,
} from './render/renderRasterWgsl.ts'
export { pagedShadowRenderContext, type PagedShadowRenderContext } from './render/renderPipes.ts'
export {
  PAGED_SHADOW_SOFTWARE_PLACE_WGSL,
  PAGED_SHADOW_SOFTWARE_WINDOW_FRAME,
  pagedShadowSoftwarePixelText,
} from './render/windowRasterWgsl.ts'
