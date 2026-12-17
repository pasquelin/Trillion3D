import { fnv1a } from '../../../../../../math/src/scalar/textHash.ts'
import { alignUp } from '../../../../../../math/src/scalar/integers.ts'
import { TAU } from '../../../../../../math/src/constants.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import {
  clamp,
  lerp,
  saturate,
  smoothstep as smooth,
} from '../../../../../../math/src/scalar/reals.ts'
import { frustumPlanesFromMatrix } from '../../../../../../math/src/geometry/frustum/frustum.ts'
import { wordViews } from '../../../../gpu/core/wordViews.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import { GRASS_BLADE_DEFAULTS } from '../varietyDefaults.ts'
import { bladeFar, bladeLeafArea, bladeSeenFace, bladeToEye } from './blade.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  groundAt,
  groundBlockMax,
  groundBlockRange,
  type GroundTexels,
} from './groundClipmapWgsl.ts'
import {
  bladeUnderObject,
  UNDERSIDE_TEXEL,
  undersideTileClears,
  type UndersideTexels,
} from './undersideWgsl.ts'
import {
  BLADE_ALBEDO,
  BLADE_DRY_PATCH,
  BLADE_HEIGHT_LAYER,
  BLADE_LOD_PIXELS,
  BLADE_LOD_SPREAD,
  BLADE_CARD_PIXELS,
  BLADE_CARDS,
  BLADE_TUFT,
  BLADE_MAX_RINGS,
  BLADE_MIN_PIXELS,
  BLADE_NEAR_FADE,
  BLADE_NEAR_LEVELS,
  BLADE_NEAR_SALT,
  BLADE_NO_RECORD,
  BLADE_NONE,
  BLADE_NORMAL_BITS,
  BLADE_ONE_TRIANGLE_RANGE,
  BLADE_PYRAMID,
  BLADE_RING_SLOTS,
  BLADE_SALT,
  BLADE_SEED,
  BLADE_TILE,
  BLADE_TILE_INSIDE,
  BLADE_TILE_LEVELS,
  BLADE_NEAR_TAKEN,
  BLADE_TINT_DEPTH,
  BLADE_TOP_COUNTER,
  BLADE_UNDERSIDE,
} from './seedWgsl.ts'

/**
 * THE SEEDING ON THE PROCESSOR: what the host writes the seeding's uniform from
 * (`bladeSeedValues`, `writeBladeSeed`), and the TypeScript twin of its shader (`seedWgsl.ts`), step
 * for step, in the same order of operations: a test runs both on the same values.
 */

/** The projected spacing of the blades, in pixels, past which the rings thin them: the first
 *  ring's radius `d0` is the distance where the lattice's cells shrink to it. */
const BLADE_SPACING_PIXELS = 2.5
/** The most a ring's radius may hold of its tiles' side, `d0 / (BLADE_TILE · cell)`: what bounds
 *  the cells a ring holds, a narrow view thinning sooner. */
const BLADE_RING_TILES = 40
/** The ranges' rooms are counted in whole steps of this many blades: they move by steps alone. */
export const BLADE_ROOM_STEP = 1 << 12
/** The share of the ground the blades hide near the eye that the near rings hold (`nearCover`'s
 *  default): the density there rises until the blades, seen at their distance and the eye's height,
 *  hide this much of it (`bladeNearValues`).
 *  @internal */
export const BLADE_NEAR_COVER = GRASS_BLADE_DEFAULTS.nearCover
/** The mean share of a blade's leaf its outline shows to an eye looking along the ground, its faces
 *  turned every way: what makes a leaf area seen at a grazing angle a hidden share. */
export const BLADE_SILHOUETTE = 0.75

/**
 * The blades a variety's four ranges hold for rings of `across` cells a radius (`d0 / cell`):
 * `π across²` in whole steps — a ring holds `(3π/4) across²` cells (`seedWgsl.ts`) and keeps about
 * half of them (`bladeThinKeeps`), the frustum a share of the ring, a farther ring's blades thinned
 * by their width in pixels (`bladeRange`); but the first ring's disc holds a third more cells, and
 * an eye low over the ground looking along it with a wide view at 4K keeps nearly all of its
 * nearest ring's within the frustum: four per cent more than `(3π/4) across²`, which lost them in
 * the farthest range. `across` is `BLADE_TILE · BLADE_RING_TILES` at most, so the records are
 * bounded whatever the density (`BLADE_RECORDS_MOST`). Half is the nearest range's, a quarter the
 * middle's, an eighth each the farthest's and the one-triangle range's — the blades under
 * `BLADE_LOD_PIXELS[2]` about as many as those between it and `BLADE_LOD_PIXELS[1]`, a ring's
 * blades halving as their height in pixels does —: a surplus passes to the other ranges, into the
 * nearest's from its top alone (`bladeSpill`).
 *  @internal */
export const bladeRecordsFor = (across: number) =>
  alignUp(Math.PI * across * across, BLADE_ROOM_STEP)

/**
 * The fifth range's room (`BLADE_DITHER_RANGE`), past the four: the near rings' own `near`
 * (`bladeNearRecords`). The near blades coming or going are the near levels' own blades in the
 * band of `BLADE_NEAR_FADE` about their level's share (`bladeNearFade`): a part of those the near
 * rings keep, which `near` counts every way about the eye — no estimate of the part. Past it, they
 * take their own range's place (`bladeDitherPlace`).
 */
const bladeDitherRecords = (near: number) => near

/**
 * The one-triangle range's room, the first (`bladeRangeBase`), for `records` blades of the rings
 * (`bladeRecordsFor`) and `near` of the near rings (`bladeNearRecords`): an eighth of the rings'; or,
 * the variety sown with tufts (`cards`), its cards' room alone (`BLADE_CARD_RANGE`), made for every
 * card those blades may ask. A card stands for `BLADE_TUFT` blades gone to a tuft, which take no
 * other place (`bladeRange`): so the cards never pass `1 / BLADE_TUFT` of the blades the rooms are
 * made for, the near rings' among them — those of a short, wide variety may be few pixels tall —,
 * the fifth range's never (`bladeDithers`); in whole steps of the rooms. A surplus would take no
 * blade's place (`bladeSpill`).
 */
const bladeOneTriangleRecords = (records: number, near: number, cards: boolean) =>
  cards ? alignUp((records + near) / BLADE_TUFT, BLADE_ROOM_STEP) : records / 8

/** The rings' blades at their widest (`bladeRecordsFor`). */
const BLADE_RING_RECORDS_MOST = bladeRecordsFor(BLADE_TILE * BLADE_RING_TILES)
/** The most blades a variety's ranges hold: the rings at their widest, as many again for the near
 *  rings' (`bladeNearRecords`), the fifth range's room for that many (`bladeDitherRecords`), and the
 *  one-triangle range's room made the tufts' cards' (`bladeOneTriangleRecords`). */
export const BLADE_RECORDS_MOST =
  bladeOneTriangleRecords(BLADE_RING_RECORDS_MOST, BLADE_RING_RECORDS_MOST, true) +
  (7 * BLADE_RING_RECORDS_MOST) / 8 +
  BLADE_RING_RECORDS_MOST +
  bladeDitherRecords(BLADE_RING_RECORDS_MOST)

/** Steps of the sum of the near rings' blades over their zone (`bladeNearRecords`). */
const BLADE_NEAR_STEPS = 64

/**
 * The blades the near rings add to the rings' (`bladeRecordsFor`) at most, in whole steps of the
 * rooms: the density they ask past the variety's own (`bladeNearDensity`) times the variety's blades
 * a square metre — its density scale counted to 1 at most, as a cell holds one blade — summed over
 * the ground from the eye's height to the near zone's end, every blade within the frustum, as an
 * eye looking down at its feet with a wide view may see them all. Never more than the rings':
 * `64 π (d0 / 8)²` blades of `cell²` each at most.
 */
