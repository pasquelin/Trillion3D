import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'

/** @internal A page the blended surfaces or the water asked, on its request and on the pool page that holds it: above the page marks, the pool page
 *  info's own bits and the prefiltered requests'. The images that do not draw the layers' marks ask it again
 *  (`../../../modules/shadows/pagedShadow/layerMarks/heldPagesWgsl.ts`). */
export const PAGED_SHADOW_PAGE_LAYER = 1 << 18
export const PAGED_SHADOW_LAYER_PAGE_WGSL = wgslBlock(
  'PAGED_SHADOW_LAYER_PAGE_WGSL',
  [],
  wgslConsts({ PAGED_SHADOW_PAGE_LAYER }),
)
