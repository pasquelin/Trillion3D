import { clampLowWins } from '../../../../../../math/src/scalar/reals.ts'
import { PAGED_SHADOW_PAGE_TEXELS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { AtlasLimits } from '../../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import type { Written } from '../../../../frame/frameRecord.ts'

/**
 * THE SIZE OF THE CLASSIC SHADOWS' ATLASES (`atlasPlan.ts` places the tiles in them): how large an atlas is and how many there are, under
 * the device's texture limit and the memory the static depths may keep, and the resolution a sun's cascades are drawn at in them.
 */

/** The layers an atlas holds: the movable casters' and, while the static depths are kept (`cached`), the static casters'. */
const atlasLayers = (cached: boolean) => (cached ? 2 : 1)

/**
 * The resolution a sun's cascades are drawn at: the setting's `requested`, held to what a tile of the atlas of side `atlasSide` takes (the cascade's square and a page more, so a page
 * less than the atlas's side). A cascade the atlas could not hold is drawn at a coarser level of the clipmap, never left without its shadow.
 */
export const cascadeResolutionIn = (requested: number, atlasSide: number) =>
  clampLowWins(requested, PAGED_SHADOW_PAGE_TEXELS, atlasSide - PAGED_SHADOW_PAGE_TEXELS) | 0

/** The atlas settings the cascades' resolution is held by. */
export interface CascadeAtlasSettings {
  readonly shadowCascadeMaxResolution: number
  readonly shadowWholeSceneCacheMb: number
  readonly shadowCacheWholeScene: boolean
}

/** The atlas size `classicCascadeResolution` reads, written at each call. */
const resolutionBudget: Written<AtlasLimits> = { side: 0, pages: 0 }

/** The resolution a sun's cascades are drawn at in the atlas the settings and the device make (`cascadeResolutionIn`), a 32-bit
 *  integer: the settings handed whole to the atlas's size (`atlasBudgetOf`), worked into a held record. */
export const classicCascadeResolution = (s: CascadeAtlasSettings, maxTextureSide: number) =>
  cascadeResolutionIn(
    s.shadowCascadeMaxResolution,
    atlasBudgetOf(maxTextureSide, s, resolutionBudget).side,
  )

/**
 * The size of the atlases under the settings `s`: the most texels a side an atlas takes and the most atlases there are. The device's texture limit holds the side; while the static
 * layer is kept (`shadowCacheWholeScene`), the memory (`shadowWholeSceneCacheMb`) holds every atlas of every layer as 32-bit depth, a side down to the page, the atlases as many as
 * the memory affords of that side (at least one). The memory holds nothing while the static depths are not kept. Written into `into`, the side as a 32-bit integer; the memory
 * read here, from its record: a number of megabytes is no small integer to hand a call.
 */
export function atlasBudgetOf(
  maxTextureSide: number,
  s: Pick<CascadeAtlasSettings, 'shadowWholeSceneCacheMb' | 'shadowCacheWholeScene'>,
  into: Written<AtlasLimits>,
): AtlasLimits {
  const cached = s.shadowCacheWholeScene
  const layers = atlasLayers(cached)
  const bytes = s.shadowWholeSceneCacheMb * 1048576
  const fits = cached ? Math.floor(Math.sqrt(bytes / (4 * layers))) : maxTextureSide
  const side =
    (Math.max(Math.floor(Math.min(maxTextureSide, fits) / PAGED_SHADOW_PAGE_TEXELS), 1) *
      PAGED_SHADOW_PAGE_TEXELS) |
    0
  into.side = side
  into.pages = cached ? Math.max(Math.floor(bytes / (side * side * 4 * layers)), 1) : Infinity
  return into
}