function bladeNearRecords(uni: BladeSeedValues, density: number, densityScale: number) {
  if (uni.fine === 0) return 0
  const a = uni.lift,
    step = (uni.nearEnd - a) / BLADE_NEAR_STEPS
  let sum = 0
  // Simpson's rule over the zone, the density asked smooth but for its hold at `nearMost`.
  for (let i = 0; i <= BLADE_NEAR_STEPS; i++) {
    const d = a + i * step,
      weight = i === 0 || i === BLADE_NEAR_STEPS ? 1 : i & 1 ? 4 : 2
    sum += weight * (bladeNearDensity(uni, d) - 1) * d
  }
  const blades = ((density / 100) * Math.min(densityScale, 1) * TAU * (sum * step)) / 3
  return alignUp(blades, BLADE_ROOM_STEP)
}

type Vec2 = [number, number]
type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** The seeding's uniform by its members, as the shader runner builds a structure: what
 *  `writeBladeSeed` writes and the twin reads. */
export interface BladeSeedValues {
  localToClip: number[]
  planes: Vec4[]
  eye: Vec3
  lift: number
  forward: Vec3
  focal: number
  rootColor: Vec3
  near: number
  bladeHeight: Vec2
  bladeWidth: Vec2
  ground: Vec2
  allowed: Vec2
  cell: number
  d0: number
  start: number
  end: number
  densityScale: number
  clumpSize: number
  clumping: number
  variationScale: number
  variationAmount: number
  dryness: number
  drynessVariation: number
  nearSpan: number
  nearEnd: number
  nearMost: number
  seed: number
  width: number
  height: number
  rings: number
  tileSide: number
  flags: number
  fine: number
  ditherEnd: number
  ranges: Vec4
  nearRadius: Vec4
  /** The terrain's local axes in the world, a column each (`BladeSpace.axes`). */
  axes: Vec4[]
  ringOrigin: Vec4[]
}

/** What a view gives the seeding at an image: the eye in the terrain's local metres and its height
 *  over the ground under it (`lift`); the terrain's local metres relative to the eye to clip space,
 *  column-major (`localToClip`, reverse-Z, depth from 0 far to 1 near); the view's forward there, its
 *  focal length in pixels at a unit depth, its near plane and its size in pixels; whether the depth
 *  pyramid is this image's (`pyramid`) and the surfaces' base colour drawn (`albedo`); whether the
 *  objects' undersides over the terrain are bound and clear the blades under them (`underside`,
 *  `BLADE_UNDERSIDE`; none, no blade cleared). */
export interface BladeSeedView {
  readonly eye: readonly [number, number, number]
  readonly lift: number
  readonly localToClip: ArrayLike<number>
  readonly forward: readonly [number, number, number]
  readonly focal: number
  readonly near: number
  readonly width: number
  readonly height: number
  readonly pyramid: boolean
  readonly albedo: boolean
  readonly underside?: boolean
  /** The terrain's local axes in the world, column-major, three numbers a column
   *  (`BladeSpace.axes`): the world's frame the blades' seen width is read in (`bladeToEye`). None:
   *  the world's own. */
  readonly axes?: ArrayLike<number>
}

/** The seed of a variety: its grass's name and its rank among the grass's varieties. */
export const bladeSeedOf = (grass: string, rank: number) => fnv1a(`${grass}#${rank}`) | 0

/** The engine's frustum planes (`frustumPlanesFromMatrix`), read from here into the uniform. */
const FRUSTUM_PLANES = new Float64Array(24)

/** The planes of the frustum of `m` into `planes`, inward and unit, in the engine's slots; a plane
 *  of no normal — an infinite far — holds every point. */
function bladeFrustumPlanes(planes: Vec4[], m: ArrayLike<number>) {
  frustumPlanesFromMatrix(FRUSTUM_PLANES, m)
  for (let p = 0; p < 6; p++) for (let c = 0; c < 4; c++) planes[p]![c] = FRUSTUM_PLANES[4 * p + c]!
}

const vec4s = (count: number) => Array.from({ length: count }, (): Vec4 => [0, 0, 0, 0])

/** A seeding's uniform to fill (`bladeSeedValues`): what a variety's lists hold, filled in place at
 *  each image. */
export const createBladeSeedValues = (): BladeSeedValues => ({
  localToClip: new Array<number>(16).fill(0),
  planes: vec4s(6),
  eye: [0, 0, 0],
  lift: 0,
  forward: [0, 0, 0],
  focal: 0,
  rootColor: [0, 0, 0],
  near: 0,
  bladeHeight: [0, 0],
  bladeWidth: [0, 0],
  ground: [0, 0],
  allowed: [0, 0],
  cell: 0,
  d0: 0,
  start: 0,
  end: 0,
  densityScale: 0,
  clumpSize: 0,
  clumping: 0,
  variationScale: 0,
  variationAmount: 0,
  dryness: 0,
  drynessVariation: 0,
  nearSpan: 0,
  nearEnd: 0,
  nearMost: 0,
  seed: 0,
  width: 0,
  height: 0,
  rings: 0,
  tileSide: 0,
  flags: 0,
  fine: 0,
  ditherEnd: 0,
  ranges: [0, 0, 0, 0],
  nearRadius: [0, 0, 0, 0],
  axes: [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
  ],
  ringOrigin: vec4s(BLADE_RING_SLOTS),
})

/**
 * The near rings of `variety` on a view, written into `into`: the distance `nearSpan` within which
 * the variety's own blades hide less than `nearCover` of the ground — a leaf area `L`
 * (`bladeLeafArea`) seen from `lift` metres at a distance `d` hides `1 − exp(−L · BLADE_SILHOUETTE ·
 * d / lift)` —, so the density asked rises as `nearSpan / d` within it to hide that share at every
 * distance; the near zone's end `nearEnd`, no farther than `nearSpan`, than where the mean blade
 * narrows to `BLADE_MIN_PIXELS` (past it a blade is drawn by its chance, `bladeRange`) nor than
 * where the finest near ring kept would pass its tiles: level `−j` is kept while
 * `4^(j − 1) < nearSpan / lift`, so the finest's tiles reach `d0 · 2^−J > (d0 / 2) · √(lift /
 * nearSpan)`, which the end keeps a cell short of — or `d0 / 8`, a parent cell short, where the
 * third level is kept, whichever is the farther: every near ring lies within `d0 · 2^−j`, the
 * tiles of every ring, whatever the eye's height and the focal length, and a meadow that needs
 * one or two levels keeps the cover it asks out to their reach —;
 * and the near levels, `fine`: level `−j` while the density asked passes
 * `4^(j − 1)` somewhere past the eye's height, its ring a parent cell past where it does
 * (`nearRadius`), `BLADE_NEAR_LEVELS` at most; the density asked held to `4^fine` (`nearMost`),
 * which it never passes past the eye's height. So the density asked at a distance moves with the
 * eye's height and the focal length with no step: a level comes or goes only where it holds no
 * blade. None with no lift, no leaf or no room. The leaf area and the mean width are the world's,
 * the variety read back from the terrain's local metres by its stretch (`axes`), and every
 * distance a local one: the near zone, in the world's metres, is the same however the terrain is
 * stretched.
 */
