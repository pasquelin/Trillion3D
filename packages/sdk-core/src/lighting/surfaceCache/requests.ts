import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { sortIndicesByKey } from '../../../../math/src/sequence/heap.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { sortStable } from '../../../../math/src/sequence/stableSort.ts'
import { distanceSqVector3 } from '../../../../math/src/vector/vector.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { GlobalDistanceFieldSettings } from '../../contracts/globalDistanceFieldOptions.ts'
import type { SurfaceCacheSettings } from '../../contracts/surfaceCacheOptions.ts'
import { clampCameraOffset } from '../globalDistanceField.ts'
import {
  DISTANCE_BINS,
  cardResLevel,
  distanceBin,
  viewerDistance,
  type CardLimits,
} from './cardResolution.ts'
import { setDesiredLevel, type Card, type MeshCardsInstance, type Vec3 } from './cardTypes.ts'
import { heldUntil, roomOf } from './eyeTravel.ts'
import { feedbackRequests, type Feedback } from './feedback.ts'
import { binSlack, holdLaw, lawRoom, lawSlack, noteLaw } from './planMemo.ts'
import { INT32_MAX } from '../../contracts/settingRules.ts'
import { surfaceCacheFrozen } from './lightingMath.ts'
import { addMeshCards, removeMeshCards } from './placements.ts'
import { GROUP_FLAGS, VISIBLE, type PlacementTable } from './placementTable.ts'
import { LOCKED_MIP, type SurfaceCache, type SurfaceRequest } from './state.ts'
import { removeCardFromAtlas } from './virtualSurface.ts'

/**
 * THE REQUESTS: what the surface cache asks of itself each image. Two passes over the scene.
 *
 * The first decides which PLACEMENTS have mesh cards (`cullPlacements`): one within the distance of
 * the outermost clipmap whose largest face would reach the least resolution gets them, the nearest
 * first, from the room of twice as many as an image captures; one that no longer qualifies loses
 * them, at most `surfaceCacheRemovesPerFrame` in an image.
 *
 * The second asks the law about the CARDS of the mesh cards (`planRequests`): the eye's distance
 * to its box gives the resolution level it should be kept at (`cardResLevel`), or none. A card
 * that left the law is taken out of the atlas. A card whose level is not the one its coarsest mip
 * was made for makes a REQUEST for that mip. Requests are sorted into 16 bins by the log2 of their
 * distance, the nearest first, and cut at the budget of captures an image has
 * (`surfaceCacheCardCapturesPerFrame`): all the requests of the nearer bins, and as many of the
 * last bin as are left. The requests of the finer pages the feedback asks for (`feedbackRequests`)
 * share the bins, behind the coarse ones of the first slice of the mesh cards.
 *
 * Neither pass walks what cannot have changed. A verdict on a placement, and the law's answers about a mesh cards —
 * the levels of its cards, the requests of those still waiting for room —, hold while the eyes travel less than
 * their slack (`eyeTravel.ts`, `planMemo.ts`): an image judges again only the placements whose verdict the eyes may
 * have passed, those made, moved or given or robbed of mesh cards, and those still waiting to be given them or to
 * lose them, whose distance decides their turn; it asks the law only about the mesh cards whose answers the eyes may
 * have passed, those made or moved, and those one of whose cards was served. What it does not ask stands as it was
 * given, in the order of the mesh cards: a still view over a still world asks nothing, and judges nothing.
 */

/** The mesh cards of the first slice of the scene, whose requests come before the feedback's: the order of the
 *  requests is that of a walk of the mesh cards in slices of 128, the feedback's finer pages joined to the first. */
const MESH_CARDS_PER_SLICE = 128
/** The distance a card that already has a level is pushed back by, to be served after the cards that
 *  have none: the less the level changes, the more. */
const LEVEL_CHANGE_PUSH = 2500

/** What the passes of an image look at: the eyes and the view. */
export interface CardView {
  /** Where the eyes are, centimetres: the camera, and any other view the scene is kept for. */
  readonly origins: readonly Vec3[]
  /** Whether the view is orthographic: it takes its own least resolution. */
  readonly orthographic: boolean
  /** How far the cards are kept, in centimetres: the longest of a reflected ray and the half side of the outermost clipmap of the global
   *  distance field. */
  readonly reach: number
  /** Whether placements with a translucent material get cards too; false by default. */
  readonly addTranslucent?: boolean
}

