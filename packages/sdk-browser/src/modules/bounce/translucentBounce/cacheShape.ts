import { clamp } from '../../../../../math/src/scalar/reals.ts'
import {
  BOUNCE_MAX_LEVELS,
  probePoolOf,
  type BounceShape,
} from '../../../../../sdk-core/src/bounce/contracts.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'

/** The frames a probe of the volume's cache that nothing reads is kept before it is given back. */
const FRAMES_TO_KEEP_PROBES = 8

/** The scale of the nearest a probe's ray starts at, over its cell's diagonal, where the cells march no distance field themselves and the
 *  cache's light must connect closer to them. */
const MIN_TRACE_SCALE_WITHOUT_MARCH = 0.1

/**
 * The levels a cache reaching `distance` holds: the first whose reach (`extent` times `base` to the level) is past it ends the count, one more
 * level than those before it, at least one and at most what the uniform of the levels has room for.
 */
export function clipmapsCovering(distance: number, extent: number, base: number) {
  let level = 0
  while (level < BOUNCE_MAX_LEVELS && extent * base ** level <= distance) level++
  return clamp(level + 1, 1, BOUNCE_MAX_LEVELS)
}

/** The shape of the volume's own cache: as many levels as cover the volume's end distance `end` (`translucentBounceEndDistanceOf`), their cells
 *  and growth, and the pool the atlas holds. */
export const translucencyCacheShape = (v: TranslucentBounceValues, end: number): BounceShape => ({
  cascadeLevels: clipmapsCovering(
    end,
    v.translucentBounceProbeCacheClipmapWorldExtent,
    v.translucentBounceProbeCacheClipmapDistributionBase,
  ),
  cascadeSize: v.translucentBounceProbeCacheGridResolution,
  cascadeHalfExtentMetres: v.translucentBounceProbeCacheClipmapWorldExtent,
  cascadeBase: v.translucentBounceProbeCacheClipmapDistributionBase,
  probePool: probePoolOf(v.translucentBounceProbeCacheProbeAtlasResolutionInProbes),
})

/**
 * The settings the volume's own cache follows: the view probes' (the cache's trace, filter and tiles are the one set of settings every
 * cache shares) with the maps' side, their levels of detail, the probes traced an image and the scale of the nearest a ray starts at the
 * volume's own, no sky apart from the light, the probes kept the frames a cache of the volume keeps them.
 */
export const translucencyCacheSettings = (
  screen: ViewProbeSettings,
  v: TranslucentBounceValues,
): ViewProbeSettings => ({
  ...screen,
  probeCache: true,
  cache: {
    ...screen.cache,
    resolution: v.translucentBounceProbeCacheProbeResolution,
    budget: v.translucentBounceProbeCacheNumProbesToTraceBudget,
    framesToKeepProbes: FRAMES_TO_KEEP_PROBES,
    mipmaps: v.translucentBounceProbeCacheNumMipmaps,
    skyVisibility: false,
    minTraceScale: v.translucentBounceTraceFromVolume ? 1 : MIN_TRACE_SCALE_WITHOUT_MARCH,
  },
})