function bladeNearValues(variety: CheckedBlades, into: BladeSeedValues) {
  // The terrain's stretch from its axes (`BladeSpace`): the variety's leaf area and mean width read
  // in the world's metres, undoing `localBlades` — its density over `sx · sz`, its sizes times
  // `least` —, and the distances they give brought to the local metres by `across`. Every number
  // read from `into`, written before: a number passed to a call the optimiser does not inline is
  // boxed, 16 bytes an image (`bladesFrameAlloc.test.ts`).
  const a = into.axes,
    sx = length3(a[0]![0]!, a[0]![1]!, a[0]![2]!),
    sy = length3(a[1]![0]!, a[1]![1]!, a[1]![2]!),
    sz = length3(a[2]![0]!, a[2]![1]!, a[2]![2]!),
    least = Math.min(sx, sy, sz),
    across = Math.sqrt(sx * sz)
  const { cell, lift, d0, focal } = into,
    leaf = (bladeLeafArea(variety) * least * least) / (sx * sz),
    cover = Math.min(variety.nearCover, 0.99),
    // From `lift · across` world metres the world's span is `across` times this: in local metres,
    // this.
    span = leaf > 0 ? (-Math.log(1 - cover) * lift) / (leaf * BLADE_SILHOUETTE) : 0,
    wide = 0.5 * (variety.blades.width[0] + variety.blades.width[1]) * least,
    tiles = Math.max(d0 / 8 - cell / 4, (d0 / 2) * Math.sqrt(lift / span) - cell),
    end = Math.min(span, (wide * focal) / (BLADE_MIN_PIXELS * across), tiles)
  let fine = 0
  for (let j = 1; j <= BLADE_NEAR_LEVELS; j++) {
    const reach = Math.min(end, span / 4 ** (j - 1))
    if (!(reach > lift)) break
    into.nearRadius[j - 1] = reach + cell * 2 ** (1 - j)
    fine = j
  }
  into.nearRadius.fill(0, fine)
  into.fine = fine
  into.nearSpan = fine > 0 ? span : 0
  into.nearEnd = fine > 0 ? end : 0
  into.nearMost = 4 ** fine
}

/**
 * The seeding's uniform for `variety` on a view (`BladeSeedView`): the lattice's cell from its
 * density, the first ring's radius where the cells shrink to `BLADE_SPACING_PIXELS` (no further
 * than `BLADE_RING_TILES` tiles), the rings to reach its end — `BLADE_MAX_RINGS` at most —, the
 * tiles a side that hold a ring and each ring's first cell about the eye; `densityScale` the
 * world's density factor where the variety follows it, read at each image; `ground` the terrain's
 * lowest and highest heights; the near rings (`bladeNearValues`); the ranges' bases from the rings'
 * cells (`bladeRecordsFor`) and the near rings' blades (`bladeNearRecords`). Written
 * into `into` — the variety's own (`bladeSeedValuesOf`), filled at each image allocating nothing —
 * and answered; none where no blade can grow.
 */
export function bladeSeedValues(
  variety: CheckedBlades,
  densityScale: number,
  seed: number,
  view: BladeSeedView,
  ground: readonly [number, number],
  into: BladeSeedValues = createBladeSeedValues(),
): BladeSeedValues | undefined {
  const { blades, density, endCullDistance: end } = variety
  if (!(density > 0 && densityScale > 0 && end > 0 && blades.height[1] > 0 && view.focal > 0))
    return undefined
  const cell = 10 / Math.sqrt(density)
  const across =
    BLADE_TILE * Math.min(view.focal / (BLADE_TILE * BLADE_SPACING_PIXELS), BLADE_RING_TILES)
  const d0 = across * cell
  // Past the last ring no blade is sown: `d0 · 2^15`, hundreds of kilometres at the least density.
  const top = clamp(Math.ceil(Math.log2(end / d0)), 0, BLADE_MAX_RINGS - 1)
  const half = Math.ceil(d0 / (BLADE_TILE * cell) + 1.25 / BLADE_TILE)
  into.rings = top + 1
  into.cell = cell
  into.d0 = d0
  into.end = end
  into.densityScale = densityScale
  into.seed = seed
  into.tileSide = 2 * half + 1
  // Every number the parts below read is read from `into`, written above: a number passed to a
  // call the optimiser does not inline is boxed (`bladeNearValues`).
  placeRings(into, view, half)
  copyView(into, view, ground)
  copyVariety(into, variety)
  into.flags = seedFlags(variety, view)
  bladeNearValues(variety, into)
  // The one-triangle range first, from record 0 (`bladeRangeBase`) — the tufts' cards' where it
  // sows them (`bladeOneTriangleRecords`) —, then the nearest, the middle and the farthest. The
  // near rings' blades added to the farthest range's room: short ones drawn there however near,
  // tall ones once the nearest range, half the rings' room, is full; its surplus passes to the
  // middle's, then to the nearest's room from its top (`bladeSpill`). The fifth range past them,
  // for the near blades coming or going (`bladeDitherRecords`).
  const records = bladeRecordsFor(across),
    ranges = into.ranges,
    near = bladeNearRecords(into, density, densityScale),
    first = bladeOneTriangleRecords(records, near, (into.flags & BLADE_CARDS) !== 0)
  ranges[0] = first
  ranges[1] = first + records / 2
  ranges[2] = first + (3 * records) / 4
  ranges[3] = first + (7 * records) / 8 + near
  into.ditherEnd = ranges[3] + bladeDitherRecords(near)
  return into
}

/** Each ring slot's first cell about the eye of `view` (`ringOrigin`), `half` the tiles a side
 *  past the eye's, by the cell `into` holds. */
function placeRings(into: BladeSeedValues, view: BladeSeedView, half: number) {
  for (let r = 0; r < BLADE_RING_SLOTS; r++) {
    const tile = BLADE_TILE * into.cell * 2 ** ringLevel(into, r),
      origin = into.ringOrigin[r]!
    origin[0] = BLADE_TILE * (Math.floor(view.eye[0] / tile) - half)
    origin[1] = BLADE_TILE * (Math.floor(view.eye[2] / tile) - half)
  }
}

/** What the seeding reads of `view` and of the terrain's `ground` heights, copied into `into`. */
function copyView(into: BladeSeedValues, view: BladeSeedView, ground: readonly [number, number]) {
  // Each list written member by member: a helper shared by lists of several kinds was not inlined
  // and boxed the numbers it moved, 352 bytes an image (`seedAlloc.test.ts`).
  const m = view.localToClip
  for (let k = 0; k < 16; k++) into.localToClip[k] = m[k]!
  bladeFrustumPlanes(into.planes, m)
  for (let k = 0; k < 3; k++) {
    into.eye[k] = view.eye[k]!
    into.forward[k] = view.forward[k]!
  }
  const axes = view.axes
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 3; r++) into.axes[c]![r] = axes ? axes[3 * c + r]! : c === r ? 1 : 0
  into.lift = Math.max(0, view.lift)
  into.focal = view.focal
  into.near = view.near
  into.width = view.width
  into.height = view.height
  into.ground[0] = ground[0]
  into.ground[1] = ground[1]
}

/** What the seeding reads of `variety`, copied into `into` — its clumps' size by the cell `into`
 *  holds. */
function copyVariety(into: BladeSeedValues, variety: CheckedBlades) {
  const { blades } = variety,
    h0 = blades.height[0],
    h1 = blades.height[1]
  for (let k = 0; k < 3; k++) into.rootColor[k] = blades.rootColor[k]!
  into.bladeHeight[0] = h0
  into.bladeHeight[1] = h1
  into.bladeWidth[0] = blades.width[0]
  into.bladeWidth[1] = blades.width[1]
  into.allowed[0] = variety.allowedDensityRange[0]
  into.allowed[1] = variety.allowedDensityRange[1]
  into.start = variety.startCullDistance
  into.clumpSize = Math.max(1.5 * (h0 + h1), 4 * into.cell)
  into.clumping = blades.clumping
  into.variationScale = blades.heightVariation.scale
  into.variationAmount = blades.heightVariation.amount
  into.dryness = blades.dryness
  into.drynessVariation = blades.drynessVariation
}

/** The seeding's flags for `variety` on `view`. */
const seedFlags = (variety: CheckedBlades, view: BladeSeedView) =>
  (view.pyramid ? BLADE_PYRAMID : 0) |
  (variety.blades.heightLayer !== null ? BLADE_HEIGHT_LAYER : 0) |
  (view.albedo ? BLADE_ALBEDO : 0) |
  (view.underside ? BLADE_UNDERSIDE : 0) |
  (variety.tuftCards ? BLADE_CARDS : 0)

