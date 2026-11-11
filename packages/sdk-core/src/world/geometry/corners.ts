// The corners a geometry draws, read as its primitive reads them. A host may build an index naming
// a vertex it does not hold (a cooked asset never does): the readers of the corners read them
// through `drawnGroups`, which leaves out the point, segment or triangle naming one, or through
// `refusedGroups`, which refuses it, and the corners a range covers are decided here alone
// (`cornerSpan`).
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { alignDown } from '../../../../math/src/scalar/integers.ts'
import type { BufferAttribute } from '../buffer/attribute.ts'
import type { BufferTypedArray } from '../buffer/elements.ts'
import type { Primitive } from '../object/mesh.ts'
import type { Geometry } from './geometry.ts'

/** A line reading: its segments made of the corners in pairs, or of each step from one to the
 *  next. */
export type LineReading = 'lineSegments' | 'lineStrip' | 'lineLoop'
/** `count` corners from `start`, as a geometry's `drawRange` or one of its groups names them. */
export type CornerRange = { readonly start: number; readonly count: number }
/** The corners a range covers, `from` up to `to` (`cornerSpan`). */
type Span = { readonly from: number; readonly to: number }
/** Corners read: plain numbers, or an index's own typed array. */
type Corners = readonly number[] | BufferTypedArray
/** The groups a reading drew of the corners `from` to `to` of an index naming a missing vertex,
 *  and how many whole groups it left out. */
type Kept = Span & { reading: Primitive; groups: Corners; leftOut: number }
/** How many corners of a geometry's `index` name no vertex (`namesVertex`) of its `vertices`, read
 *  at the index's `version`; where some do, the groups of the reading and span read last
 *  (`keptGroups`). `index` is `null` once the geometry let it go (`releaseIndex`). */
type Verdict = {
  index: BufferAttribute | null
  version: number
  vertices: number
  missing: number
  kept?: Kept
}

/** The corners of each group a primitive draws: a point's one, a segment's two (a strip's and a
 *  loop's read as segments, `lineCorners`), a triangle's three; a sprite reads its triangles. */
const GROUP: Record<Primitive, number> = {
  points: 1,
  lineSegments: 2,
  lineStrip: 2,
  lineLoop: 2,
  triangles: 3,
  sprite: 3,
}

/** Every corner of a geometry, whatever its `drawRange`. */
export const ALL_CORNERS: CornerRange = { start: 0, count: Infinity }

/** Each geometry's verdict: its index is read again only when the index, its version or the count
 *  of vertices changes. An index rewritten in place says so (`needsUpdate`), which bumps its
 *  version; a write it does not declare is read under the verdict of its last version. The index a
 *  verdict read is let go by `Geometry.setIndex` (`releaseIndex`). */
const verdicts = new WeakMap<Geometry, Verdict>()

/** Whether `corner` names one of `vertices`: an integer from 0 up to `vertices`. */
const namesVertex = (corner: number, vertices: number) =>
  corner >= 0 && corner < vertices && Number.isInteger(corner)

/** `firstMissing` of a `Uint32Array`: a corner names a vertex where it is below `vertices` (an
 *  integer from 0 already, `namesVertex`). */
function firstMissingUint32(corners: Uint32Array, vertices: number, from: number) {
  for (let i = from, n = corners.length; i < n; i++) if (!(corners[i] < vertices)) return i
  return corners.length
}

/** `firstMissing` of a `Uint16Array`, by the test of `firstMissingUint32`. */
function firstMissingUint16(corners: Uint16Array, vertices: number, from: number) {
  for (let i = from, n = corners.length; i < n; i++) if (!(corners[i] < vertices)) return i
  return corners.length
}

/** `firstMissing` of any other array: the whole test, `namesVertex`. */
function firstMissingAny(corners: Corners, vertices: number, from: number) {
  for (let i = from, n = corners.length; i < n; i++)
    if (!namesVertex(corners[i], vertices)) return i
  return corners.length
}