/** What the cache remembers of the main view's origin between images, for the frozen origin: whether it follows the eye,
 *  and the eye it was last left at. */
export interface ViewOriginHold {
  following: boolean
  frozenAt: [number, number, number]
}

export const createViewOriginHold = (): ViewOriginHold => ({
  following: true,
  frozenAt: [0, 0, 0],
})

/**
 * Writes into `out` the origin the cache keeps its cards for the view whose eye is `eye`: the eye moved ahead by the camera's
 * velocity offset of the global distance field (`offset`, centimetres), which for the outermost clipmap `clipmap` past the
 * first is held within three quarters of that clipmap's extent. While `update` is off (`surfaceCacheUpdateViewOrigin`) the
 * origin stays where the eye was when it turned off; the offset is not applied to it.
 */
export function viewOriginOf(
  out: [number, number, number],
  eye: Vec3,
  offset: Vec3,
  hold: ViewOriginHold,
  update: boolean,
  clipmap: number,
  field: GlobalDistanceFieldSettings,
) {
  const drift = clipmap > 0 ? clampCameraOffset(offset, field, clipmap) : offset
  for (let k = 0; k < 3; k++) out[k] = eye[k] + drift[k]
  if (update) hold.following = true
  else if (hold.following) {
    for (let k = 0; k < 3; k++) hold.frozenAt[k] = eye[k]
    hold.following = false
  }
  if (!hold.following) for (let k = 0; k < 3; k++) out[k] = hold.frozenAt[k]
  return out
}

/** The most views the cache keeps an origin for: one image's streaming origins fill the list up to it. */
const MAX_VIEW_ORIGINS = 2

/** Whether `origin` lies `squared`'s root or more from every origin `origins` holds. */
function apart(origins: readonly Vec3[], origin: Vec3, squared: number) {
  for (let at = 0; at < origins.length; at++)
    if (distanceSqVector3(origin, origins[at]) < squared) return false
  return true
}

/** Adds the origins of the streaming views to `origins`, which holds the main view's, kept whatever the threshold: each only if it lies
 *  `threshold` centimetres (`surfaceCacheViewOriginDistanceThreshold`) or more from every origin held, and
 *  while fewer than `MAX_VIEW_ORIGINS` are. */
export function addStreamingViewOrigins(
  origins: Vec3[],
  streaming: readonly Vec3[],
  threshold: number,
) {
  const squared = threshold * threshold
  for (let at = 0; at < streaming.length && origins.length < MAX_VIEW_ORIGINS; at++)
    if (apart(origins, streaming[at], squared)) origins.push(streaming[at])
}

/** The captures an image may make: the budget, doubled for a fast camera. */
export const maxCapturesPerFrame = (settings: SurfaceCacheSettings) =>
  Math.max(
    settings.surfaceCacheCardCapturesPerFrame * (settings.surfaceCacheFastCameraMode ? 2 : 1),
    0,
  )

/** The tiles an image may capture: none while the cache is frozen, all of them while it is recaptured every image
 *  (`surfaceCacheRecaptureEveryFrame`), else the budget (`maxCapturesPerFrame`). */
export const maxTileCapturesPerFrame = (settings: SurfaceCacheSettings) => {
  if (surfaceCacheFrozen(settings)) return 0
  return settings.surfaceCacheRecaptureEveryFrame ? INT32_MAX : maxCapturesPerFrame(settings)
}

/** The distance from the eyes `eyes`, three numbers each, `count` of them, to the box at `o` of `boxes`
 *  (`minX..maxZ`): that of the nearest. */
function nearestOf(boxes: Float64Array, o: number, eyes: Float64Array, count: number) {
  let nearest = Infinity
  for (let e = 0; e < 3 * count; e += 3)
    nearest = Math.min(nearest, boxPointDistance(boxes, o, eyes[e], eyes[e + 1], eyes[e + 2]))
  return nearest
}

/** The least resolution the cards of the placement `id` are kept from, by its row of `table`: 1 for an emissive
 *  mesh's. */
const leastOf = (table: PlacementTable, id: number, limits: CardLimits) =>
  table.flags[id] & GROUP_FLAGS.emissive ? 1 : limits.minResolution