/** The first pass's threads, a tile of every ring, the near ones too: fixed by the rings alone. */
export const bladeTileThreads = (uni: BladeSeedValues) => (uni.rings + uni.fine) * uni.tileSide ** 2

/** `ringLevel`'s twin: the level of slot `r` of `ringOrigin`. */
const ringLevel = (uni: BladeSeedValues, r: number) => (r < uni.rings ? r : uni.rings - 1 - r)

/** @internal The slot of level `k` in `ringOrigin`: `ringLevel`'s inverse. */
export const ringSlot = (uni: BladeSeedValues, k: number) => (k >= 0 ? k : uni.rings - 1 - k)

/** `uni` written into the uniform's words `words` (`BLADE_SEED.words` of them). */
export function writeBladeSeed(words: ArrayBuffer, uni: BladeSeedValues) {
  const { f, i, u } = wordViews(words),
    at = BLADE_SEED.at
  f.set(uni.localToClip, at.localToClip)
  for (let k = 0; k < 6; k++) f.set(uni.planes[k]!, at.planes + 4 * k)
  f.set(uni.eye, at.eye)
  f[at.lift] = uni.lift
  f.set(uni.forward, at.forward)
  f[at.focal] = uni.focal
  f.set(uni.rootColor, at.rootColor)
  f[at.near] = uni.near
  f.set(uni.bladeHeight, at.bladeHeight)
  f.set(uni.bladeWidth, at.bladeWidth)
  f.set(uni.ground, at.ground)
  f.set(uni.allowed, at.allowed)
  // Each member by its name: one read by a key computed at run time is a generic load, which
  // boxes a fraction.
  f[at.cell] = uni.cell
  f[at.d0] = uni.d0
  f[at.start] = uni.start
  f[at.end] = uni.end
  f[at.densityScale] = uni.densityScale
  f[at.clumpSize] = uni.clumpSize
  f[at.clumping] = uni.clumping
  f[at.variationScale] = uni.variationScale
  f[at.variationAmount] = uni.variationAmount
  f[at.dryness] = uni.dryness
  f[at.drynessVariation] = uni.drynessVariation
  f[at.nearSpan] = uni.nearSpan
  f[at.nearEnd] = uni.nearEnd
  f[at.nearMost] = uni.nearMost
  i[at.seed] = uni.seed
  u[at.width] = uni.width
  u[at.height] = uni.height
  u[at.rings] = uni.rings
  u[at.tileSide] = uni.tileSide
  u[at.flags] = uni.flags
  u[at.fine] = uni.fine
  u[at.ditherEnd] = uni.ditherEnd
  u.set(uni.ranges, at.ranges)
  f.set(uni.nearRadius, at.nearRadius)
  for (let k = 0; k < 3; k++) f.set(uni.axes[k]!, at.axes + 4 * k)
  for (let k = 0; k < BLADE_RING_SLOTS; k++) i.set(uni.ringOrigin[k]!, at.ringOrigin + 4 * k)
}

// ---- The twin of `seedWgsl.ts` ----

/** `rand4dPcg32`'s twin: four 32-bit words of a 4D integer point. */
export function rand4dPcg32(p: readonly number[]) {
  const v = p.map((c) => (Math.imul(c >>> 0, 1664525) + 1013904223) >>> 0)
  const round = () => {
    v[0] = (v[0]! + Math.imul(v[1]!, v[3]!)) >>> 0
    v[1] = (v[1]! + Math.imul(v[2]!, v[0]!)) >>> 0
    v[2] = (v[2]! + Math.imul(v[0]!, v[1]!)) >>> 0
    v[3] = (v[3]! + Math.imul(v[1]!, v[2]!)) >>> 0
  }
  round()
  for (let k = 0; k < 4; k++) v[k] = (v[k]! ^ (v[k]! >>> 16)) >>> 0
  round()
  return v
}

/** WGSL's `smoothstep`, from `e0` to `e1`: what the twins of the seeding and of the raster
 *  (`blade.ts`) read. */
export const smoothstepBetween = (e0: number, e1: number, x: number) =>
  smooth(saturate((x - e0) / (e1 - e0)))

/** @internal */
export const bladeHash = (uni: BladeSeedValues, x: number, z: number, salt: number) =>
  rand4dPcg32([x, z, salt, uni.seed])
export const bladeUnit = (w: number) => (w >>> 8) * (1 / 16777216)

const ringCentre = (uni: BladeSeedValues, c: number, k: number) => (c + 0.5) * (uni.cell * 2 ** k)
function ringDistance(uni: BladeSeedValues, x: number, z: number) {
  const dx = x - uni.eye[0],
    dz = z - uni.eye[2]
  return Math.sqrt(dx * dx + dz * dz + uni.lift * uni.lift)
}
/** @internal */
export const ringRadius = (uni: BladeSeedValues, k: number) =>
  k < 0 ? uni.nearRadius[-1 - k]! : uni.d0 * 2 ** k

/** Whether cell `(x, z)` of level `k` is opened by ring `k − 1`, a level over the lowest. */
const bladeCellOpened = (uni: BladeSeedValues, x: number, z: number, k: number) =>
  k > -uni.fine &&
  ringDistance(uni, ringCentre(uni, x, k), ringCentre(uni, z, k)) < ringRadius(uni, k - 1)

/** `bladeAncestorsOpen`'s twin. */
function bladeAncestorsOpen(
  uni: BladeSeedValues,
  x: number,
  z: number,
  start: number,
  stop: number,
) {
  for (let m = start; m <= stop; m++) {
    x >>= 1
    z >>= 1
    if (ringDistance(uni, ringCentre(uni, x, m), ringCentre(uni, z, m)) >= ringRadius(uni, m - 1))
      return false
  }
  return true
}

/** Whether cell `(x, z)` of level `k` is a leaf of the rings' quadtree, whole: what the passes
 *  answer by `bladeTileOpen` of its tile and `bladeCellLeaf` of it.
 *  @internal */
export const bladeLeaf = (uni: BladeSeedValues, x: number, z: number, k: number) =>
  !bladeCellOpened(uni, x, z, k) && bladeAncestorsOpen(uni, x, z, k + 1, uni.rings)

/** `bladeLeaf`'s twin (`seedWgsl.ts`): the cell's test and its ancestors' below its tile's own.
 *  @internal */
export const bladeCellLeaf = (uni: BladeSeedValues, x: number, z: number, k: number) =>
  !bladeCellOpened(uni, x, z, k) &&
  bladeAncestorsOpen(uni, x, z, k + 1, Math.min(k + BLADE_TILE_LEVELS - 1, uni.rings))

/** `bladeTileOpen`'s twin: the ancestors the cells of the tile of level `k` from `(fx, fz)` share.
 *  @internal */
export const bladeTileOpen = (uni: BladeSeedValues, k: number, fx: number, fz: number) =>
  bladeAncestorsOpen(
    uni,
    fx >> (BLADE_TILE_LEVELS - 1),
    fz >> (BLADE_TILE_LEVELS - 1),
    k + BLADE_TILE_LEVELS,
    uni.rings,
  )

/** @internal `bladeChild`'s twin. */
export function bladeChild(uni: BladeSeedValues, x: number, z: number, k: number): Vec2 {
  const h = bladeHash(uni, x, z, k)[0]!
  return [h >>> 31, (h >>> 30) & 1]
}

/** @internal `bladeCell`'s twin: the level-0 cell cell `(x, z)` of level `k` carries. */
export function bladeCell(uni: BladeSeedValues, x: number, z: number, k: number): Vec2 {
  let bx = x,
    bz = z
  for (let m = k; m > 0; m--) {
    const [cx, cz] = bladeChild(uni, bx, bz, m)
    bx = bx * 2 + cx
    bz = bz * 2 + cz
  }
  return [bx, bz]
}

/** @internal `bladeCarried`'s twin. */
export function bladeCarried(uni: BladeSeedValues, x: number, z: number, k: number) {
  const [cx, cz] = bladeChild(uni, x >> 1, z >> 1, k + 1)
  return cx === (x & 1) && cz === (z & 1)
}