/** Where `corners` first holds from `from` a corner naming no vertex below `vertices`
 *  (`namesVertex`); its length where none does. A `Uint32Array` and a `Uint16Array` are each read
 *  in a function no other kind of array reaches. */
function firstMissing(corners: Corners, vertices: number, from: number) {
  if (corners instanceof Uint32Array) return firstMissingUint32(corners, vertices, from)
  if (corners instanceof Uint16Array) return firstMissingUint16(corners, vertices, from)
  return firstMissingAny(corners, vertices, from)
}

/** How many of `corners` name no vertex below `vertices`: none where `firstMissing` finds none,
 *  else that first one and each after it that names none (`namesVertex`). */
function missingCorners(corners: Corners, vertices: number) {
  let missing = 0
  for (let i = firstMissing(corners, vertices, 0); i < corners.length; i++)
    if (!namesVertex(corners[i], vertices)) missing++
  return missing
}

/** The groups of `group` corners of `corners`, whole groups — a point's one, a segment's two, a
 *  triangle's three —, whose every corner names a vertex below `vertices` (`firstMissing`):
 *  `corners` itself where every corner does. */
function existingGroups(corners: Corners, vertices: number, group: number): Corners {
  let missing = firstMissing(corners, vertices, 0)
  if (missing === corners.length) return corners
  const kept = new Uint32Array(corners.length)
  let n = 0
  for (let i = 0; i + group <= corners.length; i += group) {
    if (missing < i) missing = firstMissing(corners, vertices, i)
    if (missing >= i + group) for (let k = i; k < i + group; k++) kept[n++] = corners[k]
  }
  return kept.slice(0, n)
}

/** Whether `reading` steps from each corner to the next: a strip, or a loop closed back. */
const steps = (reading: Primitive): reading is 'lineStrip' | 'lineLoop' =>
  reading === 'lineStrip' || reading === 'lineLoop'

/** How many corners `reading` reads of `corners` corners in a row: its whole groups — a point's
 *  one, a segment's two, a triangle's three —, a strip's and a loop's segments as their corner
 *  pairs (`lineCorners`). */
function readLength(reading: Primitive, corners: number) {
  if (!steps(reading)) return alignDown(corners, GROUP[reading])
  return 2 * (Math.max(0, corners - 1) + (reading === 'lineLoop' && corners > 2 ? 1 : 0))
}

/** The segments a strip or a loop draws of `corners`, as `[a, b]` corner pairs: each step from one
 *  corner to the next, and a loop of more than two closed from its last corner back to its
 *  first. */
function lineCorners(corners: Corners, reading: 'lineStrip' | 'lineLoop') {
  const n = corners.length,
    pairs = readLength(reading, n) / 2,
    segments: number[] = []
  for (let i = 0; i < pairs; i++) segments.push(corners[i], corners[(i + 1) % n])
  return segments
}

/** The vertices a corner of `geometry` may name: its positions'; any, for one without positions. */
const vertexCount = (geometry: Geometry) => geometry.attributes.position?.count ?? Infinity

/** The verdict on `geometry`'s index (none without one), kept while its index, the index's version
 *  and the count of vertices stand: read again, nothing is scanned. Otherwise the whole index is
 *  scanned and the verdict written again in place (its kept groups dropped), except where a corner
 *  names no vertex where every one did, or where there was no verdict: then the verdict is a new
 *  object, one a spell of missing vertices. */
function verdictOf(geometry: Geometry) {
  const index = geometry.index
  if (!index) return undefined
  const vertices = vertexCount(geometry),
    known = verdicts.get(geometry)
  if (known?.index === index && known.version === index.version && known.vertices === vertices)
    return known
  const missing = missingCorners(index.array, vertices)
  if (!known || (known.missing === 0 && missing > 0)) {
    const verdict: Verdict = { index, version: index.version, vertices, missing, kept: undefined }
    verdicts.set(geometry, verdict)
    return verdict
  }
  known.index = index
  known.version = index.version
  known.vertices = vertices
  known.missing = missing
  known.kept = undefined
  return known
}

