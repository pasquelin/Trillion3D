import type { BounceShape } from '../../../../../sdk-core/src/bounce/contracts.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewGpu, type WebgpuView } from '../../../frame/backend/state/view.ts'
import type { WebgpuBounceState } from '../../../frame/backend/state/bounce.ts'
import { createMarkSurface } from '../../../lighting/bounce/pool/marks.ts'
import {
  KEEP_IMAGES,
  encodeHeldProbes,
  idleExpired,
  startHeldProbes,
  trackHeldProbes,
  type ProbeFrame,
} from '../probes/hold.ts'
import { viewProbeSettingsOf } from '../../../lighting/bounce/screen/settingsOf.ts'
import {
  translucentBounceEndDistanceOf,
  translucentBounceSettings,
  wanted,
} from '../../../lighting/translucentBounce/settings.ts'
import { translucentBounceMarkers } from './marker.ts'
import { newGiState } from './gpu.ts'
import { volumeRests } from './rest.ts'
import {
  retireTranslucencyCache,
  type TranslucencyCacheHold,
} from '../../../lighting/translucentBounce/cacheHold.ts'
import {
  clipmapsCovering,
  translucencyCacheSettings,
  translucencyCacheShape,
} from './cacheShape.ts'

/** Whether the volume reads a cache of its own this image: it is made, reads a probe cache and does not share the world's. */
const ownCacheWanted = (rt: WebgpuPagesRuntime, v: TranslucentBounceValues) =>
  v.translucentBounceProbeCache && !v.translucentBounceShareProbeCacheWithOpaque && wanted(rt, v)

/** The numbers the cache's shape and settings are made of, in the order `inputsOf` writes them. */
const INPUTS = 9

const newHold = (): TranslucencyCacheHold => ({
  probes: undefined,
  key: undefined,
  idle: 0,
  worked: 0,
  stale: false,
  followed: { screen: undefined, inputs: new Float64Array(INPUTS) },
  shape: undefined,
  shapeKey: undefined,
  settings: undefined,
  surface: createMarkSurface(),
})

/** The hold, made where there is none. */
const translucencyCacheHold = (bounce: WebgpuBounceState) => (bounce.translucency ??= newHold())

/** The numbers the cache's shape and settings are made of, written into `out`. */
function inputsOf(out: Float64Array, v: TranslucentBounceValues, end: number) {
  out[0] = clipmapsCovering(
    end,
    v.translucentBounceProbeCacheClipmapWorldExtent,
    v.translucentBounceProbeCacheClipmapDistributionBase,
  )
  out[1] = v.translucentBounceProbeCacheGridResolution
  out[2] = v.translucentBounceProbeCacheClipmapWorldExtent
  out[3] = v.translucentBounceProbeCacheClipmapDistributionBase
  out[4] = v.translucentBounceProbeCacheProbeAtlasResolutionInProbes
  out[5] = v.translucentBounceProbeCacheProbeResolution
  out[6] = v.translucentBounceProbeCacheNumMipmaps
  out[7] = v.translucentBounceProbeCacheNumProbesToTraceBudget
  out[8] = v.translucentBounceTraceFromVolume ? 1 : 0
}

const SCRATCH = new Float64Array(INPUTS)

/** The shape, its key and the settings of the cache for these settings, made again only when an input moved. */
function followSettings(
  hold: TranslucencyCacheHold,
  screen: ViewProbeSettings,
  v: TranslucentBounceValues,
  end: number,
) {
  const { followed } = hold
  inputsOf(SCRATCH, v, end)
  if (
    hold.settings &&
    followed.screen === screen &&
    SCRATCH.every((x, k) => x === followed.inputs[k])
  )
    return
  followed.screen = screen
  followed.inputs.set(SCRATCH)
  const shape = translucencyCacheShape(v, end)
  hold.shape = shape
  hold.shapeKey = keyOf(shape)
  hold.settings = translucencyCacheSettings(screen, v)
}

/** The shape's key: what the levels and the pool are made of, which the probes cannot follow without being made again. */
const keyOf = (shape: BounceShape) =>
  [
    shape.cascadeLevels,
    shape.cascadeSize,
    shape.cascadeHalfExtentMetres,
    shape.cascadeBase,
    shape.probePool,
  ].join(':')

/** Whether `view` stands on the probes: its newest image published the volume made of them. A view at rest
 *  published none (`rest`, `frame.ts`), nor does one that wants none; one that holds its image stands on them still. */
function standsOnProbes(rt: WebgpuPagesRuntime, view: WebgpuView) {
  const held = viewGpu(rt, view).translucentBounce
  return held?.marks === 'own' && !!held.published.volume
}

/** Whether a view of the runtime stands on the probes; one let go is none of them. */
function anyStands(rt: WebgpuPagesRuntime) {
  const { main, persistent } = rt.views
  if (standsOnProbes(rt, main)) return true
  for (const view of persistent) if (standsOnProbes(rt, view)) return true
  return false
}

