import { sameRange } from '../../../../../../math/src/matrix/matrixElements.ts'
import {
  cascadeCacheMode,
  writeScrollOverlap,
  type CascadeBounds,
  type CascadeCacheMode,
  type CascadeCacheSettings,
} from './csmScroll.ts'

/**
 * THE CACHE OF A SUN'S CLASSIC CASCADES, FRAME TO FRAME (`shadowCsmCaching`): for each cascade the sphere, the clipmap level and the light's direction its cached depths were drawn
 * with, the casters that were static then and how many static casters the last scrolled frame had to draw again. `planCascadeCaches` chooses each cascade's mode from them
 * (`cascadeCacheMode`) and names the cascades whose cache is drawn again whole: a cascade whose projection turned or whose cache overlaps the map too little. The clipmap's
 * pages are on a world grid and shift with the cascade's map (`VsmMapCache.updateLevel`), so a scrolled cascade keeps the pages it still covers and draws the others, which is what the
 * scroll's copy and its strips do; the modes the cascade's pages must not be carried in are the only thing left to decide here.
 */

/** What one cascade held when its cache was last drawn. */
export interface CascadeRecord {
  centre: [number, number, number]
  radius: number
  direction: [number, number, number]
  /** The static casters the last scrolled frame had to draw again (`CascadeCacheState.extraStaticSubjects`). */
  extra: number
  /** The static casters whose depths the cache holds: those `seen` holds at the record's `generation`, which a cache drawn anew moves on —
   *  one map a record, made again only once every `SEEN_RENEWAL` generations. */
  seen: WeakMap<object, number>
  generation: number
}

/**
 * @internal How many generations a cascade's map of casters (`CascadeRecord.seen`) serves before a refresh makes it anew (read by
 * csmCache.test.ts). A refresh moves the generation on and leaves the entries of the casters it no longer covers in the map, ignored,
 * as long as each caster lives: a camera travelling a large world would keep one for every caster a cascade ever covered, several
 * megabytes at 100,000 roots. Made anew, the map holds those of its last `SEEN_RENEWAL` refreshes at most. A cascade refreshes once a
 * frame at the most, so a map is made once in 17 seconds of 60 frames at the fastest, its table grown again to the casters the
 * cascade covers — about one refresh's own work, a thousandth of the refreshes' —, and a small scene's refreshes make under a byte a
 * frame (`csmCacheAlloc.test.ts`); a renewal every few refreshes would make a map and grow its table that often.
 */
export const SEEN_RENEWAL = 1024

/** A cascade this frame: its sphere in the world and whether the clipmap level it lies in is not the one of the frame before (`noteCascadeLevel`). */
export interface CascadeNow {
  readonly centre: readonly [number, number, number]
  readonly radius: number
  readonly levelChanged: boolean
}

/** Notes the clipmap level (the index from the first) cascade `index` is drawn in, in `levels` kept from frame to frame; true where it differs from the last one noted (or none was): the pages of a map made from another level are of another place. */
export function noteCascadeLevel(levels: number[], index: number, level: number) {
  const changed = levels[index] !== level
  levels[index] = level
  return changed
}

/** The casters the cache is made of. */
export interface CascadeRoots {
  readonly count: number
  /** Placement `rank`'s identity. */
  objectAt(rank: number): object
  /** The world box (min then max, six numbers) of placement `rank` when it is a static caster of the light, else undefined. */
  staticBox(rank: number): ArrayLike<number> | undefined
}

/** The light's frame: its direction and the rotation (4x4, column-major, rotation only) from the world to its space. */
export interface CascadeLight {
  readonly direction: readonly [number, number, number]
  readonly rotation: ArrayLike<number>
}

/** Bounds written in place. */
interface Bounds {
  centre: [number, number, number]
  radius: number
}

