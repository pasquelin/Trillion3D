import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { cloudShadowOfLight } from '../../../../../sdk-core/src/scene/light/lightCloudShadow.ts'
import { IMPRINT_TILE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import {
  lightTilesPerType,
  updateTilesOf,
} from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  lightPatternsDrawn,
  standaloneLightPatterns,
} from '../../../modules/lightPatterns/engine.ts'
import { CONTEXT_ARGS, CONTEXT_AT } from '../lighting/layout.ts'

/**
 * THE DIRECT LIGHTING STATS TABLE (`surfaceAtlasLightingStats` 3): what the lights of the direct update are, counted on the host as the
 * update gathers them — a light that needs a shadow mask casts a shadow, wears a light pattern or, a sun, may cast a cloud transmittance, and
 * is batched with the lights of its type unless it is a sun, may cast a cloud transmittance or wears a light pattern the atlas holds no slot of —
 * and the figures of the update the context's header holds. Pure counts and words, no GPU.
 */

/** No light apart from the atlas. */
const NO_LIGHTS: readonly { readonly slot: number }[] = Object.freeze([])

/** The lights the direct update gathers, as the table counts them. */
export interface DirectLightCounts {
  lights: number
  batched: number
  standalone: number
  rect: boolean
  lightPatterns: boolean
  ies: boolean
}

/** Whether a light of `slot` is among `lights`. */
function holdsSlot(lights: readonly { readonly slot: number }[], slot: number) {
  for (let at = 0; at < lights.length; at++) if (lights[at]!.slot === slot) return true
  return false
}

/** The lights of the scene sorted as the direct update gathers them, written into `counts` (the
 *  table's, every image it shows: nothing made). */
export function directLightCounts(
  rt: WebgpuPagesRuntime,
  settings: SurfaceAtlasSettings,
  counts: DirectLightCounts = {
    lights: 0,
    batched: 0,
    standalone: 0,
    rect: false,
    lightPatterns: false,
    ies: false,
  },
): DirectLightCounts {
  const { store } = rt.lights
  const functions = lightPatternsDrawn(rt) && store.lightPatternCount > 0
  // The lights evaluated apart from the atlas are never batched.
  const unbatched = functions ? standaloneLightPatterns(rt) : NO_LIGHTS
  const perType = lightTilesPerType(settings.surfaceAtlasDirectLightingBatchShadows)
  counts.lights = store.count
  counts.batched = counts.standalone = 0
  counts.rect = counts.ies = false
  counts.lightPatterns = functions
  for (let slot = 0; slot < store.count; slot++) {
    const light = store.light(store.ids[slot]!)
    if (!light) continue
    const kind = store.kindOf(slot)
    const sun = kind === LIGHT_KIND.directional
    const clouds =
      sun &&
      settings.surfaceAtlasDirectLightingCloudTransmittance &&
      !!cloudShadowOfLight(light).castCloudShadows
    const wearing = functions && light.lightPattern !== undefined
    counts.rect ||= kind === LIGHT_KIND.rect
    counts.ies ||= light.iesProfile !== undefined
    if (!(light.castsShadow || clouds || wearing)) continue
    if (perType && !sun && !clouds && !holdsSlot(unbatched, slot)) counts.batched++
    else counts.standalone++
  }
  return counts
}

/** The lines of the table: the views and lights, the atlas, the trace and the imprints and tiles the update lights, from the counts, the atlas `side` in texels, the settings and the header `words` of the context buffer. */
export function directLightingStatsLines(
  counts: DirectLightCounts,
  side: number,
  settings: SurfaceAtlasSettings,
  words: ArrayLike<number>,
): string[] {
  const tiles = updateTilesOf(settings, side).direct
  const update = Math.sqrt(tiles) * IMPRINT_TILE_SIZE
  // The reference counts the traces the update compacted; ours are the groups of 64 shadow traces the header holds, an overestimate as its count is without the stochastic path.
  const traces = words[CONTEXT_AT.args + 4 * CONTEXT_ARGS.shadowTraces]! * 64
  return [
    'Surface Atlas Direct Lighting',
    '#Views       : 1',
    `#Lights      : ${counts.lights}`,
    '',
    'Lights',
    `Batched Lights   : ${counts.batched}`,
    `Standalone Lights: ${counts.standalone}`,
    `Rect lights      : ${String(counts.rect)}`,
    `Light patterns  : ${String(counts.lightPatterns)}`,
    `IES lights       : ${String(counts.ies)}`,
    '',
    'Atlas',
    `AtlasResolution: ${side} ${side}`,
    `UpdateAtlasSize: ${update} ${update}`,
    `MaxUpdateTiles : ${tiles}`,
    `UpdateFactor   : ${settings.surfaceAtlasDirectLightingUpdateFactor}`,
    '',
    'Trace',
    `Method     : ${settings.surfaceAtlasDirectLightingHardwareRayTracing ? 'Hardware' : 'Software'}`,
    `RT Traces  : ${traces}`,
    '',
    'Imprint',
    `Updating Imprint  : ${words[CONTEXT_AT.pagesListed]}`,
    `Updating Tiles : ${words[CONTEXT_AT.allocated]}`,
  ]
}