/** `bladeThinKeeps`'s twin. */
function bladeThinKeeps(uni: BladeSeedValues, d: number, k: number, carried: boolean, u: number) {
  const t = clamp(Math.log2(d / uni.d0) + 1, k, k + 1)
  return carried || u >= t - k
}

/** `bladeFade`'s twin. */
function bladeFade(uni: BladeSeedValues, d: number) {
  if (d >= uni.end) return 1
  if (uni.start >= uni.end) return 0
  return smoothstepBetween(uni.start, uni.end, d)
}

/** `bladeCullKeeps`'s twin. */
const bladeCullKeeps = (uni: BladeSeedValues, d: number, u: number) =>
  d < uni.end && u < 1 - bladeFade(uni, d)

/** `bladeNoise`'s twin. */
function bladeNoise(uni: BladeSeedValues, px: number, pz: number, salt: number) {
  const ix = Math.floor(px),
    iz = Math.floor(pz)
  const fx = px - Math.floor(px),
    fz = pz - Math.floor(pz)
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
    uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10)
  const value = (x: number, z: number) => bladeUnit(bladeHash(uni, x, z, salt)[0]!)
  return lerp(
    lerp(value(ix, iz), value(ix + 1, iz), ux),
    lerp(value(ix, iz + 1), value(ix + 1, iz + 1), ux),
    uz,
  )
}

/** `bladeClump`'s twin. */
function bladeClump(uni: BladeSeedValues, px: number, pz: number): Vec2 {
  const qx = px / uni.clumpSize,
    qz = pz / uni.clumpSize,
    ix = Math.floor(qx),
    iz = Math.floor(qz)
  let best: Vec2 = [ix, iz],
    near = 1e30
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) {
      const nx = ix + x,
        nz = iz + y,
        w = bladeHash(uni, nx, nz, BLADE_SALT.clump)
      const ox = nx + bladeUnit(w[0]!) - qx,
        oz = nz + bladeUnit(w[1]!) - qz,
        d = ox * ox + oz * oz
      if (d < near) {
        near = d
        best = [nx, nz]
      }
    }
  return best
}

/** @internal The ground the twin reads: a clipmap's texels, its origins and the terrain's grid
 *  (`groundAt`). */
export interface GroundRead {
  readonly texels: GroundTexels
  readonly origins: ArrayLike<number>
  readonly grid: { readonly quad: number; readonly samplesX: number; readonly samplesZ: number }
}

/** @internal A blade as `bladeSeed` answers it, `BladeSeed`'s members. */
export interface BladeSeed {
  kept: boolean
  root: Vec3
  height: number
  width: number
  distance: number
  widen: number
  packed: number
  fade: number
  normal: Vec3
  weight: number
  lod: number
  card: number
  tuft: number
}

/** `bladeUnkept`'s twin. */
const unkept = (distance: number, fade: number): BladeSeed => ({
  kept: false,
  root: [0, 0, 0],
  height: 0,
  width: 0,
  distance,
  widen: 0,
  packed: 0,
  fade,
  normal: [0, 0, 0],
  weight: 0,
  lod: 0,
  card: 0,
  tuft: 0,
})

/** `bladeGrow`'s twin. */
function bladeGrow(
  uni: BladeSeedValues,
  ground: GroundRead,
  bx: number,
  bz: number,
  o: number,
  px: number,
  pz: number,
  d: number,
  dense: number,
  fade: number,
): BladeSeed {
  const s = unkept(d, fade)
  const e = bladeHash(uni, bx, bz, BLADE_SALT.look - BLADE_NEAR_SALT * o)
  if (!bladeCullKeeps(uni, d, bladeUnit(e[0]!))) return s
  const g = groundAt(ground.texels, ground.origins, ground.grid, px, pz)
  if (g.hole || !(g.weight > uni.allowed[0] && g.weight <= uni.allowed[1])) return s
  if (bladeUnit(dense) >= g.weight * uni.densityScale) return s
  const [cx, cz] = bladeClump(uni, px, pz)
  const clump = bladeHash(uni, cx, cz, BLADE_SALT.clumpLook)
  const share = uni.clumping
  let h = lerp(
    uni.bladeHeight[0],
    uni.bladeHeight[1],
    lerp(bladeUnit(e[2]!), bladeUnit(clump[0]!), share),
  )
  if (uni.variationScale > 0)
    h =
      h *
      (1 -
        uni.variationAmount *
          bladeNoise(uni, px / uni.variationScale, pz / uni.variationScale, BLADE_SALT.swell))
  if (uni.flags & BLADE_HEIGHT_LAYER) h = h * g.heightWeight
  const hq = Math.trunc(saturate(h / uni.bladeHeight[1]) * 255 + 0.5)
  if (hq === 0) return s
  const f = bladeHash(uni, bx, bz, BLADE_SALT.shape - BLADE_NEAR_SALT * o)
  const wq = f[0]! >>> 28
  const turn = bladeUnit(clump[1]!) + (bladeUnit(f[1]!) - 0.5) * (1 - share)
  const yaw = Math.trunc((turn - Math.floor(turn)) * 256) & 255
  const tone = Math.trunc(lerp(bladeUnit(f[2]!), bladeUnit(clump[2]!), share) * 255 + 0.5)
  const patch = 1 / BLADE_DRY_PATCH
  const dry = saturate(
    uni.dryness +
      uni.drynessVariation * (2 * bladeNoise(uni, px * patch, pz * patch, BLADE_SALT.dry) - 1),
  )
  const dq = Math.trunc(dry * 15 + 0.5)
  s.kept = true
  s.root = [px, g.height, pz]
  s.normal = [g.normal[0], g.normal[1], g.normal[2]]
  s.weight = g.weight
  s.height = (hq / 255) * uni.bladeHeight[1]
  s.width = lerp(uni.bladeWidth[0], uni.bladeWidth[1], wq / 15)
  s.widen = bladeUnit(e[1]!)
  s.lod = bladeUnit(e[3]!)
  s.card = bladeUnit(f[3]!)
  s.tuft = (f[0]! & 0xffffff) / 16777216
  s.packed = (hq | (yaw << 8) | (wq << 16) | (dq << 20) | (tone << 24)) >>> 0
  return s
}

/** @internal `bladeSeed`'s twin: the blade of leaf `(x, z)` of level `k`, 0 or more. */
export function bladeSeed(
  uni: BladeSeedValues,
  ground: GroundRead,
  x: number,
  z: number,
  k: number,
): BladeSeed {
  const [bx, bz] = bladeCell(uni, x, z, k)
  const a = bladeHash(uni, bx, bz, BLADE_SALT.place)
  const px = (bx + bladeUnit(a[0]!)) * uni.cell,
    pz = (bz + bladeUnit(a[1]!)) * uni.cell
  const d = ringDistance(uni, px, pz)
  if (!bladeThinKeeps(uni, d, k, bladeCarried(uni, x, z, k), bladeUnit(a[3]!))) return unkept(d, 0)
  return bladeGrow(uni, ground, bx, bz, 0, px, pz, d, a[2]!, 0)
}

/** `bladeNearShare`'s twin. */
function bladeNearShare(uni: BladeSeedValues, d: number, o: number) {
  const asked = Math.min(
    uni.nearMost,
    1 +
      Math.max(uni.nearSpan / d - 1, 0) *
        (1 - smoothstepBetween(0.5 * uni.nearEnd, uni.nearEnd, d)),
  )
  const above = 2 ** (2 * o - 2)
  return saturate((asked - above) / (3 * above))
}

/** `bladeNearFadeWgsl`'s twin: the share of its pixels cut of a near level's own blade of hash
 *  `u` at the level's share `keep`, `1` for one not kept.
 *  @internal */
