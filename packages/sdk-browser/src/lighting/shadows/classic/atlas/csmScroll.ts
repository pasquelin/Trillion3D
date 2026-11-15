/**
 * THE SCROLL OF A CLASSIC CASCADE'S CACHED MAP (`shadowVirtualEnable` off): when a sun's cascade slides with the view, the part of its cached static depth that the new
 * map still covers is kept instead of drawn again. This file holds the arithmetic of that choice: the cache mode of a cascade (drawn whole, copied as it is, scrolled, or drawn
 * again to refresh the cache) and the rectangle the overlap takes in the current map, past which a static caster is drawn again (`csmCache.ts`). Lengths are in the units of
 * the light's space, any one unit.
 */

/** What a cascade's map draws this frame. */
export type CascadeCacheMode =
  /** No cache: the map is cleared and every caster drawn. */
  | 'uncached'
  /** The cached map is valid as it is: copied, then the movable casters drawn. */
  | 'movable'
  /** The cached map overlaps enough: copied displaced (scrolled), then the movable casters drawn. */
  | 'scrolling'
  /** The cache is drawn again with the static casters, then copied, then the movable casters drawn. */
  | 'refresh'

/** The settings that choose the mode (`r.Shadow.CSMCaching` as `enabled`, `r.Shadow.CSMScrollingOverlapAreaThrottle`, `r.Shadow.MaxCSMScrollingStaticShadowSubjects`). */
export interface CascadeCacheSettings {
  readonly enabled: boolean
  readonly overlapAreaThrottle: number
  readonly maxExtraStaticSubjects: number
}

/** @internal The reference's defaults of the three settings (read by csmScroll.test.ts). */
export const DEFAULT_CASCADE_CACHE: CascadeCacheSettings = {
  enabled: false,
  overlapAreaThrottle: 0.75,
  maxExtraStaticSubjects: 5,
}

/** A cascade's bounding sphere as the light sees it: where its centre lies in the light's space and its radius. */
export interface CascadeBounds {
  readonly centre: readonly [number, number, number]
  readonly radius: number
}

/** A rectangle in the light's plane (x right, y up). */
interface Rect {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

/** A rectangle written in place (`writeOverlap`). */
type HeldRect = { -readonly [K in keyof Rect]: number }
const heldRect = (): HeldRect => ({ minX: 0, minY: 0, maxX: 0, maxY: 0 })

/** The current map's square, the cached one's, and the part they share (an empty one, all zero, where they share none), in the current
 *  map's frame: written by `writeOverlap`, read at once. */
const nowSquare = heldRect()
const beforeSquare = heldRect()
const shared = heldRect()

/**
 * The squares of `current` and `cached`, those of their spheres, the cached one at its displacement from the current one, and their
 * overlap, into `nowSquare`, `beforeSquare` and `shared`. Worked in this one function and written in place: a rectangle or a number
 * handed across a call the optimiser leaves in place is made, or boxed.
 */
function writeOverlap(current: CascadeBounds, cached: CascadeBounds) {
  const dx = cached.centre[0] - current.centre[0]
  const dy = cached.centre[1] - current.centre[1]
  const r = current.radius
  const rc = cached.radius
  nowSquare.minX = 0 - r
  nowSquare.minY = 0 - r
  nowSquare.maxX = 0 + r
  nowSquare.maxY = 0 + r
  beforeSquare.minX = dx - rc
  beforeSquare.minY = dy - rc
  beforeSquare.maxX = dx + rc
  beforeSquare.maxY = dy + rc
  const minX = Math.max(nowSquare.minX, beforeSquare.minX)
  const minY = Math.max(nowSquare.minY, beforeSquare.minY)
  const maxX = Math.min(nowSquare.maxX, beforeSquare.maxX)
  const maxY = Math.min(nowSquare.maxY, beforeSquare.maxY)
  const some = minX < maxX && minY < maxY
  shared.minX = some ? minX : 0
  shared.minY = some ? minY : 0
  shared.maxX = some ? maxX : 0
  shared.maxY = some ? maxY : 0
}

/** The share `writeOverlapAreaRatio` writes, in its one slot: a typed array's, not a record's `{ value }`, whose shape a control's
 *  `{ value: state }` shares, its `value` then held as any value and the share written into it boxed. */
const overlapRatio = new Float64Array(1)

/** The share of the cached map's area that the current map still covers, 0 to 1, into `overlapRatio[0]`. */
function writeOverlapAreaRatio(current: CascadeBounds, cached: CascadeBounds) {
  writeOverlap(current, cached)
  overlapRatio[0] =
    ((shared.maxX - shared.minX) * (shared.maxY - shared.minY)) /
    (cached.radius * cached.radius * 4)
}

/** @internal The share of the cached map's area that the current map still covers, 0 to 1 (`writeOverlapAreaRatio`; read by csmScroll.test.ts). */
export function overlapAreaRatio(current: CascadeBounds, cached: CascadeBounds) {
  writeOverlapAreaRatio(current, cached)
  return overlapRatio[0]!
}

/** What a cached state of a cascade holds of the frame before: whether its map is valid, drawn at the size now asked, and how many static casters it left out. */
export interface CascadeCacheState {
  /** The cached depth exists and has the size the map has now. */
  readonly valid: boolean
  /** The light's orientation, the map's range and the sphere's radius are those of the cache. */
  readonly sameProjection: boolean
  /** The sphere's centre and the map's range are exactly those of the cache. */
  readonly sameCentre: boolean
  /** The static casters the last scroll had to draw again. */
  readonly extraStaticSubjects: number
}

/**
 * The cache mode of a cascade: uncached where the cache is off or the projection turned; the cached map as it is where nothing moved; scrolled where the overlap with the
 * cache is above the throttle; else the cache is drawn again.
 */
export function cascadeCacheMode(
  settings: CascadeCacheSettings,
  state: CascadeCacheState | undefined,
  current: CascadeBounds,
  cached: CascadeBounds | undefined,
): CascadeCacheMode {
  if (!settings.enabled) return 'uncached'
  if (!state || !cached) return 'refresh'
  if (!state.sameProjection) return 'uncached'
  if (!state.valid || state.extraStaticSubjects > settings.maxExtraStaticSubjects) return 'refresh'
  if (state.sameCentre) return 'movable'
  writeOverlapAreaRatio(current, cached)
  return overlapRatio[0]! > settings.overlapAreaThrottle ? 'scrolling' : 'refresh'
}

/** A rectangle as fractions of a map's square: u0, v0, u1, v1, v running down. */
export type ScrollRect = [u0: number, v0: number, u1: number, v1: number]

/** The part of the current map a scroll keeps from the cached one, into `into`: the uv rectangle of the squares' overlap in the current
 *  square, its corners over the square's sides, v running down — what a scrolled frame reads to find the static casters it draws
 *  again (`csmCache.ts`). */
export function writeScrollOverlap(
  current: CascadeBounds,
  cached: CascadeBounds,
  into: ScrollRect,
) {
  writeOverlap(current, cached)
  const view = nowSquare
  const w = view.maxX - view.minX
  const h = view.maxY - view.minY
  into[0] = (shared.minX - view.minX) / w
  into[1] = (view.maxY - shared.maxY) / h
  into[2] = (shared.maxX - view.minX) / w
  into[3] = (view.maxY - shared.minY) / h
  return into
}
