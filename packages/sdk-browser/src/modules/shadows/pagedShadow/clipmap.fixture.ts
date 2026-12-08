// The sun's clipmap tests' camera and light-space helpers.
import {
  createPagedShadowClipmap,
  type PagedShadowClipmap,
  type PagedShadowDirectionalLightInput,
  type PagedShadowViewport,
} from './clipmap.ts'
import {
  PAGED_SHADOW_DEFAULT_MAPS,
  PAGED_SHADOW_DEFAULT_SHADOWS,
  pagedShadowSunLevels,
  type PagedShadowMapSettings,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { transformAffinePoint } from '../../../../../math/src/vector/vector.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'

export const SUN = { id: 'sun', direction: [0.3, -0.9, 0.2] }
/** A 90° perspective camera (x_clip = x_view); its kind is the camera's `perspective`. */
export const PROJECTION = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0]
export const VIEW = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** The tests' clipmap starts at level 6, whatever the default (`shadowClipmapFirstLevel`): the numbers of its mechanics
 *  — snaps, page shifts, depth ranges — are written for it. */
const SHADOWS = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowClipmapFirstLevel: 6 }
export const LEVELS = pagedShadowSunLevels(SHADOWS)

/** The settings `changes` write over the defaults, at scene frame `frame`. */
export const mapsOf = (changes: Partial<typeof PAGED_SHADOW_DEFAULT_SHADOWS>, frame = 0) =>
  ({
    ...PAGED_SHADOW_DEFAULT_MAPS,
    shadows: { ...SHADOWS, ...changes },
    frame,
    sceneFrame: frame,
  }) as PagedShadowMapSettings

/** The clipmap of `light` (the tests' sun) under `maps`, seen from `eye` through the tests' camera
 *  and `viewport` (a width alone: a square one). */
export function frame(
  cache: PagedShadowCacheManager,
  eye: number[],
  viewport: number | PagedShadowViewport = 1024,
  maps: PagedShadowMapSettings = mapsOf({}),
  light: PagedShadowDirectionalLightInput = SUN,
) {
  return createPagedShadowClipmap(
    cache,
    light,
    { view: VIEW, projection: PROJECTION, perspective: true, eye },
    typeof viewport === 'number' ? { width: viewport, height: viewport } : viewport,
    maps,
  )
}
/** World metres → the clipmap's light space, centimetres. */
export const lightSpace = (clipmap: PagedShadowClipmap, p: number[]) =>
  transformAffinePoint(
    new Float64Array(3),
    clipmap.lightViewRotation,
    p[0] * 100,
    p[1] * 100,
    p[2] * 100,
  )
/** The world direction (metres) of the light-space axis `axis`. */
export const lightAxis = (clipmap: PagedShadowClipmap, axis: number) => {
  const m = clipmap.lightViewRotation
  return [m[axis], m[4 + axis], m[8 + axis]]
}
export const along = (eye: number[], dir: number[], metres: number) =>
  eye.map((v, k) => v + dir[k] * metres)
/** Three frames so the light's entry is cached: uncached, then the uncached → cached step. */
export function cachedClipmap(cache: PagedShadowCacheManager, eye: number[]) {
  for (let n = 0; n < 2; n++) {
    cache.frameStamp = n
    frame(cache, eye).cacheEntry.markRendered(n)
  }
  cache.frameStamp = 2
}
/** `frames` frames of a sun under `maps`, each marked rendered, the last clipmap returned. */
export function renderedFrames(
  cache: PagedShadowCacheManager,
  frames: number,
  maps?: ReturnType<typeof mapsOf>,
) {
  let clipmap!: PagedShadowClipmap
  for (let n = 0; n < frames; n++) {
    cache.frameStamp = n
    clipmap = frame(cache, [0, 0, 0], 1024, maps)
    clipmap.cacheEntry.markRendered(n)
  }
  return clipmap
}
/** A level's view-to-clip in centimetres: the clip depth of the light-space depth `z` (relative to
 *  the eye's level), 1 at the near side and 0 at the far one. */
export const clipDepth = (level: PagedShadowClipmap['levels'][number], z: number) =>
  level.viewToClip[10] * z * 0.01 + level.viewToClip[14]
/** `frames` frames of the sun's first-person clipmap under `maps`, each marked rendered, the last returned. */
export function firstPersonFrames(
  cache: PagedShadowCacheManager,
  frames: number,
  maps: ReturnType<typeof mapsOf> = mapsOf({}),
) {
  let own!: PagedShadowClipmap
  for (let n = 0; n < frames; n++) {
    cache.frameStamp = n
    own = frame(cache, [0, 0, 0], 1024, maps, { ...SUN, firstPerson: true })
    own.cacheEntry.markRendered(n)
  }
  return own
}
/** The distance, in centimetres, a level of absolute level `absoluteLevel` draws its moving casters to in
 *  a 1024-wide frame: its radius less the resolution bias of 1.5 (`pagedShadowClipmapLevelRadiusCm`), in single
 *  precision. */
export const cullingEnd = (absoluteLevel: number) =>
  Math.fround(2 ** Math.fround(absoluteLevel - 1.5 + 1))
