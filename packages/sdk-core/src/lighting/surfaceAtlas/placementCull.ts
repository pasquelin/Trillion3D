import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { sortStable } from '../../../../math/src/sequence/stableSort.ts'
import type { ImprintLimits } from './imprintResolution.ts'
import { heldUntil, roomOf } from './eyeTravel.ts'
import { addMeshImprints, removeMeshImprints } from './placements.ts'
import { GROUP_FLAGS, VISIBLE, type PlacementTable } from './placementTable.ts'
import { maxCapturesPerFrame, type ImprintView } from './requests.ts'
import type { SurfaceAtlas } from './state.ts'

/**
 * THE CULL OF THE PLACEMENTS, the first pass of an image's requests (`requests.ts`): which PLACEMENTS have mesh imprints
 * (`cullPlacements`). One within the distance of the outermost clipmap whose largest face would reach the least
 * resolution gets them, the nearest first, from the room of twice as many as an image captures; one that no longer
 * qualifies loses them, at most `surfaceAtlasRemovesPerFrame` in an image. A placement is judged by its row
 * (`placementTable.ts`), and its verdict holds until the eyes travel past it (`eyeTravel.ts`).
 */

/** The distance from the eyes `eyes`, three numbers each, `count` of them, to the box at `o` of `boxes`
 *  (`minX..maxZ`): that of the nearest. */
function nearestOf(boxes: Float64Array, o: number, eyes: Float64Array, count: number) {
  let nearest = Infinity
  for (let e = 0; e < 3 * count; e += 3)
    nearest = Math.min(nearest, boxPointDistance(boxes, o, eyes[e], eyes[e + 1], eyes[e + 2]))
  return nearest
}

/** The least resolution the imprints of the placement `id` are kept from, by its row of `table`: 1 for an emissive
 *  mesh's. */
const leastOf = (table: PlacementTable, id: number, limits: ImprintLimits) =>
  table.flags[id] & GROUP_FLAGS.emissive ? 1 : limits.minResolution

/** The texels its imprints would hold along a side at a metre: the texel density by its greater half side. */
const texelsOf = (table: PlacementTable, id: number, limits: ImprintLimits) =>
  limits.texelDensity * table.extents[id]

/** @internal Whether the placement `id`, by its row of `table`, deserves mesh imprints at the eyes' distance `distance`:
 *  in range, with a face of the least resolution, opaque or masked unless `addTranslucent`. */
export function wantsImprints(
  table: PlacementTable,
  id: number,
  distance: number,
  limits: ImprintLimits,
  addTranslucent: boolean,
) {
  return (
    distance <= limits.maxDistance &&
    texelsOf(table, id, limits) / Math.max(distance, 1) + 0.01 >= leastOf(table, id, limits) &&
    ((table.flags[id] & GROUP_FLAGS.opaqueOrMasked) !== 0 || addTranslucent)
  )
}

/** Whether the placement `id` deserves mesh imprints at the image's eyes, those the odometer read (`followEyes`), by its
 *  row (`wantsImprints`); the eyes' distance to its box is written in the row, `Infinity` — not measured — for one that
 *  deserves none at any distance, as it would at none nearer than 0. */
export function deservesImprints(
  cache: SurfaceAtlas,
  id: number,
  limits: ImprintLimits,
  addTranslucent: boolean,
) {
  const { table } = cache.culling
  const { eyes, count } = cache.travel
  const distance = wantsImprints(table, id, 0, limits, addTranslucent)
    ? nearestOf(table.boxes, 6 * id, eyes, count)
    : Infinity
  table.distances[id] = distance
  return wantsImprints(table, id, distance, limits, addTranslucent)
}

/** @internal How far the eyes' distance to the placement `id`, the one its row holds, may move with `wantsImprints` still
 *  saying `wants`: to the distance where it turns — it says yes nearer than one distance and no past it —; `Infinity`
 *  where it says no at every distance, 0 where the eyes stand at the turn or on its other side. Where `wantsImprints`'
 *  own arithmetic turns lies a few ulps from the turn, far inside the margin the room of a slack leaves (`roomOf`):
 *  the ends need no check (`slackRoom.test.ts`). */
export function verdictSlack(
  table: PlacementTable,
  id: number,
  wants: boolean,
  limits: ImprintLimits,
  addTranslucent: boolean,
) {
  if (!wants && !wantsImprints(table, id, 0, limits, addTranslucent)) return Infinity
  const turn = Math.min(
    limits.maxDistance,
    texelsOf(table, id, limits) / (leastOf(table, id, limits) - 0.01),
  )
  const distance = table.distances[id]
  const slack = wants ? turn - distance : distance - turn
  return slack > 0 ? slack : 0
}

/** Counts an operation of the scene in `ops` (the count, then the ids of the first ones). */
export function noteOp(ops: Uint32Array, id: number) {
  const at = ops[0]! + 1
  ops[0] = at
  if (at < ops.length) ops[at] = id
}

/** Judges the placement `id` by its row against the image's eyes: one that wants mesh imprints and has none waits to be
 *  given them, one that has them and wants none waits to lose them, the image's `adds` and `removes`; any other
 *  verdict holds until the eyes travel past it. */