export function bladeNearFade(keep: number, u: number) {
  const h = BLADE_NEAR_FADE / 2,
    lo = Math.max(keep - h, 0),
    hi = Math.min(keep + h, 1)
  if (u >= hi) return 1
  if (u < lo) return 0
  const start = keep < h ? 1 - (2 * keep) / hi : 0,
    stop = keep > 1 - h ? (2 * (1 - keep)) / (1 - lo) : 1
  return start + (stop - start) * ((u - lo) / (hi - lo))
}

/** The density the near rings ask at distance `d`, as a multiple of the variety's: what their levels'
 *  shares (`bladeNearShare`) sum to, `1` where there is no near ring.
 *  @internal */
export function bladeNearDensity(uni: BladeSeedValues, d: number) {
  let sum = 1
  for (let o = 1; o <= uni.fine; o++) sum += 3 * 4 ** (o - 1) * bladeNearShare(uni, d, o)
  return sum
}

/** The cell whose blade leaf `(x, z)` of near level `−j` holds, `[x, z, o]`: of level 0 (`o` 0) or of
 *  near level `−o`'s own (`bladeNearSeed`'s walk). */
function bladeNearOwner(uni: BladeSeedValues, x: number, z: number, j: number) {
  let o = 0,
    bx = x >> j,
    bz = z >> j,
    a = bladeHash(uni, bx, bz, BLADE_SALT.place)
  for (let i = 1; i <= j; i++) {
    const fx = x >> (j - i),
      fz = z >> (j - i),
      n = i - o
    if ((bx << n) + (a[0]! >>> (32 - n)) !== fx || (bz << n) + (a[1]! >>> (32 - n)) !== fz) {
      o = i
      bx = fx
      bz = fz
      a = bladeHash(uni, bx, bz, BLADE_SALT.place - BLADE_NEAR_SALT * i)
    }
  }
  return { x: bx, z: bz, o, a }
}

/** `bladeNearSeed`'s twin. */
function bladeNearSeed(
  uni: BladeSeedValues,
  ground: GroundRead,
  x: number,
  z: number,
  j: number,
): BladeSeed {
  const { x: bx, z: bz, o, a } = bladeNearOwner(uni, x, z, j)
  if (o === 0) return bladeSeed(uni, ground, bx, bz, 0)
  const size = uni.cell * 2 ** -o,
    px = (bx + bladeUnit(a[0]!)) * size,
    pz = (bz + bladeUnit(a[1]!)) * size
  const d = ringDistance(uni, px, pz)
  const fade = bladeNearFade(bladeNearShare(uni, d, o), bladeUnit(a[3]!))
  if (fade >= 1) return unkept(d, 1)
  return bladeGrow(uni, ground, bx, bz, o, px, pz, d, a[2]!, fade)
}

/** `bladeLevelSeed`'s twin: the blade of leaf `(x, z)` of level `k`, a near level under 0.
 *  @internal */
export const bladeLevelSeed = (
  uni: BladeSeedValues,
  ground: GroundRead,
  x: number,
  z: number,
  k: number,
) => (k < 0 ? bladeNearSeed(uni, ground, x, z, -k) : bladeSeed(uni, ground, x, z, k))

/** Which blade leaf `(x, z)` of level `k` holds, the same key whichever leaf finds it: its cell and
 *  the level it is its own at, `o:x,z`.
 *  @internal */
export function bladeKey(uni: BladeSeedValues, x: number, z: number, k: number) {
  if (k >= 0) return `0:${bladeCell(uni, x, z, k).join(',')}`
  const { x: bx, z: bz, o } = bladeNearOwner(uni, x, z, -k)
  return `${o}:${bx},${bz}`
}

/** A point of the terrain's local metres in clip space (`bladeClip`). */
function bladeClip(uni: BladeSeedValues, p: readonly number[]): Vec4 {
  const m = uni.localToClip,
    r = [p[0]! - uni.eye[0], p[1]! - uni.eye[1], p[2]! - uni.eye[2], 1]
  return [0, 1, 2, 3].map(
    (row) => m[row]! * r[0]! + m[4 + row]! * r[1]! + m[8 + row]! * r[2]! + m[12 + row]! * r[3]!,
  ) as Vec4
}

/** @internal `bladeBoxOutside`'s twin, `boxBehindPlane`'s rule at each plane. */
export function bladeBoxOutside(
  uni: BladeSeedValues,
  lo: readonly number[],
  hi: readonly number[],
) {
  const a = [0, 1, 2].map((i) => lo[i]! - uni.eye[i]!),
    b = [0, 1, 2].map((i) => hi[i]! - uni.eye[i]!)
  for (const n of uni.planes) {
    const p = [0, 1, 2].map((i) => (n[i]! > 0 ? b[i]! : a[i]!))
    if (n[0] * p[0]! + n[1] * p[1]! + n[2] * p[2]! + n[3] < 0) return true
  }
  return false
}

/** `bladeBoxInside`'s twin. */
function bladeBoxInside(uni: BladeSeedValues, lo: readonly number[], hi: readonly number[]) {
  const a = [0, 1, 2].map((i) => lo[i]! - uni.eye[i]!),
    b = [0, 1, 2].map((i) => hi[i]! - uni.eye[i]!)
  let most = 0
  for (let i = 0; i < 3; i++)
    most = Math.max(most, Math.abs(lo[i]!), Math.abs(hi[i]!), Math.abs(uni.eye[i]!))
  const margin = (1 + most) * 2 ** -16
  for (const n of uni.planes) {
    const p = [0, 1, 2].map((i) => (n[i]! > 0 ? a[i]! : b[i]!))
    if (n[0] * p[0]! + n[1] * p[1]! + n[2] * p[2]! + n[3] < margin) return false
  }
  return true
}

/** What the pyramid answers of a pixel rectangle (inclusive, `x0, y0, x1, y1`) and its nearest
 *  depth: whether it hides it (`hiddenByPyramid`).
 *  @internal */
export type PyramidHides = (rect: Vec4, nearest: number) => boolean

/** `bladeBoxHidden`'s twin, the pyramid answering by `hides`. */
function bladeBoxHidden(
  uni: BladeSeedValues,
  lo: readonly number[],
  hi: readonly number[],
  hides: PyramidHides,
) {
  if (!(uni.flags & BLADE_PYRAMID)) return false
  let lowX = 1e30,
    lowY = 1e30,
    highX = -1e30,
    highY = -1e30,
    nearest = 0
  for (let k = 0; k < 8; k++) {
    const p = [k & 1 ? hi[0]! : lo[0]!, k & 2 ? hi[1]! : lo[1]!, k & 4 ? hi[2]! : lo[2]!]
    const c = bladeClip(uni, p)
    if (c[3] <= uni.near) return false
    const nx = c[0] / c[3],
      ny = c[1] / c[3]
    lowX = Math.min(lowX, nx)
    lowY = Math.min(lowY, ny)
    highX = Math.max(highX, nx)
    highY = Math.max(highY, ny)
    nearest = Math.max(nearest, c[2] / c[3])
  }
  const [ax, ay] = ndcToPixel(lowX, highY, uni.width, uni.height),
    [bx, by] = ndcToPixel(highX, lowY, uni.width, uni.height)
  return hides(
    [Math.floor(ax) - 1, Math.floor(ay) - 1, Math.ceil(bx) + 1, Math.ceil(by) + 1],
    nearest,
  )
}

/** `ndcToPixel`'s arithmetic. */
const ndcToPixel = (x: number, y: number, width: number, height: number): Vec2 => [
  (0.5 * x + 0.5) * width,
  (-0.5 * y + 0.5) * height,
]

/** `bladeTileGround`'s twin: `[most weight, least height, most height]`, `uni.ground` where
 *  nothing is known. */
