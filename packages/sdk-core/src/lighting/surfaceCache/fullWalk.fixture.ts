// The oracle of the surface cache's walks (`cullPlacements`, `planRequests`): the full walk the cache made before
// it kept its answers under the eyes' odometer — every placement judged, every card asked, at every image —, the
// code of `develop` at 45573eeca9 with its memo taken out. `wholeImage` serves an image with it, the rest of the
// image the cache's own (`updateSurfaceCache` before the walks, `processRequests` after).
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { SurfaceCacheSettings } from '../../contracts/surfaceCacheOptions.ts'
import {
  DISTANCE_BINS,
  cardLimits,
  cardResLevel,
  distanceBin,
  viewerDistance,
} from './cardResolution.ts'
import type { CardLimits } from './cardResolution.ts'
import { setDesiredLevel, type MeshCardsInstance, type Vec3 } from './cardTypes.ts'
import { processRequests, type CaptureWork } from './captures.ts'
import { feedbackRequests, type Feedback } from './feedback.ts'
import { noteOp } from './placementCull.ts'
import { addMeshCards, removeMeshCards } from './placements.ts'
import { maxCapturesPerFrame, maxTileCapturesPerFrame, type CardView } from './requests.ts'
import {
  LOCKED_MIP,
  type HeldRequest,
  type Placement,
  type SurfaceCache,
  type SurfaceRequest,
} from './state.ts'
import { updateSurfaceCache, type UpdateView } from './update.ts'
import { removeCardFromAtlas } from './virtualSurface.ts'

/** The distance from the eyes to the box `bounds`: that of the nearest. */
function nearestDistance(bounds: ArrayLike<number>, origins: readonly Vec3[]) {
  let nearest = Infinity
  for (const [x, y, z] of origins) nearest = Math.min(nearest, boxPointDistance(bounds, 0, x, y, z))
  return nearest
}

/** The placements that deserve mesh cards: in range, with a face of the least resolution, opaque or masked unless
 *  `addTranslucent`. */
export function wantsCards(
  placement: Placement,
  distance: number,
  limits: CardLimits,
  addTranslucent: boolean,
) {
  const resolution = (limits.texelDensity * placement.extentMax) / Math.max(distance, 1) + 0.01
  const least = placement.emissive ? 1 : limits.minResolution
  return (
    distance <= limits.maxDistance &&
    resolution >= least &&
    (placement.opaqueOrMasked || addTranslucent)
  )
}

/** Every placement judged against the eyes, in the order they were made. */
function wholeCull(cache: SurfaceCache, view: CardView, limits: CardLimits) {
  const adds: { placement: Placement; distance: number }[] = []
  const removes: Placement[] = []
  const { addOps, removeOps } = cache.stats
  for (const placement of cache.placements.values()) {
    const distance = nearestDistance(placement.bounds, view.origins)
    if (wantsCards(placement, distance, limits, view.addTranslucent ?? false)) {
      if (!placement.visible && placement.validMeshCards) {
        adds.push({ placement, distance })
        noteOp(addOps, placement.id)
      }
    } else if (placement.visible) {
      noteOp(removeOps, placement.id)
      if (removes.length < cache.settings.surfaceCacheRemovesPerFrame) removes.push(placement)
    }
  }
  for (const placement of removes) removeMeshCards(cache, placement)
  cache.stats.meshCardsToAdd = adds.length
  adds.sort((a, b) => a.distance - b.distance)
  for (const { placement } of adds.slice(0, 2 * maxCapturesPerFrame(cache.settings)))
    addMeshCards(cache, placement)
}

interface Plan {
  readonly requests: SurfaceRequest[]
  readonly hide: number[]
  readonly histogram: Int32Array
  desiredTexels: number
}