/** The light-space bounds of a sphere at world centre `centre` (the rotation's three rows applied to it). */
const boundsOf = (
  rotation: ArrayLike<number>,
  centre: readonly [number, number, number],
  radius: number,
  into: Bounds,
): CascadeBounds => {
  // Read by index: a destructured centre walks an iterator.
  const x = centre[0],
    y = centre[1],
    z = centre[2]
  const out = into.centre
  out[0] = rotation[0]! * x + rotation[4]! * y + rotation[8]! * z
  out[1] = rotation[1]! * x + rotation[5]! * y + rotation[9]! * z
  out[2] = rotation[2]! * x + rotation[6]! * y + rotation[10]! * z
  into.radius = radius
  return into
}

/** The light-plane rectangle (min x, min y, max x, max y) of every static caster this frame, four numbers a placement, NaN where it is not a static caster of the light: the corners' extremes, found once for all the cascades. */
let rectScratch = new Float64Array(0)
function fillRects(roots: CascadeRoots, m: ArrayLike<number>) {
  if (rectScratch.length < roots.count * 4) rectScratch = new Float64Array(roots.count * 4)
  for (let rank = 0; rank < roots.count; rank++) {
    const at = rank * 4
    const box = roots.staticBox(rank)
    if (!box) {
      rectScratch[at] = NaN
      continue
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let corner = 0; corner < 8; corner++) {
      const x = box[corner & 1 ? 3 : 0]!
      const y = box[corner & 2 ? 4 : 1]!
      const z = box[corner & 4 ? 5 : 2]!
      const u = m[0]! * x + m[4]! * y + m[8]! * z
      const v = m[1]! * x + m[5]! * y + m[9]! * z
      minX = Math.min(minX, u)
      maxX = Math.max(maxX, u)
      minY = Math.min(minY, v)
      maxY = Math.max(maxY, v)
    }
    rectScratch[at] = minX
    rectScratch[at + 1] = minY
    rectScratch[at + 2] = maxX
    rectScratch[at + 3] = maxY
  }
}

/** Whether the static caster whose rectangle (`fillRects`) begins at `at` of the scratch meets the square of the cascade (around the sphere's
 *  centre `bounds.centre`, the half side `now.radius`): records handed, no number. */
function meetsSquare(at: number, bounds: CascadeBounds, now: CascadeNow) {
  const r = rectScratch
  const half = now.radius
  return !(
    Number.isNaN(r[at]!) ||
    r[at + 2]! < bounds.centre[0] - half ||
    r[at]! > bounds.centre[0] + half ||
    r[at + 3]! < bounds.centre[1] - half ||
    r[at + 1]! > bounds.centre[1] + half
  )
}

/** Whether `record`'s cache holds `object`'s depths. */
const holds = (record: CascadeRecord, object: object) =>
  record.seen.get(object) === record.generation

/** The rectangles of the cascade's scroll, written in place (`writeScrollOverlap`). */
const scroll = {
  onCached: [0, 0, 0, 0] as [number, number, number, number],
  onCurrent: [0, 0, 0, 0] as [number, number, number, number],
  zOffset: 0,
}

/** The static casters a scrolled frame draws again: those the cache does not hold and those that reach into the strips the cascade newly covers. A loop of its own, the
 *  scroll written in place: where a closure over the casters, the scroll's rectangles and their destructuring were made at each frame. */
function extraStatics(
  roots: CascadeRoots,
  record: CascadeRecord,
  now: CascadeNow,
  nowBounds: CascadeBounds,
  cached: CascadeBounds,
) {
  writeScrollOverlap(nowBounds, cached, 1, scroll)
  const on = scroll.onCurrent
  const side = nowBounds.radius * 2
  const left = nowBounds.centre[0] - nowBounds.radius + on[0] * side
  const right = nowBounds.centre[0] - nowBounds.radius + on[2] * side
  const top = nowBounds.centre[1] + nowBounds.radius - on[1] * side
  const bottom = nowBounds.centre[1] + nowBounds.radius - on[3] * side
  const r = rectScratch
  let extra = 0
  for (let rank = 0; rank < roots.count; rank++) {
    const at = rank * 4
    if (!meetsSquare(at, nowBounds, now)) continue
    const object = roots.objectAt(rank)
    if (
      !holds(record, object) ||
      r[at + 3]! > top ||
      r[at + 1]! < bottom ||
      r[at]! < left ||
      r[at + 2]! > right
    ) {
      extra++
      record.seen.set(object, record.generation)
    }
  }
  return extra
}

