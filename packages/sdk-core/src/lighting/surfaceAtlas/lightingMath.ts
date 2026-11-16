import { ceilDiv, nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import {
  MAX_LIGHTS_PER_TILE,
  type SurfaceAtlasSettings,
} from '../../contracts/surfaceAtlasOptions.ts'
import { IMPRINT_TILE_SIZE, PAGE_SIZE } from './imprintResolution.ts'

/**
 * THE SIZES OF THE SURFACE ATLAS'S LIGHTING, as numbers: what the host makes its buffers by and the kernels are
 * compiled for (`packages/sdk-browser/src/lighting/surfaceAtlas/lighting/`). The laws the kernels themselves run — the
 * priority of a page, the cut, the lights a tile keeps, the shadow ray's bias, the final light — are held to their
 * reference by `lightingOracle.fixture.ts`.
 *
 * Two kinds of update run each image, the direct light and the radiosity (`LIGHTING_CONTEXTS`), each over a share of
 * the atlas's tiles of 8 × 8 texels, the pages left longest unlit, and nearest, first (`PRIORITY_HISTOGRAM_SIZE` buckets).
 */

/** The two updates of an image: the direct light and the radiosity. */
export const LIGHTING_CONTEXTS = { direct: 0, indirect: 1 } as const
/** The buckets of the priority histogram. */
export const PRIORITY_HISTOGRAM_SIZE = 16

/**
 * The tiles an update of a `side` atlas lights in an image: the atlas's texels over `factor` divided by `speed` (in
 * single precision, rounded, held from 1 to 1024; 1 for `forceFull`), a square of whole tiles that is at least one page.
 * The side over the divisor's root, plus a half, is taken in single precision and cut to a whole number of texels before
 * it is rounded up to tiles.
 */
function updateTiles(side: number, factor: number, speed: number, forceFull: boolean) {
  const divisor = forceFull
    ? 1
    : clamp(Math.round(Math.fround(factor / Math.fround(speed))), 1, 1024)
  const perSide = Math.fround(1 / Math.fround(Math.sqrt(divisor)))
  const texels = Math.trunc(Math.fround(Math.fround(side * perSide) + 0.5))
  const along = Math.max(ceilDiv(texels, IMPRINT_TILE_SIZE) * IMPRINT_TILE_SIZE, PAGE_SIZE)
  return (along / IMPRINT_TILE_SIZE) ** 2
}

/** Whether the cache is frozen (`surfaceAtlasFreeze`): its captures, its evictions, its feedback and the tiles its lighting
 *  updates all stop, and its update clock with them. */
export const surfaceAtlasFrozen = (settings: SurfaceAtlasSettings) => settings.surfaceAtlasFreeze

/** Whether the update clock is held: the cache is frozen, or its update frame is (`surfaceAtlasFreezeUpdateFrame`). */
export const updateFrameFrozen = (settings: SurfaceAtlasSettings) =>
  settings.surfaceAtlasFreeze || settings.surfaceAtlasFreezeUpdateFrame !== 0

/** The tiles each update lights in an image of a `side` atlas, under `settings`: the size the lists are made at, which a
 *  frozen cache keeps (its updates light none, `litTiles`). */
export const updateTilesOf = (settings: SurfaceAtlasSettings, side: number) => ({
  direct: directUpdateTiles(settings, side),
  indirect: indirectUpdateTiles(settings, side),
})

/** The tiles each update of the direct light lights (`updateTilesOf`'s `direct`), a number alone: what the lighting's shape,
 *  written in place at each image, reads, no record made. */
export const directUpdateTiles = (settings: SurfaceAtlasSettings, side: number) =>
  updateTiles(
    side,
    settings.surfaceAtlasDirectLightingUpdateFactor,
    settings.surfaceAtlasLightingUpdateSpeed,
    settings.surfaceAtlasLightingForceFullUpdate,
  )

/** The tiles each update of the radiosity lights (`updateTilesOf`'s `indirect`), a number alone. */
export const indirectUpdateTiles = (settings: SurfaceAtlasSettings, side: number) =>
  updateTiles(
    side,
    settings.surfaceAtlasRadiosityUpdateFactor,
    settings.surfaceAtlasLightingUpdateSpeed,
    settings.surfaceAtlasLightingForceFullUpdate,
  )

/** The tiles an update that is made for `tiles` lights in an image: none while the cache is frozen. */
export const litTiles = (settings: SurfaceAtlasSettings, tiles: number) =>
  surfaceAtlasFrozen(settings) ? 0 : tiles

/** The lights a tile keeps: at most `n` raised to a power of two, held from 1 to `MAX_LIGHTS_PER_TILE`. */
export const lightsPerTile = (n: number) => nextPow2(clamp(Math.round(n), 1, MAX_LIGHTS_PER_TILE))

/** Whether the light tiles of the point lights, the spots and the rectangles are batched by their type (`surfaceAtlasDirectLightingBatchShadows`
 *  at 2) and not each light by itself (0 and 1). */
export const lightTilesPerType = (batchShadows: number) => batchShadows === 2

/** The probes' spacing in texels: the setting raised to a power of two and held from 1 to 8, halved from quality 6. */
export const probeSpacing = (setting: number, quality: number) =>
  nextPow2(clamp(quality >= 6 ? Math.trunc(setting / 2) : setting, 1, IMPRINT_TILE_SIZE))

/** A probe's hemisphere side in rays: the setting times the square root of the quality (from 0.5 to 4), from 1 to 16. */
export const hemisphereResolution = (setting: number, quality: number) =>
  clamp(Math.trunc(setting * Math.sqrt(clamp(quality, 0.5, 4))), 1, 16)