function askCard(cache: SurfaceCache, index: number, level: number, distance: number, plan: Plan) {
  const card = cache.cards.at(index)
  plan.desiredTexels += setDesiredLevel(card, level)
  if (level === card.desiredOnLastAlloc) return
  let pushed = distance
  if (card.visible)
    pushed += (1 - saturate((Math.abs(card.desiredOnLastAlloc - level) + 1) / 3)) * 2500
  const bin = distanceBin(pushed)
  plan.histogram[bin]++
  plan.requests.push({ card: index, resLevel: level, localPage: LOCKED_MIP, bin })
}

function askMeshCards(
  cache: SurfaceCache,
  instance: MeshCardsInstance,
  origins: readonly Vec3[],
  limits: CardLimits,
  plan: Plan,
) {
  const { localToWorld: m, rotation: r } = instance
  const eyes = origins.map(([x, y, z]) => {
    const d = [x - m[12], y - m[13], z - m[14]]
    return [0, 1, 2].map((k) => r[k * 3] * d[0] + r[k * 3 + 1] * d[1] + r[k * 3 + 2] * d[2])
  })
  const least = instance.emissive ? 1 : limits.minResolution
  for (let k = 0; k < instance.numCards; k++) {
    const index = instance.firstCard + k
    const card = cache.cards.at(index)
    const distance = minOf(
      eyes.map((e) => viewerDistance(boxPointDistance(card.box, 0, e[0], e[1], e[2]))),
    )
    const level = cardResLevel(distance, card.maxExtent, instance.resolutionScale, least, limits)
    if (level >= 0) askCard(cache, index, level, distance, plan)
    else if (card.visible) plan.hide.push(index)
  }
}

/** Every card asked, in slices of 128 mesh cards; the feedback joined to the first slice; the cut at the budget. */
function wholePlan(cache: SurfaceCache, view: CardView, limits: CardLimits, feedback?: Feedback) {
  const slices: Plan[] = []
  for (let slice = 0; slice < ceilDiv(cache.meshCards.length, 128); slice++) {
    const plan: Plan = {
      requests: [],
      hide: [],
      histogram: new Int32Array(DISTANCE_BINS),
      desiredTexels: 0,
    }
    for (let at = slice * 128; at < Math.min(slice * 128 + 128, cache.meshCards.length); at++)
      if (cache.meshCards.has(at))
        askMeshCards(cache, cache.meshCards.at(at), view.origins, limits, plan)
    slices.push(plan)
  }
  if (slices.length === 0) return []
  const histogram = new Int32Array(DISTANCE_BINS)
  for (const slice of slices) {
    cache.stats.lockedCardsToUpdate += slice.requests.length
    cache.stats.desiredTexels += slice.desiredTexels
    slice.histogram.forEach((count, bin) => (histogram[bin] += count))
    for (const index of slice.hide)
      if (cache.cards.at(index).visible) {
        cache.cards.at(index).visible = false
        removeCardFromAtlas(cache, index)
      }
  }
  if (feedback && cache.settings.surfaceCacheFeedback) {
    const finer: HeldRequest[] = []
    const count = feedbackRequests(cache, feedback, view.origins, finer, histogram)
    for (let at = 0; at < count; at++) slices[0].requests.push(finer[at])
  }
  return cutWhole(
    slices.flatMap((slice) => slice.requests),
    histogram,
    cache.settings,
  )
}

function cutWhole(
  requests: readonly SurfaceRequest[],
  histogram: Int32Array,
  settings: SurfaceCacheSettings,
) {
  const reach = maxCapturesPerFrame(settings)
  let count = 0,
    left = 0,
    lastBin = 0
  for (; lastBin < DISTANCE_BINS; lastBin++) {
    count += histogram[lastBin]
    if (count >= reach) {
      left = settings.surfaceCacheCardCapturesPerFrame - (count - histogram[lastBin])
      count = settings.surfaceCacheCardCapturesPerFrame
      break
    }
  }
  const served: SurfaceRequest[] = []
  if (count === 0) return served
  for (const request of requests) {
    if (request.bin > lastBin) continue
    if (request.bin === lastBin) {
      if (left === 0) continue
      left--
    }
    served.push(request)
    if (--count === 0) return served
  }
  return served
}