/** The texels its cards would hold along a side at a metre: the texel density by its greater half side. */
const texelsOf = (table: PlacementTable, id: number, limits: CardLimits) =>
  limits.texelDensity * table.extents[id]

/** @internal Whether the placement `id`, by its row of `table`, deserves mesh cards at the eyes' distance `distance`:
 *  in range, with a face of the least resolution, opaque or masked unless `addTranslucent`. */
export function wantsCards(
  table: PlacementTable,
  id: number,
  distance: number,
  limits: CardLimits,
  addTranslucent: boolean,
) {
  return (
    distance <= limits.maxDistance &&
    texelsOf(table, id, limits) / Math.max(distance, 1) + 0.01 >= leastOf(table, id, limits) &&
    ((table.flags[id] & GROUP_FLAGS.opaqueOrMasked) !== 0 || addTranslucent)
  )
}

/** Whether the placement `id` deserves mesh cards at the image's eyes, those the odometer read (`followEyes`), by its
 *  row (`wantsCards`); the eyes' distance to its box is written in the row, `Infinity` — not measured — for one that
 *  deserves none at any distance, as it would at none nearer than 0. */
export function deservesCards(
  cache: SurfaceCache,
  id: number,
  limits: CardLimits,
  addTranslucent: boolean,
) {
  const { table } = cache.culling
  const { eyes, count } = cache.travel
  const distance = wantsCards(table, id, 0, limits, addTranslucent)
    ? nearestOf(table.boxes, 6 * id, eyes, count)
    : Infinity
  table.distances[id] = distance
  return wantsCards(table, id, distance, limits, addTranslucent)
}

/** @internal How far the eyes' distance to the placement `id`, the one its row holds, may move with `wantsCards` still
 *  saying `wants`: to the distance where it turns — it says yes nearer than one distance and no past it —; `Infinity`
 *  where it says no at every distance, 0 where the eyes stand at the turn or on its other side. Where `wantsCards`'
 *  own arithmetic turns lies a few ulps from the turn, far inside the margin the room of a slack leaves (`roomOf`):
 *  the ends need no check (`slackRoom.test.ts`). */