function judge(cache: SurfaceAtlas, id: number, limits: ImprintLimits, addTranslucent: boolean) {
  const { culling, travel } = cache
  const { table } = culling
  const flags = table.flags[id]
  const wants = deservesImprints(cache, id, limits, addTranslucent)
  if (wants && !(flags & VISIBLE) && flags & GROUP_FLAGS.validMeshImprints) culling.adds.add(id)
  else if (!wants && flags & VISIBLE) culling.removes.add(id)
  else {
    const slack = verdictSlack(table, id, wants, limits, addTranslucent)
    culling.watch.arm(id, heldUntil(travel, roomOf(slack)))
  }
}

/** Judges the placements whose verdict the eyes may have passed and those told since (`culling.due`), into the
 *  image's `adds` and `removes` in the order the placements were made; every one, in one walk of them all, where the
 *  watch gives every answer again (another epoch, a jump) — that walk takes the one object the cull makes, the
 *  placements' iterator. */
function judgeDue(cache: SurfaceAtlas, view: ImprintView, limits: ImprintLimits) {
  const { culling, stats, travel } = cache
  const { due, adds, removes, table } = culling
  const addTranslucent = view.addTranslucent ?? false
  const read = culling.watch.due(travel, due)
  if (read < 0) {
    for (const id of cache.placements.keys()) judge(cache, id, limits, addTranslucent)
    stats.placementsCulled += cache.placements.size
    return
  }
  stats.answersRead += read
  for (let at = 0; at < due.count; at++) {
    const id = due.list[at]
    if (!(table.flags[id] & GROUP_FLAGS.placed)) continue
    judge(cache, id, limits, addTranslucent)
    stats.placementsCulled++
  }
  culling.sorting = resized(culling.sorting, Math.max(adds.count, removes.count))
  sortStable(adds.list, adds.count, culling.byOrder, culling.sorting)
  sortStable(removes.list, removes.count, culling.byOrder, culling.sorting)
}

/**
 * Gives mesh imprints to the placements that deserve them and takes them from those that no longer
 * do, judging only those whose verdict may have changed (`judgeDue`), each by its row. The placements that want imprints
 * and have none are counted (`stats.meshImprintsToAdd`); the nearest, up to twice the captures of an image, get them.
 * Those that still wait, to be given imprints or to lose them, are judged again at the next image.
 */
export function cullPlacements(cache: SurfaceAtlas, view: ImprintView, limits: ImprintLimits) {
  const { culling, settings, stats } = cache
  const { adds, removes, due } = culling
  judgeDue(cache, view, limits)
  due.clear()
  // Each is counted, and judged again at the next image: given or robbed of its imprints, or still waiting.
  for (let at = 0; at < removes.count; at++) {
    noteOp(stats.removeOps, removes.list[at])
    due.add(removes.list[at])
  }
  for (let at = 0; at < adds.count; at++) {
    noteOp(stats.addOps, adds.list[at])
    due.add(adds.list[at])
  }
  const removed = Math.min(removes.count, settings.surfaceAtlasRemovesPerFrame)
  for (let at = 0; at < removed; at++)
    removeMeshImprints(cache, cache.placements.get(removes.list[at])!)
  removes.clear()
  addNearest(cache)
}

/** Lists in `culling.nearest` the `count` nearest of `adds`, by the distances their rows hold, the nearest first and
 *  those at one distance in the order of `adds`: the start of a stable sort of `adds` by distance, each kept where
 *  its distance comes past those listed, the last let go. How many. */
function listNearest(culling: SurfaceAtlas['culling'], count: number) {
  const { adds, table } = culling
  const { list } = adds
  const { distances } = table
  culling.nearest = resized(culling.nearest, count)
  const { nearest } = culling
  let listed = 0
  for (let at = 0; at < adds.count && count > 0; at++) {
    const id = list[at]
    const distance = distances[id]
    if (listed === count && !(distance < distances[nearest[listed - 1]])) continue
    let low = 0,
      high = listed
    while (low < high) {
      const mid = (low + high) >> 1
      if (distances[nearest[mid]] > distance) high = mid
      else low = mid + 1
    }
    nearest.copyWithin(low + 1, low, listed === count ? listed - 1 : listed)
    nearest[low] = id
    if (listed < count) listed++
  }
  return listed
}

/** Counts the placements that want mesh imprints (`culling.adds`, `stats.meshImprintsToAdd`) and gives them to the nearest,
 *  up to twice the captures of an image, by the distances their rows hold (`deservesImprints`), those at one distance in
 *  the order they were listed; the list is emptied. */
export function addNearest(cache: SurfaceAtlas) {
  const { culling } = cache
  const { adds } = culling
  cache.stats.meshImprintsToAdd = adds.count
  const count = listNearest(culling, Math.min(adds.count, 2 * maxCapturesPerFrame(cache.settings)))
  for (let at = 0; at < count; at++)
    addMeshImprints(cache, cache.placements.get(culling.nearest[at])!)
  adds.clear()
}