/** What an image decided in `cache`, by kind: the requests it served in their order, the pages it captured, each
 *  placement's mesh cards (their index tells the order they were given in), each card's levels and pages, and the
 *  counts and operations of the image. */
function decided(cache: SurfaceCache, served: readonly SurfaceRequest[], work: CaptureWork) {
  const cards: number[] = []
  for (let index = 0; index < cache.cards.length; index++)
    if (cache.cards.has(index)) {
      const card = cache.cards.at(index)
      const { desiredLockedResLevel, desiredOnLastAlloc, visible, minResLevel, maxResLevel } = card
      cards.push(
        index,
        desiredLockedResLevel,
        desiredOnLastAlloc,
        +visible,
        minResLevel,
        maxResLevel,
      )
    }
  const { meshCardsToAdd, lockedCardsToUpdate, hiResPagesToAdd, desiredTexels, addOps, removeOps } =
    cache.stats
  return {
    served: JSON.stringify(served.map((r) => [r.card, r.resLevel, r.localPage, r.bin])),
    pages: JSON.stringify(work.pages),
    placements: JSON.stringify(
      [...cache.placements.values()].map((p) => [p.id, p.meshCards, p.visible, p.validMeshCards]),
    ),
    cards: JSON.stringify(cards),
    counts: JSON.stringify([meshCardsToAdd, lockedCardsToUpdate, hiResPagesToAdd, desiredTexels]),
    ops: JSON.stringify([...addOps, ...removeOps]),
  }
}

/** What image `i` of a play is made of: its eyes and view, its settings, and what changes in the scene before it. */
export interface Play {
  view(i: number, cache: SurfaceCache): UpdateView
  settings(i: number): SurfaceCacheSettings
  before?(i: number, cache: SurfaceCache): void
}

/**
 * Plays `images` images of `play` on two caches `make` makes alike: one served by the cache's own update, one by
 * the full walks (`wholeImage`). Each image must decide the same on both, kind by kind; the counts of what the
 * cache's own update walked, image by image: placements judged, cards asked.
 */
export function sameDecisions(make: () => SurfaceCache, images: number, play: Play) {
  const [kept, whole] = [make(), make()]
  const walked: { culled: number; asked: number }[] = []
  for (let i = 0; i < images; i++) {
    for (const cache of [kept, whole]) play.before?.(i, cache)
    const settings = play.settings(i)
    const work = updateSurfaceCache(kept, settings, play.view(i, kept))
    walked.push({ culled: kept.stats.placementsCulled, asked: kept.stats.cardsAsked })
    const oracle = wholeImage(whole, settings, play.view(i, whole))
    const [a, b] = [
      decided(kept, kept.law.served, work),
      decided(whole, oracle.served, oracle.work),
    ]
    for (const kind of Object.keys(a) as (keyof typeof a)[])
      if (a[kind] !== b[kind])
        throw new Error(`image ${i}: the ${kind} differ from the full walk's`)
  }
  return walked
}

/** Serves an image of `cache` for `view` under `settings` with the full walks: the image's steps before the walks
 *  are the cache's own, taken by an image of a frozen cache, which walks nothing; the requests it serves, and its
 *  captures. */
function wholeImage(cache: SurfaceCache, settings: SurfaceCacheSettings, view: UpdateView) {
  updateSurfaceCache(cache, { ...settings, surfaceCacheFreeze: true }, view)
  cache.settings = settings
  const limits = cardLimits(settings, view.orthographic, view.reach)
  wholeCull(cache, view, limits)
  const served = wholePlan(cache, view, limits, view.feedback)
  return {
    served,
    work: processRequests(cache, served, maxTileCapturesPerFrame(settings), view.ready),
  }
}