export function verdictSlack(
  table: PlacementTable,
  id: number,
  wants: boolean,
  limits: CardLimits,
  addTranslucent: boolean,
) {
  if (!wants && !wantsCards(table, id, 0, limits, addTranslucent)) return Infinity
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

/** Judges the placement `id` by its row against the image's eyes: one that wants mesh cards and has none waits to be
 *  given them, one that has them and wants none waits to lose them, the image's `adds` and `removes`; any other
 *  verdict holds until the eyes travel past it. */
function judge(cache: SurfaceCache, id: number, limits: CardLimits, addTranslucent: boolean) {
  const { culling, travel } = cache
  const { table } = culling
  const flags = table.flags[id]
  const wants = deservesCards(cache, id, limits, addTranslucent)
  if (wants && !(flags & VISIBLE) && flags & GROUP_FLAGS.validMeshCards) culling.adds.add(id)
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
function judgeDue(cache: SurfaceCache, view: CardView, limits: CardLimits) {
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
  sortIndicesByKey(adds.list, adds.count, table.orders)
  sortIndicesByKey(removes.list, removes.count, table.orders)
}

/**
 * Gives mesh cards to the placements that deserve them and takes them from those that no longer
 * do, judging only those whose verdict may have changed (`judgeDue`), each by its row. The placements that want cards
 * and have none are counted (`stats.meshCardsToAdd`); the nearest, up to twice the captures of an image, get them.
 * Those that still wait, to be given cards or to lose them, are judged again at the next image.
 */
export function cullPlacements(cache: SurfaceCache, view: CardView, limits: CardLimits) {
  const { culling, settings, stats } = cache
  const { adds, removes, due } = culling
  judgeDue(cache, view, limits)
  due.clear()
  // Each is counted, and judged again at the next image: given or robbed of its cards, or still waiting.
  for (let at = 0; at < removes.count; at++) {
    noteOp(stats.removeOps, removes.list[at])
    due.add(removes.list[at])
  }
  for (let at = 0; at < adds.count; at++) {
    noteOp(stats.addOps, adds.list[at])
    due.add(adds.list[at])
  }
  const removed = Math.min(removes.count, settings.surfaceCacheRemovesPerFrame)
  for (let at = 0; at < removed; at++)
    removeMeshCards(cache, cache.placements.get(removes.list[at])!)
  removes.clear()
  addNearest(cache)
}

/** Lists in `culling.nearest` the `count` nearest of `adds`, by the distances their rows hold, the nearest first and
 *  those at one distance in the order of `adds`: the start of a stable sort of `adds` by distance, each kept where
 *  its distance comes past those listed, the last let go. How many. */
function listNearest(culling: SurfaceCache['culling'], count: number) {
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

/** Counts the placements that want mesh cards (`culling.adds`, `stats.meshCardsToAdd`) and gives them to the nearest,
 *  up to twice the captures of an image, by the distances their rows hold (`deservesCards`), those at one distance in
 *  the order they were listed; the list is emptied. */
export function addNearest(cache: SurfaceCache) {
  const { culling } = cache
  const { adds } = culling
  cache.stats.meshCardsToAdd = adds.count
  const count = listNearest(culling, Math.min(adds.count, 2 * maxCapturesPerFrame(cache.settings)))
  for (let at = 0; at < count; at++) addMeshCards(cache, cache.placements.get(culling.nearest[at])!)
  adds.clear()
}

/** Puts the eyes in the space of the mesh cards, into `eyes`: each taken from the instance's origin
 *  and turned by its rotation, three numbers each. */
function eyesInMeshSpace(
  instance: MeshCardsInstance,
  origins: readonly Vec3[],
  eyes: Float64Array,
) {
  const { localToWorld: m, rotation: r } = instance
  for (let eye = 0; eye < origins.length; eye++) {
    const origin = origins[eye]
    const dx = origin[0] - m[12],
      dy = origin[1] - m[13],
      dz = origin[2] - m[14]
    for (let k = 0; k < 3; k++)
      eyes[eye * 3 + k] = r[k * 3] * dx + r[k * 3 + 1] * dy + r[k * 3 + 2] * dz
  }
}

/** Each card's distance, level and push as `planCards` asked them, three numbers a card: the push is that of its
 *  request (`request`), `NaN` for a card that makes none. */
let asked = new Float64Array(96)

/** The request card `index` of `instance` makes for its coarsest mip at `level`, its level changed, held in
 *  `instance.lawRequests` in the order of its cards; its push, the distance a card that has a level already waits
 *  behind the new ones by, the more the less its level changes. */
function request(
  instance: MeshCardsInstance,
  index: number,
  card: Card,
  level: number,
  distance: number,
) {
  let push = 0
  if (card.visible) {
    const change = Math.abs(card.desiredOnLastAlloc - level)
    push = (1 - saturate((change + 1) / 3)) * LEVEL_CHANGE_PUSH
  }
  const held = (instance.lawRequests[instance.lawRequestCount++] ??= {
    card: 0,
    resLevel: 0,
    localPage: LOCKED_MIP,
    bin: 0,
  })
  held.card = index
  held.resLevel = level
  held.bin = distanceBin(distance + push)
  return push
}

/** The least slack of the cards of `instance` as `planCards` left them in `asked`: the span its eyes may move with
 *  the law saying each card's level, and each request falling in its bin. */
function slackOf(
  cache: SurfaceCache,
  instance: MeshCardsInstance,
  least: number,
  limits: CardLimits,
) {
  const { firstCard, numCards, resolutionScale } = instance
  let slack = Infinity
  for (let k = 0; k < numCards && slack > 0; k++) {
    const distance = asked[3 * k],
      level = asked[3 * k + 1],
      push = asked[3 * k + 2]
    const { maxExtent } = cache.cards.at(firstCard + k)
    slack = lawSlack(distance, level, maxExtent, resolutionScale, least, limits, slack)
    if (push === push) slack = binSlack(distance, push, distanceBin(distance + push), slack)
  }
  return slack
}

/** Asks the law about the cards of `instance`, the eyes in its space `eyes`: each card's level wanted, its request
 *  if its level is not the one its coarsest mip was made for, the cards the law keeps no more to take out of the
 *  atlas (`law.hide`); what the answers hold for is noted (`noteLaw`). The change of the texels wanted. */
function planCards(
  cache: SurfaceCache,
  instance: MeshCardsInstance,
  eyes: Float64Array,
  limits: CardLimits,
) {
  const least = instance.emissive ? 1 : limits.minResolution
  const { firstCard, numCards } = instance
  if (asked.length < 3 * numCards) asked = new Float64Array(3 * numCards)
  instance.lawRequestCount = 0
  let texels = 0
  for (let k = 0; k < numCards; k++) {
    const card = cache.cards.at(firstCard + k)
    let distance = Infinity
    for (let e = 0; e < eyes.length; e += 3)
      distance = Math.min(
        distance,
        viewerDistance(boxPointDistance(card.box, 0, eyes[e], eyes[e + 1], eyes[e + 2])),
      )
    const level = cardResLevel(distance, card.maxExtent, instance.resolutionScale, least, limits)
    let push = Number.NaN
    if (level >= 0) {
      texels += setDesiredLevel(card, level)
      if (level !== card.desiredOnLastAlloc)
        push = request(instance, firstCard + k, card, level, distance)
    } else if (card.visible) cache.law.hide.add(firstCard + k)
    asked[3 * k] = distance
    asked[3 * k + 1] = level
    asked[3 * k + 2] = push
  }
  cache.stats.cardsAsked += numCards
  noteLaw(cache, instance, eyes, slackOf(cache, instance, least, limits))
  return texels
}

/** The eyes in the space of the mesh cards the image looks at, three numbers each. */
let eyes = new Float64Array(3)

/** Asks the law about every mesh cards, in their order, where the watch gives every answer again (another epoch, a
 *  jump): the waiting ones listed anew. */
function lookAtAll(cache: SurfaceCache, origins: readonly Vec3[], limits: CardLimits) {
  const { law, meshCards } = cache
  law.waiting = resized(law.waiting, meshCards.length)
  let count = 0,
    texels = 0
  for (let index = 0; index < meshCards.length; index++) {
    if (!meshCards.has(index)) continue
    const instance = meshCards.at(index)
    eyesInMeshSpace(instance, origins, eyes)
    texels += planCards(cache, instance, eyes, limits)
    if (instance.lawRequestCount > 0) law.waiting[count++] = index
  }
  law.waitingCount = count
  cache.stats.desiredTexels += texels
}

/** The indices' order, ascending (`sortStable`'s compare). */
const ascending = (a: number, b: number) => a - b

/** Looks at the mesh cards `law.due` lists, ascending: the eyes measured in its space against where it was asked
 *  (`lawRoom`), its answers wait again for what is left of their slack, else the law is asked (`planCards`); the
 *  waiting ones merged into those of before (`mergeWaiting`). */
function lookAtDue(cache: SurfaceCache, origins: readonly Vec3[], limits: CardLimits) {
  const { law, meshCards } = cache
  const { due } = law
  law.sorting = resized(law.sorting, due.count)
  sortStable(due.list, due.count, ascending, law.sorting)
  let texels = 0
  for (let at = 0; at < due.count; at++) {
    if (!meshCards.has(due.list[at])) continue
    const instance = meshCards.at(due.list[at])
    eyesInMeshSpace(instance, origins, eyes)
    const room = lawRoom(instance, eyes)
    if (room > 0) holdLaw(cache, instance, room)
    else texels += planCards(cache, instance, eyes, limits)
  }
  cache.stats.desiredTexels += texels
  mergeWaiting(cache)
}

/** The mesh cards whose cards wait for their coarsest mip, ascending: those of the last image the image did not look
 *  at, and those it looked at that still wait (`law.due`, ascending). */
function mergeWaiting(cache: SurfaceCache) {
  const { law, meshCards } = cache
  const { due, waiting, waitingCount } = law
  if (due.count === 0) return
  const next = (law.next = resized(law.next, waitingCount + due.count))
  let held = 0,
    looked = 0,
    count = 0
  while (held < waitingCount || looked < due.count) {
    const kept = held < waitingCount ? waiting[held] : INT32_MAX
    const index = looked < due.count ? due.list[looked] : INT32_MAX
    if (kept < index) {
      next[count++] = kept
      held++
      continue
    }
    if (kept === index) held++
    if (meshCards.has(index) && meshCards.at(index).lawRequestCount > 0) next[count++] = index
    looked++
  }
  law.next = waiting
  law.waiting = next
  law.waitingCount = count
}

/** Lists the requests of the waiting mesh cards from `from` in `law.waiting` whose index is under `end`, after the
 *  `law.requestCount` of `law.requests`, and counts them in their bins; where it stopped. */
function listWaiting(cache: SurfaceCache, from: number, end: number) {
  const { law, meshCards } = cache
  const { waiting, waitingCount, requests, histogram } = law
  let at = from
  for (; at < waitingCount && waiting[at] < end; at++) {
    const { lawRequests, lawRequestCount } = meshCards.at(waiting[at])
    for (let k = 0; k < lawRequestCount; k++) {
      requests[law.requestCount++] = lawRequests[k]
      histogram[lawRequests[k].bin]++
    }
  }
  return at
}

/** Takes out of the atlas the cards the law no longer keeps (`law.hide`), in the order of the mesh cards. */
function hideCards(cache: SurfaceCache) {
  const { hide } = cache.law
  for (let at = 0; at < hide.count; at++) {
    const card = cache.cards.at(hide.list[at])
    if (!card.visible) continue
    card.visible = false
    removeCardFromAtlas(cache, hide.list[at])
  }
  hide.clear()
}

/**
 * Cuts the first `requestCount` of `requests` at the budget into `served`: those of the bins nearer than the one the
 * budget ends in, and as many of that bin as the budget leaves, in their order. The cut counts the plain budget where
 * the check of whether it was reached counts the doubled one of a fast camera. `served` is written in place, and
 * made no shorter than it must: an image that serves as many as the last makes nothing.
 */
function cutAtBudget(
  requests: readonly SurfaceRequest[],
  requestCount: number,
  histogram: Int32Array,
  settings: SurfaceCacheSettings,
  served: SurfaceRequest[],
) {
  const budget = settings.surfaceCacheCardCapturesPerFrame
  const reach = maxCapturesPerFrame(settings)
  let count = 0,
    lastBinCount = 0,
    lastBin = 0
  for (; lastBin < DISTANCE_BINS; lastBin++) {
    count += histogram[lastBin]
    if (count >= reach) {
      lastBinCount = budget - (count - histogram[lastBin])
      count = budget
      break
    }
  }
  let taken = 0
  for (let at = 0; at < requestCount && taken < count; at++) {
    const request = requests[at]
    if (request.bin > lastBin) continue
    if (request.bin === lastBin) {
      if (lastBinCount === 0) continue
      lastBinCount--
    }
    served[taken++] = request
  }
  served.length = taken
}

/**
 * Asks the law about the cards whose answers may have changed (`lookAtDue`), takes the cards it no longer keeps out
 * of the atlas, takes in the feedback of the rays, and returns the requests this image serves, nearest first: those
 * the cards waiting for their coarsest mip made, in the order of the mesh cards, asked this image or not. The list
 * is the cache's, written again by the next image.
 */
export function planRequests(
  cache: SurfaceCache,
  view: CardView,
  limits: CardLimits,
  feedback?: Feedback,
): readonly SurfaceRequest[] {
  const { law, stats } = cache
  const { requests, finer, histogram, served, due } = law
  if (cache.meshCards.length === 0) {
    due.clear()
    law.waitingCount = 0
    served.length = 0
    return served
  }
  if (eyes.length !== view.origins.length * 3) eyes = new Float64Array(view.origins.length * 3)
  const read = law.watch.due(cache.travel, due)
  if (read < 0) lookAtAll(cache, view.origins, limits)
  else {
    stats.answersRead += read
    lookAtDue(cache, view.origins, limits)
  }
  due.clear()
  hideCards(cache)
  law.requestCount = 0
  histogram.fill(0)
  const first = listWaiting(cache, 0, MESH_CARDS_PER_SLICE)
  const finerCount =
    feedback && cache.settings.surfaceCacheFeedback
      ? feedbackRequests(cache, feedback, view.origins, finer, histogram)
      : 0
  for (let at = 0; at < finerCount; at++) requests[law.requestCount++] = finer[at]
  listWaiting(cache, first, INT32_MAX)
  stats.lockedCardsToUpdate += law.requestCount - finerCount
  cutAtBudget(requests, law.requestCount, histogram, cache.settings, served)
  return served
}
