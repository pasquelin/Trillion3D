import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import {
  PAGED_SHADOW_CASTERS_FOUND,
  PAGED_SHADOW_COUNTERS,
  PAGED_SHADOW_OVERFLOW_LISTED_PAGES,
  PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS,
  PAGED_SHADOW_OVERFLOW_PAGE_POOL,
  PAGED_SHADOW_OVERFLOW_RECORDS,
  PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'

/** The stats buffer's overflow flags word and its bits, as a shader names them
 *  (`PAGED_SHADOW_OVERFLOW_FLAGS`, the word after the counters, `PAGED_SHADOW_OVERFLOW_*`): a pass that cannot hold what a frame asks of it sets
 *  its bit with an atomic or, whatever the counters say; and the word after it, the most casters a view
 *  pass found (`PAGED_SHADOW_CASTERS_FOUND`). */
export const PAGED_SHADOW_OVERFLOW_WGSL = wgslBlock(
  'PAGED_SHADOW_OVERFLOW_WGSL',
  [],
  wgslConsts({
    PAGED_SHADOW_OVERFLOW_FLAGS: PAGED_SHADOW_COUNTERS,
    PAGED_SHADOW_CASTERS_FOUND,
    PAGED_SHADOW_OVERFLOW_LISTED_PAGES,
    PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS,
    PAGED_SHADOW_OVERFLOW_PAGE_POOL,
    PAGED_SHADOW_OVERFLOW_RECORDS,
    PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
  }),
)