function bladeTileGround(
  uni: BladeSeedValues,
  ground: GroundRead,
  lo: readonly number[],
  hi: readonly number[],
) {
  const none = [1, uni.ground[0], uni.ground[1]] as const
  const quad = ground.grid.quad,
    o = ground.origins,
    side = GROUND_CLIPMAP_SIDE
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    const s = quad * 2 ** l,
      ax = Math.floor(lo[0]! / s),
      az = Math.floor(lo[1]! / s),
      bx = Math.floor(hi[0]! / s),
      bz = Math.floor(hi[1]! / s),
      ox = o[2 * l]!,
      oz = o[2 * l + 1]!
    if (ax < ox || az < oz || bx + 1 >= ox + side || bz + 1 >= oz + side) continue
    if (l > 0) {
      const fax = Math.floor(lo[0]! / (0.5 * s)),
        faz = Math.floor(lo[1]! / (0.5 * s)),
        fbx = Math.floor(hi[0]! / (0.5 * s)),
        fbz = Math.floor(hi[1]! / (0.5 * s)),
        fox = o[2 * (l - 1)]!,
        foz = o[2 * (l - 1) + 1]!
      if (fbx >= fox && fbz >= foz && fax < fox + side && faz < foz + side) return none
    }
    const bax = ax >> 2,
      baz = az >> 2,
      bbx = bx >> 2,
      bbz = bz >> 2
    if (bbx - bax > 2 || bbz - baz > 2) return none
    let most = 0,
      low = 1e30,
      high = -1e30
    for (let v = baz; v <= bbz; v++)
      for (let u = bax; u <= bbx; u++) {
        const [a, b] = groundBlockRange(ground.texels, u, v, l)
        most = Math.max(
          most,
          groundBlockMax(ground.texels, o, quad, (u * 4 + 0.5) * s, (v * 4 + 0.5) * s, l),
        )
        low = Math.min(low, a)
        high = Math.max(high, b)
      }
    return [most, low, high] as const
  }
  return none
}

/** The objects' undersides as the twins read them (`underside.ts`): their texels, each level's
 *  origin, two numbers a level, and the rise (`UndersideBlock`: 1 where the terrain is not
 *  stretched).
 *  @internal */
export interface UndersideRead {
  readonly texels: UndersideTexels
  readonly origins: ArrayLike<number>
  readonly rise?: number
}

/** @internal `bladeCleared`'s twin. */
export const bladeCleared = (
  uni: BladeSeedValues,
  under: UndersideRead | undefined,
  s: BladeSeed,
) =>
  (uni.flags & BLADE_UNDERSIDE) !== 0 &&
  under !== undefined &&
  bladeUnderObject(
    under.texels,
    under.origins,
    UNDERSIDE_TEXEL,
    s.root[0],
    s.root[2],
    s.root[1],
    s.height,
    under.rise,
  )

/** @internal `bladeTileShown`'s twin, the objects' undersides `under` read where the values say. */
export const bladeTileShown = (
  uni: BladeSeedValues,
  ground: GroundRead,
  k: number,
  fx: number,
  fz: number,
  hides: PyramidHides,
  under?: UndersideRead,
) => bladeTileCull(uni, ground, k, fx, fz, hides, under) !== 0

/** `bladeTileCull`'s twin: 0 dropped, 1 shown, `BLADE_TILE_INSIDE` shown wholly inside the frustum.
 *  @internal */
export function bladeTileCull(
  uni: BladeSeedValues,
  ground: GroundRead,
  k: number,
  fx: number,
  fz: number,
  hides: PyramidHides,
  under?: UndersideRead,
) {
  const s = uni.cell * 2 ** k
  const lo = [fx * s, fz * s],
    hi = [lo[0]! + BLADE_TILE * s, lo[1]! + BLADE_TILE * s]
  const clo = [lo[0]! + 0.5 * s, lo[1]! + 0.5 * s],
    chi = [hi[0]! - 0.5 * s, hi[1]! - 0.5 * s]
  const e = [uni.eye[0], uni.eye[2]]
  const clampTo = (a: number[], b: number[]) => e.map((v, i) => clamp(v, a[i]!, b[i]!))
  const [nx, nz] = clampTo(clo, chi)
  const nearest = ringDistance(uni, nx!, nz!)
  const far = [0, 1].map((i) =>
    Math.abs(chi[i]! - e[i]!) > Math.abs(clo[i]! - e[i]!) ? chi[i]! : clo[i]!,
  )
  const farthest = ringDistance(uni, far[0]!, far[1]!)
  if (k > -uni.fine && farthest < ringRadius(uni, k - 1)) return 0
  if (nearest - s >= ringRadius(uni, k)) return 0
  if (!bladeTileOpen(uni, k, fx, fz)) return 0
  const [tx, tz] = clampTo(lo, hi)
  if (ringDistance(uni, tx!, tz!) >= uni.end) return 0
  const reach = uni.bladeHeight[1] + uni.bladeWidth[1],
    tall = uni.bladeHeight[1] * (under?.rise ?? 1)
  const box = (low: number, high: number) => [
    [lo[0]! - reach, low, lo[1]! - reach],
    [hi[0]! + reach, high + tall, hi[1]! + reach],
  ]
  const [glo, ghi] = box(uni.ground[0], uni.ground[1])
  if (bladeBoxOutside(uni, glo!, ghi!)) return 0
  const [most, low, high] = bladeTileGround(uni, ground, lo, hi)
  if (most <= uni.allowed[0]) return 0
  if (
    (uni.flags & BLADE_UNDERSIDE) !== 0 &&
    under &&
    undersideTileClears(under.texels, under.origins, UNDERSIDE_TEXEL, lo, hi, low)
  )
    return 0
  const [blo, bhi] = box(low, high)
  if (bladeBoxOutside(uni, blo!, bhi!)) return 0
  if (bladeBoxHidden(uni, blo!, bhi!, hides)) return 0
  const top = [bhi![0]!, high + Math.max(tall, uni.bladeHeight[1]), bhi![2]!]
  return bladeBoxInside(uni, blo!, top) ? BLADE_TILE_INSIDE : 1
}

/** `bladeRange`'s twin, `inside` its tile's box wholly inside the frustum (`BLADE_TILE_INSIDE`).
 *  @internal */
export function bladeRange(
  uni: BladeSeedValues,
  s: BladeSeed,
  hides: PyramidHides,
  inside = false,
) {
  const [rx, ry, rz] = s.root
  const reach = s.height + s.width
  const lo = [rx - reach, ry, rz - reach],
    hi = [rx + reach, ry + s.height, rz + reach]
  if ((!inside && bladeBoxOutside(uni, lo, hi)) || bladeBoxHidden(uni, lo, hi, hides))
    return BLADE_NONE
  const depth =
    (rx - uni.eye[0]) * uni.forward[0] +
    (ry - uni.eye[1]) * uni.forward[1] +
    (rz - uni.eye[2]) * uni.forward[2]
  const pixels = uni.focal / Math.max(depth, uni.near)
  const tall = s.height * pixels
  const wide = s.width * pixels
  const d = [rx - uni.eye[0], ry - uni.eye[1], rz - uni.eye[2]]
  const [ax, ay, az] = uni.axes
  const rel = [0, 1, 2].map((i) => ax![i]! * d[0]! + ay![i]! * d[1]! + az![i]! * d[2]!)
  const yaw = ((s.packed >>> 8) & 255) * (TAU / 256)
  const seen = wide * bladeSeenFace(yaw, bladeToEye(rel), bladeFar(wide))
  if (seen < BLADE_MIN_PIXELS && s.widen >= seen / BLADE_MIN_PIXELS) return BLADE_NONE
  const cards = (uni.flags & BLADE_CARDS) !== 0
  const gone = (BLADE_CARD_PIXELS[0] - tall) / (BLADE_CARD_PIXELS[0] - BLADE_CARD_PIXELS[1])
  if (cards && !bladeDithers(s) && s.card < saturate(gone))
    return s.tuft < 1 / BLADE_TUFT ? BLADE_ONE_TRIANGLE_RANGE : BLADE_NONE
  if (tall >= BLADE_LOD_PIXELS[0]) return 0
  if (tall >= BLADE_LOD_PIXELS[1]) return 1
  if (cards || tall >= BLADE_LOD_PIXELS[2] * (1 - BLADE_LOD_SPREAD + 2 * BLADE_LOD_SPREAD * s.lod))
    return 2
  return BLADE_ONE_TRIANGLE_RANGE
}