/** Lets go of the index `geometry`'s verdict read, where `Geometry.setIndex` puts `index` in its
 *  place: no index ends the verdict (a bad index set after it is a new spell, told again); another
 *  keeps it, one spell through a bad index replaced by a bad one, without the index it read or its
 *  kept groups. */
export function releaseIndex(geometry: Geometry, index: BufferAttribute | null) {
  const verdict = verdicts.get(geometry)
  if (!verdict) return
  if (!index) verdicts.delete(geometry)
  else if (verdict.index !== index) {
    verdict.index = null
    verdict.kept = undefined
  }
}

/** `geometry`'s verdict where a corner of its index names no vertex; `undefined` otherwise. */
function missingVerdict(geometry: Geometry) {
  const verdict = verdictOf(geometry)
  return verdict?.missing ? verdict : undefined
}

/**
 * The corners `range` covers — `geometry`'s `drawRange` unless given —, `from` up to `to`, of its
 * index, or of its vertices in order when it has none: `from` is `start` rounded down, `to` is
 * `from + count` rounded down, both held between 0 and the corners there are, `to` never below
 * `from`; integers. A `NaN` start covers nothing (`from` and `to` both the count of corners), a
 * `NaN` or negative count nothing either (`to = from`), as the drawing reads them. The one rule of
 * which corners a range covers: no reader of a range rounds or clamps it itself.
 */
export function cornerSpan(geometry: Geometry, range: CornerRange = geometry.drawRange) {
  return spanOf(cornersOf(geometry, geometry.index?.array), range)
}

/** How many corners `geometry` holds: its `index`'s, or the count of its positions without one. */
const cornersOf = (geometry: Geometry, index: BufferTypedArray | undefined) =>
  index ? index.length : (geometry.attributes.position?.count ?? 0)

/** The span `range` covers of `total` corners (`cornerSpan`). */
function spanOf(total: number, { start, count }: CornerRange): Span {
  const first = Math.floor(start)
  const from = Number.isNaN(first) ? total : clampLowWins(first, 0, total)
  return { from, to: clampLowWins(Math.floor(from + count) || 0, from, total) }
}

/** The corners `range` covers (`cornerSpan`) of `geometry`'s whole triangles, whatever its draw
 *  range: none past its last whole triangle (`readLength`). */
export const triangleSpan = (geometry: Geometry, range: CornerRange) =>
  spanOf(readLength('triangles', cornersOf(geometry, geometry.index?.array)), range)

/** The corners `range` covers (`cornerSpan`) as `reading` reads them (`readLength`): whole groups,
 *  a strip's and a loop's as their segments' pairs (`lineCorners`). The index itself where they
 *  span it whole. */
function readCorners(geometry: Geometry, reading: Primitive, range: CornerRange): Corners {
  const index = geometry.index?.array,
    { from, to } = spanOf(cornersOf(geometry, index), range),
    line = steps(reading),
    length = line ? to - from : readLength(reading, to - from)
  let corners: Corners
  if (index) corners = length === index.length ? index : index.subarray(from, from + length)
  else {
    corners = new Uint32Array(length)
    for (let i = 0; i < length; i++) corners[i] = from + i
  }
  return line ? lineCorners(corners, reading) : corners
}

/** The groups `reading` draws of `range` of `geometry`, whose index names a missing vertex
 *  (`verdict`), and how many it leaves out: kept on the verdict for the reading and span asked
 *  last, a sprite read as its triangles. */
function keptGroups(geometry: Geometry, verdict: Verdict, asked: Primitive, range: CornerRange) {
  const reading = asked === 'sprite' ? 'triangles' : asked,
    span = cornerSpan(geometry, range),
    k = verdict.kept
  if (k && k.reading === reading && k.from === span.from && k.to === span.to) return k
  const corners = readCorners(geometry, reading, range),
    group = GROUP[reading]
  const groups = existingGroups(corners, verdict.vertices, group)
  const leftOut = (corners.length - groups.length) / group
  return (verdict.kept = { reading, ...span, groups, leftOut })
}