/** A cascade's cache drawn anew at `now`: the record takes its sphere and the static casters its depths hold, a generation on — its map
 *  of them kept, where a set was made at each refresh, and made anew once every `SEEN_RENEWAL` generations, the entries of the
 *  generations before let go with it. */
function refreshRecord(
  record: CascadeRecord,
  now: CascadeNow,
  light: CascadeLight,
  roots: CascadeRoots,
  nowBounds: CascadeBounds,
) {
  for (let i = 0; i < 3; i++) record.centre[i] = now.centre[i]!
  record.radius = now.radius
  for (let i = 0; i < 3; i++) record.direction[i] = light.direction[i]!
  record.extra = 0
  record.generation++
  if (record.generation % SEEN_RENEWAL === 0) record.seen = new WeakMap()
  for (let rank = 0; rank < roots.count; rank++)
    if (meetsSquare(rank * 4, nowBounds, now))
      record.seen.set(roots.objectAt(rank), record.generation)
}

/** The cascades whose pages are not carried over this frame (`planCascadeCaches`): their first `count` of `ranks`, written again at each call. */
export interface CascadeDrops {
  readonly ranks: number[]
  count: number
}
const drops: CascadeDrops = { ranks: [], count: 0 }
/** What a cascade's cache held, handed to `cascadeCacheMode`, written for each cascade. */
const cacheState = {
  valid: false,
  sameProjection: false,
  sameCentre: false,
  extraStaticSubjects: 0,
}

const boundsNow: Bounds = { centre: [0, 0, 0], radius: 0 }
const boundsCached: Bounds = { centre: [0, 0, 0], radius: 0 }

/**
 * The cache modes of a sun's cascades this frame, and the cascades (their index, that of their map past the clipmap's levels) whose pages must not be carried over (a cascade whose cache is drawn again whole: `refresh` or `uncached`).
 * `records` is the sun's, by cascade, kept from frame to frame and updated here; a record for each of the first `count` cascades of `cascades`. The drops returned are a record the next call writes again.
 */
export function planCascadeCaches(
  settings: CascadeCacheSettings,
  records: CascadeRecord[],
  cascades: readonly CascadeNow[],
  light: CascadeLight,
  roots: CascadeRoots,
  count = cascades.length,
) {
  drops.count = 0
  if (records.length !== count) records.length = count
  fillRects(roots, light.rotation)
  for (let k = 0; k < count; k++) {
    const now = cascades[k]!
    const record = records[k]
    const nowBounds = boundsOf(light.rotation, now.centre, now.radius, boundsNow)
    const cached = record && boundsOf(light.rotation, record.centre, record.radius, boundsCached)
    if (record) {
      cacheState.valid = !now.levelChanged
      cacheState.sameProjection =
        sameRange(record.direction, light.direction, 3) && record.radius === now.radius
      cacheState.sameCentre = sameRange(record.centre, now.centre, 3)
      cacheState.extraStaticSubjects = record.extra
    }
    const mode: CascadeCacheMode = cascadeCacheMode(
      settings,
      record && cacheState,
      nowBounds,
      cached,
    )
    if (mode === 'refresh' || mode === 'uncached') {
      drops.ranks[drops.count++] = k
      const fresh = (records[k] ??= {
        centre: [0, 0, 0],
        radius: 0,
        direction: [0, 0, 0],
        extra: 0,
        seen: new WeakMap(),
        generation: 0,
      })
      refreshRecord(fresh, now, light, roots, nowBounds)
    } else if (mode === 'scrolling' && record && cached) {
      record.extra = extraStatics(roots, record, now, nowBounds, cached)
    }
  }
  return drops
}
