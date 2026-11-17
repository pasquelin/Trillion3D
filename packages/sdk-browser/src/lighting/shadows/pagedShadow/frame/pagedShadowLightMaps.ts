// The maps the frame's casting lights take (`enginePagedShadow.ts`): a clipmap's levels a sun, six faces a
// point light, one a spot; the full maps a set is first made for, the mask's lights, the raster's
// views, and the set's options for them.
import { PER_LIGHT_MASK_LAYERS } from '../projection/maskFormat.ts'
import { alignUp, nextPow2 } from '../../../../../../math/src/scalar/integers.ts'
import { PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS } from '../constants.ts'
import { pagedShadowPoolPagesBound } from '../layoutBytes.ts'
import type { PagedShadowFrameLight } from '../../../../modules/shadows/engine.ts'
import { pagedMapShadowed } from '../seenLights.ts'
import {
  POOL_PAGES_X,
  PAGED_SHADOW_TABLES_PER_ROW,
  type PagedShadowCoverMode,
  pagedShadowCoverModeOfSettings,
  type PagedShadowLayout,
  type PagedShadowResourceOptions,
} from '../layout.ts'
import { PAGED_SHADOW_DEFAULT_SUN_LEVELS, type PagedShadowViewLight } from '../mapViews.ts'
import { pagedShadowViewPasses } from '../render/renderViewPasses.ts'
import type { PagedShadowMaskNeeds } from './pagedShadowMask.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { shadowsOnePass } from './pagedShadowGates.ts'
import { planMapSettings } from './pagedShadowMapSettings.ts'
import {
  readShadowSetting,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'

/** The clipmap levels the sun of `entry` takes at most. */
const sunLevelsOf = (entry: PagedShadowFrameLight) =>
  entry.sunLevels ?? PAGED_SHADOW_DEFAULT_SUN_LEVELS
/** Room for `maps` page-table blocks, rounded up to whole page-table rows. */
export const wholeTableRows = (maps: number) => alignUp(maps, PAGED_SHADOW_TABLES_PER_ROW)

/** Page-table blocks a set is first made for: its suns' clipmap levels, with room for the
 *  unreferenced entries the cache keeps ten frames, rounded to whole page-table rows — one row at
 *  least, which holds a sun and more maps with that room. A local light's table is sized by its
 *  finest mip (`tableBlocks.ts`): a far one takes one entry of a block, so the blocks a frame plans
 *  follow the lights near its eye, and the plan grows the tables to them in the same frame
 *  (`planPagedShadowMaps`, `grow`). */
export function fullMapsFor(lights: readonly PagedShadowFrameLight[]) {
  return fullMapsOfSuns(sunMapsFor(lights, 0))
}

/** The page-table blocks of a set whose suns take `sunMaps` clipmap maps in all (`fullMapsFor`). */
const fullMapsOfSuns = (sunMaps: number) => wholeTableRows(2 * sunMaps + 16)

/** The map slots a set holds for a frame of `projectionCount` slots (`PagedShadowFramePlan.projectionCount`): the ids reserved for the maps of
 *  one page and the full maps' rounded up to a power of two. */
export const mapSlotsFor = (projectionCount: number) =>
  projectionCount <= PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS
    ? projectionCount
    : PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS +
      nextPow2(projectionCount - PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS)

/** The options of the set a scene with no casting light yet is first granted when its page adds one sun of `sunLevels` clipmap levels: the layout its pipelines are compiled for (`pagedShadowReserveSetLayout`). */
export const reserveSetOptions = (asked: PagedShadowAsked, sunLevels: number) =>
  enginePagedShadowOptions(
    fullMapsOfSuns(sunLevels),
    Math.max(PAGED_SHADOW_DEFAULT_SUN_LEVELS, sunLevels),
    asked,
  )

/** The frame's lights it shadows (`pagedMapShadowed`). */
export function castingCount(lights: readonly PagedShadowFrameLight[]) {
  let count = 0
  for (const entry of lights) if (pagedMapShadowed(entry)) count++
  return count
}

/** Whether the suns trace no ray (`shadowRayCountDirectional` 0 in `shadows`, the settings the maps are planned with:
 *  `planMapSettings`): their filtered read holds no penumbra of their disk, which the screen spreads from the occluder's
 *  distance of each (`../../../../modules/shadows/pagedShadow/denoise/penumbraWgsl.ts`), kept in their mask past their shares
 *  (`PagedShadowMaskNeeds.occluders`). */
export const pagedShadowSunOccluders = (shadows: Pick<ShadowValues, 'shadowRayCountDirectional'>) =>
  shadows.shadowRayCountDirectional === 0

/** What the frame's masks are made for (`PagedShadowMaskNeeds`), as the projection makes them: a layer for each sun it shadows, and
 *  one for its occluder's distance where the suns trace no ray (`pagedShadowSunOccluders`); by the path of the local lights the
 *  lighting reads (`shadowOnePassProjection`, the session's), the most local lights a pixel keeps
 *  (`shadowOnePassProjectionMaxLightsPerPixel`) or a layer for each shadowed local light, up to `PER_LIGHT_MASK_LAYERS`. The
 *  rays and the lights a pixel keeps are those of the settings the maps are planned and projected with (`planMapSettings`:
 *  a set held for a move keeps its own), so a hold remakes no mask at each frame. */
export function maskNeedsFor(
  rt: WebgpuPagesRuntime,
  lights: readonly PagedShadowFrameLight[],
): PagedShadowMaskNeeds {
  const { shadows } = planMapSettings(rt)
  let suns = 0,
    locals = 0
  for (const entry of lights)
    if (pagedMapShadowed(entry)) {
      if (entry.light.kind === 'directional') suns++
      else locals++
    }
  return {
    suns,
    occluders: pagedShadowSunOccluders(shadows),
    onePass: shadowsOnePass(rt),
    localLights: shadows.shadowOnePassProjectionMaxLightsPerPixel,
    perLightLayers: Math.min(locals, PER_LIGHT_MASK_LAYERS),
  }
}

/** The filter passes the shadow mask denoise (`shadowDenoise`) runs under `shadows` over a kind of light whose rays are counted
 *  by `rays`, `iterations`' count; none for off, nor for a kind that takes no ray: its filtered read holds no grain to remove. */
export const maskDenoiseIterations = (
  shadows: ShadowValues,
  rays: 'shadowRayCountDirectional' | 'shadowRayCountLocal',
  iterations: 'shadowDenoiseIterationsDirectional' | 'shadowDenoiseIterations',
) => (shadows.shadowDenoise && shadows[rays] ? shadows[iterations] : 0)

/** The denoise's filter passes of the frame's suns and of its local lights (`maskDenoiseIterations`) under `shadows`, the settings
 *  the maps are planned and projected with (`planMapSettings`: a set held for a move keeps its own), written into `into`:
 *  what the image filters (`denoiseIterationsOf`) and what the budget funds before it (`pagedShadowAskedBytes`). */
export function writeDenoiseIterations(
  shadows: ShadowValues,
  into: { suns: number; locals: number },
) {
  into.suns = maskDenoiseIterations(
    shadows,
    'shadowRayCountDirectional',
    'shadowDenoiseIterationsDirectional',
  )
  into.locals = maskDenoiseIterations(shadows, 'shadowRayCountLocal', 'shadowDenoiseIterations')
}

/** The frame's casting lights (`pagedMapShadowed`) as the raster's views count them, rewritten by each
 *  `renderViewBound`. */
const casting: PagedShadowViewLight[] = []
/** The casting lights, and the most views one of the raster's view passes holds, in the `passes`
 *  of them (`pagedShadowViewPasses`, `limit` the maps a pass lists), before their maps are set up: as the
 *  raster's lists are sized. */
export function renderViewBound(lights: readonly PagedShadowFrameLight[], limit: number) {
  let count = 0
  for (const entry of lights)
    if (pagedMapShadowed(entry)) {
      const kind = entry.light.kind
      casting[count++] = { kind, count: kind === 'directional' ? sunLevelsOf(entry) : undefined }
    }
  casting.length = count
  const { count: passes, mostMaps, mostMips } = pagedShadowViewPasses(casting, limit)
  return { lights: count, raster: { mostMaps, mostMips, passes } }
}

/** The clipmap maps the frame's suns take at most, the receiver cover's size: those of `least`
 *  maps at least, a sun's own by default (the cover holds one sun when none casts). */
export function sunMapsFor(
  lights: readonly PagedShadowFrameLight[],
  least = PAGED_SHADOW_DEFAULT_SUN_LEVELS,
) {
  let maps = 0
  for (const entry of lights)
    if (pagedMapShadowed(entry) && entry.light.kind === 'directional') maps += sunLevelsOf(entry)
  return Math.max(least, maps)
}

/**
 * The pool pages the set asks, fixed: the setting's most pages (`shadowMaxPoolPages`) rounded
 * up to whole rows of the pool,
 * never past the pages one binding of the device holds (`pagedShadowPoolPagesBound`).
 */
function pagedShadowPoolAsked(rt: WebgpuPagesRuntime) {
  return Math.min(
    pagedShadowPoolPagesBound(rt.gpu.device!.limits),
    alignUp(Math.max(1, readShadowSetting(rt, 'shadowMaxPoolPages')), POOL_PAGES_X),
  )
}

/** What a set is kept for, besides its maps: the pool pages, the occlusion culling's pyramid
 *  (`occlusion`) and its second layer for the dynamic casters (`dynamicHzb`), the pages kept from
 *  one frame to the next (`cacheEnabled`), the receiver cover masks (`coverMode`: none, the suns'
 *  maps', every map's) and the prefiltered distant shadow of the suns' clipmaps
 *  (`prefilteredDistant`). */
export type PagedShadowAsked = {
  poolPages: number
  occlusion: boolean
  dynamicHzb: boolean
  cacheEnabled: boolean
  coverMode: PagedShadowCoverMode
  prefilteredDistant: boolean
  /** The shadows are classic shadow maps (`shadowVirtualEnable` off). */
  classic: boolean
  /** The overdraw view is on: the pool holds its slice of counts (`paged-shadow-map-overdraw`). */
  overdraw: boolean
}

/** What the settings ask of the frame's set (`shadowMaxPoolPages`, `shadowOcclusionCulling`,
 *  `shadowDynamicHzb`, `shadowCache` (`shadowCacheWholeScene` when classic), `shadowUseReceiverMaskDirectional`, `shadowUseReceiverMaskLocal`,
 *  `shadowPrefilteredDistant`): the cover masks are made where either receiver mask is on, every
 *  map's where the local one is. */
export const pagedShadowAsked = (rt: WebgpuPagesRuntime): PagedShadowAsked => ({
  poolPages: pagedShadowPoolAsked(rt),
  occlusion: readShadowSetting(rt, 'shadowOcclusionCulling'),
  dynamicHzb: readShadowSetting(rt, 'shadowDynamicHzb'),
  // The classic maps keep their static depths only while `shadowCacheWholeScene` is on.
  cacheEnabled:
    readShadowSetting(rt, 'shadowCache') &&
    (readShadowSetting(rt, 'shadowVirtualEnable') ||
      readShadowSetting(rt, 'shadowCacheWholeScene')),
  coverMode: pagedShadowCoverModeOfSettings((key) => readShadowSetting(rt, key)),
  prefilteredDistant: readShadowSetting(rt, 'shadowPrefilteredDistant'),
  classic: !readShadowSetting(rt, 'shadowVirtualEnable'),
  overdraw: rt.run.diagnostic === 'paged-shadow-map-overdraw',
})

/** What a set of `layout` holds of it: its pool, and whether it has the pyramid, its second layer,
 *  the kept pages, the cover and the prefiltered distant shadow. */
export const askedOfLayout = (layout: PagedShadowLayout): PagedShadowAsked => ({
  poolPages: layout.poolPages,
  occlusion: layout.occlusion,
  dynamicHzb: layout.hzbLayers > 1,
  cacheEnabled: layout.cacheEnabled,
  coverMode: layout.coverMode,
  prefilteredDistant: layout.prefilteredDistant,
  classic: layout.classic,
  overdraw: layout.overdraw,
})

/** What the set `pagedShadow` was asked: its layout's flags (`askedOfLayout`) at the pool it asked (`poolAsked`). */
export const askedOfSet = (pagedShadow: {
  res: { layout: PagedShadowLayout }
  poolAsked: number
}): PagedShadowAsked => ({
  ...askedOfLayout(pagedShadow.res.layout),
  poolPages: pagedShadow.poolAsked,
})

/** The set's options for `fullMapCapacity` maps and `sunMaps` clipmap maps (`sunMapsFor`), for what
 *  is `asked` of it (`pagedShadowAsked`): the receiver cover holds the suns' clipmap levels or every map's
 *  (`coverMode`). `mapSlotsPast` the map slots past the blocks the lights asked, none for the
 *  default. */
export const enginePagedShadowOptions = (
  fullMapCapacity: number,
  sunMaps: number,
  asked: PagedShadowAsked,
  mapSlotsPast?: number,
): PagedShadowResourceOptions => ({
  fullMapCapacity,
  sunMapCapacity: sunMaps + 1,
  ...asked,
  mapSlotsPast,
})

/** The map slots past the blocks that a set of `layout` holds. */
export const mapSlotsPastOf = (layout: PagedShadowLayout) =>
  layout.mapSlots - layout.fullMapCapacity

/** The clipmap maps the receiver cover of `options` holds (`enginePagedShadowOptions`). */
export const sunMapsOf = (options: PagedShadowResourceOptions) => (options.sunMapCapacity ?? 1) - 1
