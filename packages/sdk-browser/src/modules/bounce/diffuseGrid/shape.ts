import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { probePoolOf, type BounceShape } from '../../../../../sdk-core/src/bounce/contracts.ts'
import { VIEW_PROBE_CONSTANTS } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import type {
  DiffuseGridSettings,
  ViewProbeSettings,
} from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'

/** The frames a probe of the diffuse grid's cache that no pixel marks is kept before it is given back: the cache's own default,
 *  the field sharing every other setting of the probe caches. */
const FRAMES_TO_KEEP_PROBES = 8

/**
 * The shape of the diffuse grid's cache of probes (`diffuseGrid*`): the levels, the cells a side of each, the growth from one to the next and the pool the atlas holds.
 * The levels' reach is the first's extent, a half-extent in metres here as everywhere in the engine's caches.
 */
export const diffuseGridShape = (field: DiffuseGridSettings): BounceShape => ({
  cascadeLevels: field.clipmaps,
  cascadeSize: field.gridResolution,
  cascadeHalfExtentMetres: field.worldExtent,
  cascadeBase: field.distributionBase,
  probePool: probePoolOf(field.atlasProbes),
})

/**
 * The settings the field's cache follows: the view probes' (the trace, the filter and the tiles are the one set every probe cache shares), with the nearest a ray starts at, the maps' side, their
 * levels of detail and the probes traced an image the field's own, and the pixels' marks downsampled as the field asks (on top of the interpolation's reduction, `markDownsample`).
 */
export const diffuseGridCacheSettings = (screen: ViewProbeSettings): ViewProbeSettings => {
  const field = screen.diffuseGrid
  return {
    ...screen,
    probeCache: true,
    cache: {
      ...screen.cache,
      resolution: field.probeResolution,
      budget: field.budget,
      framesToKeepProbes: FRAMES_TO_KEEP_PROBES,
      mipmaps: field.mipmaps,
      markDownsample: field.markDownsample * field.interpolateDownsample,
      skyVisibility: false,
      calculatesIrradiance: true,
      // Its own colour of leaking: the image writes the view's before the cache reads it (`encodeDiffuseGrid`).
      skylightLeak: [0, 0, 0],
      // The field's pixels read its probes alone — their irradiance, and their radiance where the surface is smooth — with no march of
      // their own: a ray that began a cell's diagonal out missed every surface nearer, an emissive panel a metre over the floor its
      // probes stand on lighting nothing.
      minTraceScale: VIEW_PROBE_CONSTANTS.radianceProbeNearMinTraceScale,
    },
  }
}

/**
 * The extents of the atlases the field's probes keep beside the probe cache's own: the irradiance maps — a probe's square of `irradianceResolution` texels with a
 * border of one all round, so that a bilinear read at its edge needs nothing beyond it — and the occlusion maps likewise, `rowProbes` probes along a row of the pool (`probeRowOf`), the rows
 * the pool holds.
 */
export function diffuseGridAtlases(field: DiffuseGridSettings, rowProbes: number, pool: number) {
  const rows = ceilDiv(pool, rowProbes)
  const extent = (resolution: number) =>
    [rowProbes * (resolution + 2), rows * (resolution + 2)] as const
  return {
    irradiance: extent(field.irradianceResolution),
    occlusion: extent(field.occlusionResolution),
  }
}