/**
 * The points, segments or triangles `reading` draws of `geometry`'s corners in `range` — its
 * `drawRange` unless given, `cornerSpan` —, as their corners in order: a strip's and a loop's as
 * segment pairs (`lineCorners`), a sprite's as triangles, whole groups alone, and a group naming a
 * vertex it does not hold left out; whether every corner of the index names one is kept per
 * geometry and version of its index (`verdictOf`). To read only: it may be the index itself, or a
 * view of it.
 */
export function drawnGroups(
  geometry: Geometry,
  reading: Primitive,
  range: CornerRange = geometry.drawRange,
): ArrayLike<number> {
  const verdict = missingVerdict(geometry)
  if (verdict) return keptGroups(geometry, verdict, reading, range).groups
  return readCorners(geometry, reading, range)
}

/** The `length` of `drawnGroups` for the same arguments: where every corner of the index names a
 *  vertex, from the span alone, no corner read (`readLength`); else its kept groups'
 *  (`keptGroups`). */
export function drawnLength(geometry: Geometry, reading: Primitive, range: CornerRange) {
  const verdict = missingVerdict(geometry)
  if (verdict) return keptGroups(geometry, verdict, reading, range).groups.length
  const { from, to } = cornerSpan(geometry, range)
  return readLength(reading, to - from)
}

/** How many of the whole groups `drawnGroups` reads it leaves out for naming a vertex the
 *  geometry does not hold: none, at once, where every corner of the index names one. */
export function leftOutGroups(
  geometry: Geometry,
  reading: Primitive,
  range: CornerRange = geometry.drawRange,
) {
  const verdict = missingVerdict(geometry)
  return verdict ? keptGroups(geometry, verdict, reading, range).leftOut : 0
}

/** The verdict on `geometry`'s index where a corner of it names no vertex (`namesVertex`), with how
 *  many of its corners do (`missing`, whatever the draw range): one object for as long as one does,
 *  through an index rewritten or replaced and positions resized, a new one once every corner named
 *  a vertex, or the geometry held no index (`releaseIndex`), in between. `undefined` where every
 *  corner names one or there is no index. */
export const missingVertices: (geometry: Geometry) => { readonly missing: number } | undefined =
  missingVerdict

/** `drawnGroups` for a reader that makes a new object of a geometry it reads once: the points or
 *  whole triangles `reading` reads of `range`, and a `TypeError` where one of them names a vertex
 *  the positions do not hold, `what` (the geometry as the reader names it) naming how many of how
 *  many and the count of positions. Nothing is kept of the read. To read only: it may be the
 *  index itself, or a view of it. */
export function refusedGroups(
  geometry: Geometry,
  reading: 'points' | 'triangles',
  range: CornerRange,
  what: string,
): ArrayLike<number> {
  const corners = readCorners(geometry, reading, range),
    verdict = missingVerdict(geometry)
  if (!verdict) return corners
  const size = GROUP[reading],
    groups = existingGroups(corners, verdict.vertices, size)
  if (groups.length === corners.length) return groups
  const name = reading === 'points' ? 'corners' : 'triangles'
  throw new TypeError(
    `${what} names no vertex of its ${geometry.attributes.position?.count ?? 0} positions in ${(corners.length - groups.length) / size} of its ${corners.length / size} ${name}`,
  )
}

/** Every whole triangle of `geometry` whose corners all name a vertex, whatever its draw range. */
export const everyTriangle = (geometry: Geometry) => drawnGroups(geometry, 'triangles', ALL_CORNERS)

/** The triangles a geometry's normals are made from (`computeNormals`): `everyTriangle`; `null`
 *  without an index, its vertices read in order. */
export const normalCorners = (geometry: Geometry) => geometry.index && everyTriangle(geometry)
