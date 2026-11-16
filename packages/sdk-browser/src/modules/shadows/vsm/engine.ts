/**
 * The shadow maps' door to the displaced relief's chain (`modules/displacement/shadows/`), which
 * draws the displaced casters into the maps the shadows' code made, and only into those: the maps'
 * program texts its kernels compose (the raster's records, views, depth, pages, software windows and
 * caster projection, the bins' marks, the boxes' cull and lenses, the occlusion's test, the atlas
 * tiles' lift), the groups' entries its layouts share with the maps' passes, the maps' raster
 * context it binds and the level of detail it dices at. The displacement's code alone reads it,
 * fetched with its family; no frame of the renderer does (`../engine.ts` is the renderer's door).
 */
export { DRAW_LIFT_WGSL, atlasTileWgsl } from '../classic/atlas/atlasTileWgsl.ts'
export { shadowLodScale } from './frame/shadowLodScale.ts'
export { VSM_BOX_VIEW_WGSL, VSM_VIEW_LENS_WGSL } from './invalidation/boxCullWgsl.ts'
export { vsmOcclusionEntries } from './occlusion/occlusionPass.ts'
export { vsmOcclusionHiddenWgsl } from './occlusion/occlusionTestWgsl.ts'
export { binMarksWgsl } from './render/renderBinWgsl.ts'
export { VSM_CASTER_PROJECTION_WGSL } from './render/renderCasterWgsl.ts'
export { vsmRenderParamsEntry } from './render/renderParams.ts'
export {
  VSM_RENDER_PARAMS_WGSL,
  VSM_RENDER_RECORD_WGSL,
  VSM_RENDER_TESSELLATE_DIRECTIONAL,
  VSM_RENDER_TESSELLATE_LOCAL,
  VSM_VIEW_WORDS_WGSL,
} from './render/renderParamsWgsl.ts'
export {
  VSM_RENDER_DEPTH_WGSL,
  VSM_RENDER_NO_PAGE_WGSL,
  VSM_RENDER_PAGE_ORIGIN_WGSL,
} from './render/renderRasterWgsl.ts'
export { vsmRenderContext, type VsmRenderContext } from './render/renderPipes.ts'
export {
  VSM_SOFTWARE_PLACE_WGSL,
  VSM_SOFTWARE_WINDOW_FRAME,
  vsmSoftwarePixelText,
} from './render/windowRasterWgsl.ts'