/** An image of a view the volume rests in, none of its probes worked, their maps made if they are not. What they hold no longer stands
 *  (`stale`) once the light changed greatly, or past the images a pool keeps a probe nothing reads: `KEEP_IMAGES` in a row of this
 *  view, no other having worked them nor standing on them. None stands on them while their series is open (`working`): a light or a
 *  placement moved since they were worked. */
function restCache(rt: WebgpuPagesRuntime, hold: TranslucencyCacheHold, frame: ProbeFrame) {
  const { rest } = (rt.gpu.translucentBounce ??= newGiState(rt))
  rest.images = rest.since === hold.worked ? rest.images + 1 : 1
  rest.since = hold.worked
  if (!hold.probes!.cache.views) trackHeldProbes(rt, hold.probes!, frame)
  const stands = !hold.probes!.working && anyStands(rt)
  if (rt.bounce.historyLost || (rest.images >= KEEP_IMAGES && !stands)) hold.stale = true
}

/**
 * The probe pass of the volume's own cache, with the world's (the cells it marks are marked against this image's depth, as the world's are):
 * its levels follow the eye, the cells the volume marked last image (the mark alone: no image surface marks here) take probes, and the maps
 * of the probes queued are traced after (`flushTranslucencyCache`). Made again, off the frame, when the volume's settings changed its shape;
 * given back after `KEEP_IMAGES` images the volume did not want it. A great change of the lighting (`bounce.historyLost`) discards what it
 * holds; a change of the lights restarts its series (`restartTranslucencyCache`). At
 * rest (`volumeRests`) it is made and kept, not worked (`restCache`); where the probes no longer hold, the image it starts again in takes
 * them anew, as it would had the volume been made of other cells meanwhile.
 */
export function encodeTranslucencyCache(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  frame: ProbeFrame,
) {
  const { bounce, lights } = rt
  const device = rt.gpu.device
  if (!device) return
  const v = translucentBounceSettings(rt)
  const hold = translucencyCacheHold(bounce)
  if (!ownCacheWanted(rt, v)) {
    if (bounce.historyLost) hold.probes?.discard()
    if (idleExpired(hold)) retireTranslucencyCache(hold, device)
    return
  }
  hold.idle = 0
  followSettings(hold, viewProbeSettingsOf(rt), v, translucentBounceEndDistanceOf(rt, v))
  const key = hold.shapeKey!
  if (hold.key !== key) {
    retireTranslucencyCache(hold, device)
    // The levels follow the eye before anything reads them; the world's moves of the placements restart them
    // (`restartTranslucencyCache`) instead of a read of their own.
    if (lights.buffer)
      startHeldProbes(
        rt,
        device,
        hold,
        key,
        { surfaceMarks: false },
        'translucency-cache-unavailable',
      )
  }
  if (!hold.probes) return
  if (volumeRests(rt, v)) return restCache(rt, hold, frame)
  const rest = rt.gpu.translucentBounce?.rest
  if (hold.stale || rest?.images) hold.probes.resume(hold.stale)
  hold.stale = false
  hold.worked++
  if (rest) rest.images = 0
  hold.surface.markers = translucentBounceMarkers(rt, 'own')
  encodeHeldProbes(rt, encoder, hold.probes, hold.surface, frame)
}

/** The maps of the probes the volume's cache queued this image traced, in a pass of their own, before the volume reads them. */
export function flushTranslucencyCache(bounce: WebgpuBounceState, encoder: GPUCommandEncoder) {
  bounce.translucency?.probes?.cache.flush(encoder)
}

/** The world's placements moved or arrived: the volume's cache holds the light of a scene that was. */
export function restartTranslucencyCache(bounce: WebgpuBounceState) {
  bounce.translucency?.probes?.restart()
}

/** How the trace reads the cache of this image (`TranslucentBounceFrame.cache`): the radius scale of the sphere a map is read through, the maps'
 *  side, their levels of detail and whether the sky is kept apart. */
export interface CacheRead {
  radiusScale: number
  resolution: number
  mipmaps: number
  sky: boolean
}

/** What the trace reads of the cache: the volume's own settings where the cache is its own, the view probes' where shared. */
export function cacheReadOf(
  out: CacheRead,
  rt: WebgpuPagesRuntime,
  v: TranslucentBounceValues,
): CacheRead {
  if (v.translucentBounceShareProbeCacheWithOpaque) {
    const screen = viewProbeSettingsOf(rt)
    out.radiusScale = screen.values.viewProbeCacheReprojectionRadiusScale
    out.resolution = screen.cache.resolution
    out.mipmaps = screen.cache.mipmaps
    out.sky = screen.cache.skyVisibility
  } else {
    out.radiusScale = v.translucentBounceProbeCacheReprojectionRadiusScale
    out.resolution = v.translucentBounceProbeCacheProbeResolution
    out.mipmaps = v.translucentBounceProbeCacheNumMipmaps
    out.sky = false
  }
  return out
}