/** `bladeRangeBase`'s twin: the first record of range `r` of the four. */
const bladeRangeBase = (uni: BladeSeedValues, r: number) =>
  r === BLADE_ONE_TRIANGLE_RANGE ? 0 : uni.ranges[r]!

/** `bladeRangeEnd`'s twin: the record past range `r` of the four. */
const bladeRangeEnd = (uni: BladeSeedValues, r: number) =>
  uni.ranges[r === BLADE_ONE_TRIANGLE_RANGE ? 0 : r + 1]!

/** `bladeSpillInto`'s twin. */
function bladeSpillInto(uni: BladeSeedValues, counters: number[], r: number) {
  const p = bladeRangeBase(uni, r) + counters[1 + r]!++
  return p < bladeRangeEnd(uni, r) ? p : BLADE_NO_RECORD
}

/** @internal `bladeSpill`'s twin, the counters counted on as the shader's atomics. */
export function bladeSpill(uni: BladeSeedValues, counters: number[], range: number) {
  const r = uni.ranges,
    cards = (uni.flags & BLADE_CARDS) !== 0
  if (cards && range === BLADE_ONE_TRIANGLE_RANGE) return BLADE_NO_RECORD
  let p = BLADE_NO_RECORD
  if (range === BLADE_ONE_TRIANGLE_RANGE) p = bladeSpillInto(uni, counters, 2)
  if (p === BLADE_NO_RECORD && range !== 1) p = bladeSpillInto(uni, counters, 1)
  if (p === BLADE_NO_RECORD && range < 2) p = bladeSpillInto(uni, counters, 2)
  if (p === BLADE_NO_RECORD && range !== 0 && counters[BLADE_NEAR_TAKEN]!++ < r[1] - r[0])
    p = r[1] - 1 - counters[BLADE_TOP_COUNTER]!++
  if (p === BLADE_NO_RECORD && range !== BLADE_ONE_TRIANGLE_RANGE && !cards)
    p = bladeSpillInto(uni, counters, BLADE_ONE_TRIANGLE_RANGE)
  return p
}

/** @internal `bladeNearest`'s twin. */
export function bladeNearest(uni: BladeSeedValues, counters: number[], count: number) {
  const taken = counters[BLADE_NEAR_TAKEN]!
  if (taken + count > uni.ranges[1] - uni.ranges[0]) return BLADE_NO_RECORD
  counters[BLADE_NEAR_TAKEN] = taken + count
  const first = counters[1]!
  counters[1] = first + count
  return first
}

/** The record a blade of range `range` takes placed alone, as a workgroup of one places it in
 *  `bladeCells`: the nearest's through `bladeNearest`, a surplus where it has no room left.
 *  @internal */
export function bladeOwnPlace(uni: BladeSeedValues, counters: number[], range: number) {
  if (range !== 0)
    return bladePlace(uni, counters, range, bladeRangeBase(uni, range) + counters[1 + range]!++)
  const first = bladeNearest(uni, counters, 1)
  return first === BLADE_NO_RECORD ? bladeSpill(uni, counters, 0) : uni.ranges[0] + first
}

/** `bladePlace`'s twin: the record a blade of range `range` is written at from its place `at`, the
 *  counters `counters` (`BLADE_COUNTERS`) counted on as the shader's atomics; `BLADE_NO_RECORD`
 *  where no range has room left.
 *  @internal */
export const bladePlace = (uni: BladeSeedValues, counters: number[], range: number, at: number) =>
  at < bladeRangeEnd(uni, range) ? at : bladeSpill(uni, counters, range)

/** @internal `bladeDithers`'s twin. */
export const bladeDithers = (s: BladeSeed) => s.fade > 0

/** `bladeDitherPlace`'s twin, `at` its place in the fifth range's room, the counters counted on as
 *  `bladePlace`'s.
 *  @internal */
export function bladeDitherPlace(
  uni: BladeSeedValues,
  counters: number[],
  range: number,
  at: number,
) {
  return at < uni.ditherEnd ? at : bladeOwnPlace(uni, counters, range)
}

/** `bladePackTint`'s twin. */
function bladePackTint(colour: readonly number[], fade: number) {
  const q = [...colour.map((c) => Math.sqrt(saturate(c))), saturate(fade)].map((v) =>
    Math.trunc(v * 255 + 0.5),
  )
  return (q[0]! | (q[1]! << 8) | (q[2]! << 16) | (q[3]! << 24)) >>> 0
}

/** What the image drew at a pixel, for `bladeTint`'s twin: its opaque depth and its base colour.
 *  @internal */
export interface DrawnSurfaces {
  depth(x: number, y: number): number
  albedo(x: number, y: number): readonly number[]
}

/** `octEncode`'s twin (`math/src/wgsl/octahedral.ts`): `[x, y]` of the unit `n`, `z` its pole. */
function octEncode(x: number, y: number, z: number): Vec2 {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z),
    d = sum <= 0 ? 1 : sum,
    px = x / d,
    py = y / d
  if (z >= 0) return [px, py]
  return [(1 - Math.abs(py)) * (px >= 0 ? 1 : -1), (1 - Math.abs(px)) * (py >= 0 ? 1 : -1)]
}

/** @internal `bladeGroundWord`'s twin. */
export function bladeGroundWord(normal: readonly number[], weight: number) {
  const top = (1 << BLADE_NORMAL_BITS) - 1,
    cell = (e: number) => Math.trunc(saturate(e * 0.5 + 0.5) * top + 0.5)
  const [u, v] = octEncode(normal[0]!, normal[2]!, normal[1]!)
  const w = Math.trunc(saturate(weight) * 255 + 0.5)
  return (cell(u) | (cell(v) << BLADE_NORMAL_BITS) | (w << (2 * BLADE_NORMAL_BITS))) >>> 0
}

/** @internal `bladeTint`'s twin. */
export function bladeTint(uni: BladeSeedValues, s: BladeSeed, drawn: DrawnSurfaces) {
  let colour: readonly number[] = uni.rootColor
  const c = bladeClip(uni, s.root)
  if (uni.flags & BLADE_ALBEDO && c[3] > uni.near) {
    const nz = c[2] / c[3],
      [px, py] = ndcToPixel(c[0] / c[3], c[1] / c[3], uni.width, uni.height)
    if (px >= 0 && py >= 0 && px < uni.width && py < uni.height) {
      const x = Math.trunc(px),
        y = Math.trunc(py)
      if (Math.abs(drawn.depth(x, y) - nz) <= BLADE_TINT_DEPTH * nz) colour = drawn.albedo(x, y)
    }
  }
  if (bladeDithers(s)) {
    const gone = Math.trunc(saturate(s.fade) * 15 + 0.5),
      faded = Math.trunc(saturate(bladeFade(uni, s.distance)) * 15 + 0.5)
    return ((bladePackTint(colour, 0) & 0xffffff) | (((gone << 4) | faded) << 24)) >>> 0
  }
  return bladePackTint(colour, Math.max(bladeFade(uni, s.distance), s.fade))
}

/** Every leaf of ring `k`'s tiles — a near ring under 0 —, as the first pass lists the tiles and the
 *  second runs their cells, each `visit(x, z)` — the twin of the passes' walk, the tiles not
 *  culled.
 *  @internal */
export function forEachRingCell(
  uni: BladeSeedValues,
  k: number,
  visit: (x: number, z: number) => void,
) {
  const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
  const side = uni.tileSide * BLADE_TILE
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const x = ox + i,
        z = oz + j
      if (bladeTileOpen(uni, k, x - (i % BLADE_TILE), z - (j % BLADE_TILE)))
        if (bladeCellLeaf(uni, x, z, k)) visit(x, z)
    }
}
