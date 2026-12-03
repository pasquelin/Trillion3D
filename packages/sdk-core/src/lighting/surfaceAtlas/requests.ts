import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { sortStable } from '../../../../math/src/sequence/stableSort.ts'
import { distanceSqVector3 } from '../../../../math/src/vector/vector.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { WorldFieldSettings } from '../../contracts/worldFieldOptions.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { clampCameraOffset } from '../worldField.ts'
import {
  DISTANCE_BINS,
  imprintResLevel,
  distanceBin,
  viewerDistance,
  type ImprintLimits,
} from './imprintResolution.ts'
import {
  setDesiredLevel,
  type Imprint,
  type MeshImprintsInstance,
  type Vec3,
} from './imprintTypes.ts'
import { feedbackRequests, type Feedback } from './feedback.ts'
import { binSlack, holdLaw, lawRoom, lawSlack, noteLaw } from './planMemo.ts'
import { INT32_MAX } from '../../contracts/settingRules.ts'
import { surfaceAtlasFrozen } from './lightingMath.ts'
import { LOCKED_MIP, type SurfaceAtlas, type SurfaceRequest } from './state.ts'
import { removeImprintFromAtlas } from './virtualSurface.ts'

/**
 * THE REQUESTS: what the surface atlas asks of itself each image. Two passes over the scene.
 *
 * The first decides which PLACEMENTS have mesh imprints (`cullPlacements`, `placementCull.ts`).
 *
 * The second asks the law about the IMPRINTS of the mesh imprints (`planRequests`): the eye's distance
 * to its box gives the resolution level it should be kept at (`imprintResLevel`), or none. An imprint
 * that left the law is taken out of the atlas. An imprint whose level is not the one its coarsest mip
 * was made for makes a REQUEST for that mip. Requests are sorted into 16 bins by the log2 of their
 * distance, the nearest first, and cut at the budget of captures an image has
 * (`surfaceAtlasImprintCapturesPerFrame`): all the requests of the nearer bins, and as many of the
 * last bin as are left. The requests of the finer pages the feedback asks for (`feedbackRequests`)
 * share the bins, behind the coarse ones of the first slice of the mesh imprints.
 *
 * Neither pass walks what cannot have changed. A verdict on a placement, and the law's answers about a mesh imprints —
 * the levels of its imprints, the requests of those still waiting for room —, hold while the eyes travel less than
 * their slack (`eyeTravel.ts`, `planMemo.ts`): an image judges again only the placements whose verdict the eyes may
 * have passed, those made, moved or given or robbed of mesh imprints, and those still waiting to be given them or to
 * lose them, whose distance decides their turn; it asks the law only about the mesh imprints whose answers the eyes may
 * have passed, those made or moved, and those one of whose imprints was served. What it does not ask stands as it was
 * given, in the order of the mesh imprints: a still view over a still world asks nothing, and judges nothing.
 */

/** The mesh imprints of the first slice of the scene, whose requests come before the feedback's: the order of the
 *  requests is that of a walk of the mesh imprints in slices of 128, the feedback's finer pages joined to the first. */
const MESH_IMPRINTS_PER_SLICE = 128
/** The distance an imprint that already has a level is pushed back by, to be served after the imprints that
 *  have none: the less the level changes, the more. */
const LEVEL_CHANGE_PUSH = 2500

/** What the passes of an image look at: the eyes and the view. */
export interface ImprintView {
  /** Where the eyes are, centimetres: the camera, and any other view the scene is kept for. */
  readonly origins: readonly Vec3[]
  /** Whether the view is orthographic: it takes its own least resolution. */
  readonly orthographic: boolean
  /** How far the imprints are kept, in centimetres: the longest of a reflected ray and the half side of the outermost clipmap of the world field. */
  readonly reach: number
  /** Whether placements with a translucent material get imprints too; false by default. */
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
 * Writes into `out` the origin the cache keeps its imprints for the view whose eye is `eye`: the eye moved ahead by the camera's
 * velocity offset of the world field (`offset`, centimetres), which for the outermost clipmap `clipmap` past the
 * first is held within three quarters of that clipmap's extent. While `update` is off (`surfaceAtlasUpdateViewOrigin`) the
 * origin stays where the eye was when it turned off; the offset is not applied to it.
 */
export function viewOriginOf(
  out: [number, number, number],
  eye: Vec3,
  offset: Vec3,
  hold: ViewOriginHold,
  update: boolean,
  clipmap: number,
  field: WorldFieldSettings,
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

/** Whether `origin` lies `squared`'s root or more from every origin `origins` holds: never for an origin whose distance
 *  is no number, one that is not a point. */
function apart(origins: readonly Vec3[], origin: Vec3, squared: number) {
  for (let at = 0; at < origins.length; at++)
    if (!(distanceSqVector3(origin, origins[at]) >= squared)) return false
  return true
}

/** Adds the origins of the streaming views to `origins`, which holds the main view's, kept whatever the threshold: each only if it lies
 *  `threshold` centimetres (`surfaceAtlasViewOriginDistanceThreshold`) or more from every origin held, and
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
export const maxCapturesPerFrame = (settings: SurfaceAtlasSettings) =>
  Math.max(
    settings.surfaceAtlasImprintCapturesPerFrame * (settings.surfaceAtlasFastCameraMode ? 2 : 1),
    0,
  )

/** The tiles an image may capture: none while the cache is frozen, all of them while it is recaptured every image
 *  (`surfaceAtlasRecaptureEveryFrame`), else the budget (`maxCapturesPerFrame`). */
export const maxTileCapturesPerFrame = (settings: SurfaceAtlasSettings) => {
  if (surfaceAtlasFrozen(settings)) return 0
  return settings.surfaceAtlasRecaptureEveryFrame ? INT32_MAX : maxCapturesPerFrame(settings)
}

/** Puts the eyes in the space of the mesh imprints, into `eyes`: each taken from the instance's origin
 *  and turned by its rotation, three numbers each. */
function eyesInMeshSpace(
  instance: MeshImprintsInstance,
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

/** Each imprint's distance, level and push as `planImprints` asked them, three numbers an imprint: the push is that of its
 *  request (`request`), `NaN` for an imprint that makes none. */
let asked = new Float64Array(96)

/** The request imprint `index` of `instance` makes for its coarsest mip at `level`, its level changed, held in
 *  `instance.lawRequests` in the order of its imprints; its push, the distance an imprint that has a level already waits
 *  behind the new ones by, the more the less its level changes. */
function request(
  instance: MeshImprintsInstance,
  index: number,
  imprint: Imprint,
  level: number,
  distance: number,
) {
  let push = 0
  if (imprint.visible) {
    const change = Math.abs(imprint.desiredOnLastAlloc - level)
    push = (1 - saturate((change + 1) / 3)) * LEVEL_CHANGE_PUSH
  }
  const held = (instance.lawRequests[instance.lawRequestCount++] ??= {
    imprint: 0,
    resLevel: 0,
    localPage: LOCKED_MIP,
    bin: 0,
  })
  held.imprint = index
  held.resLevel = level
  held.bin = distanceBin(distance + push)
  return push
}

/** The least slack of the imprints of `instance` as `planImprints` left them in `asked`: the span its eyes may move with
 *  the law saying each imprint's level, and each request falling in its bin. */
function slackOf(
  cache: SurfaceAtlas,
  instance: MeshImprintsInstance,
  least: number,
  limits: ImprintLimits,
) {
  const { firstImprint, numImprints, resolutionScale } = instance
  let slack = Infinity
  for (let k = 0; k < numImprints && slack > 0; k++) {
    const distance = asked[3 * k],
      level = asked[3 * k + 1],
      push = asked[3 * k + 2]
    const { maxExtent } = cache.imprints.at(firstImprint + k)
    slack = lawSlack(distance, level, maxExtent, resolutionScale, least, limits, slack)
    if (push === push) slack = binSlack(distance, push, distanceBin(distance + push), slack)
  }
  return slack
}

/** Asks the law about the imprints of `instance`, the eyes in its space `eyes`: each imprint's level wanted, its request
 *  if its level is not the one its coarsest mip was made for, the imprints the law keeps no more to take out of the
 *  atlas (`law.hide`); what the answers hold for is noted (`noteLaw`). The change of the texels wanted. */
function planImprints(
  cache: SurfaceAtlas,
  instance: MeshImprintsInstance,
  eyes: Float64Array,
  limits: ImprintLimits,
) {
  const least = instance.emissive ? 1 : limits.minResolution
  const { firstImprint, numImprints } = instance
  if (asked.length < 3 * numImprints) asked = new Float64Array(3 * numImprints)
  instance.lawRequestCount = 0
  let texels = 0
  for (let k = 0; k < numImprints; k++) {
    const imprint = cache.imprints.at(firstImprint + k)
    let distance = Infinity
    for (let e = 0; e < eyes.length; e += 3)
      distance = Math.min(
        distance,
        viewerDistance(boxPointDistance(imprint.box, 0, eyes[e], eyes[e + 1], eyes[e + 2])),
      )
    const level = imprintResLevel(
      distance,
      imprint.maxExtent,
      instance.resolutionScale,
      least,
      limits,
    )
    let push = Number.NaN
    if (level >= 0) {
      texels += setDesiredLevel(imprint, level)
      if (level !== imprint.desiredOnLastAlloc)
        push = request(instance, firstImprint + k, imprint, level, distance)
    } else if (imprint.visible) cache.law.hide.add(firstImprint + k)
    asked[3 * k] = distance
    asked[3 * k + 1] = level
    asked[3 * k + 2] = push
  }
  cache.stats.imprintsAsked += numImprints
  noteLaw(cache, instance, eyes, slackOf(cache, instance, least, limits))
  return texels
}

/** The eyes in the space of the mesh imprints the image looks at, three numbers each. */
let eyes = new Float64Array(3)

/** Asks the law about every mesh imprints, in their order, where the watch gives every answer again (another epoch, a
 *  jump): the waiting ones listed anew. */
function lookAtAll(cache: SurfaceAtlas, origins: readonly Vec3[], limits: ImprintLimits) {
  const { law, meshImprints } = cache
  law.waiting = resized(law.waiting, meshImprints.length)
  let count = 0,
    texels = 0
  for (let index = 0; index < meshImprints.length; index++) {
    if (!meshImprints.has(index)) continue
    const instance = meshImprints.at(index)
    eyesInMeshSpace(instance, origins, eyes)
    texels += planImprints(cache, instance, eyes, limits)
    if (instance.lawRequestCount > 0) law.waiting[count++] = index
  }
  law.waitingCount = count
  cache.stats.desiredTexels += texels
}

/** The indices' order, ascending (`sortStable`'s compare). */
const ascending = (a: number, b: number) => a - b

/** Looks at the mesh imprints `law.due` lists, ascending: the eyes measured in its space against where it was asked
 *  (`lawRoom`), its answers wait again for what is left of their slack, else the law is asked (`planImprints`); the
 *  waiting ones merged into those of before (`mergeWaiting`). */
function lookAtDue(cache: SurfaceAtlas, origins: readonly Vec3[], limits: ImprintLimits) {
  const { law, meshImprints } = cache
  const { due } = law
  law.sorting = resized(law.sorting, due.count)
  sortStable(due.list, due.count, ascending, law.sorting)
  let texels = 0
  for (let at = 0; at < due.count; at++) {
    if (!meshImprints.has(due.list[at])) continue
    const instance = meshImprints.at(due.list[at])
    eyesInMeshSpace(instance, origins, eyes)
    const room = lawRoom(instance, eyes)
    if (room > 0) holdLaw(cache, instance, room)
    else texels += planImprints(cache, instance, eyes, limits)
  }
  cache.stats.desiredTexels += texels
  mergeWaiting(cache)
}

/** The mesh imprints whose imprints wait for their coarsest mip, ascending: those of the last image the image did not look
 *  at, and those it looked at that still wait (`law.due`, ascending). */
function mergeWaiting(cache: SurfaceAtlas) {
  const { law, meshImprints } = cache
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
    if (meshImprints.has(index) && meshImprints.at(index).lawRequestCount > 0) next[count++] = index
    looked++
  }
  law.next = waiting
  law.waiting = next
  law.waitingCount = count
}

/** Lists the requests of the waiting mesh imprints from `from` in `law.waiting` whose index is under `end`, after the
 *  `law.requestCount` of `law.requests`, and counts them in their bins; where it stopped. */
function listWaiting(cache: SurfaceAtlas, from: number, end: number) {
  const { law, meshImprints } = cache
  const { waiting, waitingCount, requests, histogram } = law
  let at = from
  for (; at < waitingCount && waiting[at] < end; at++) {
    const { lawRequests, lawRequestCount } = meshImprints.at(waiting[at])
    for (let k = 0; k < lawRequestCount; k++) {
      requests[law.requestCount++] = lawRequests[k]
      histogram[lawRequests[k].bin]++
    }
  }
  return at
}

/** Takes out of the atlas the imprints the law no longer keeps (`law.hide`), in the order of the mesh imprints. */
function hideImprints(cache: SurfaceAtlas) {
  const { hide } = cache.law
  for (let at = 0; at < hide.count; at++) {
    const imprint = cache.imprints.at(hide.list[at])
    if (!imprint.visible) continue
    imprint.visible = false
    removeImprintFromAtlas(cache, hide.list[at])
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
  settings: SurfaceAtlasSettings,
  served: SurfaceRequest[],
) {
  const budget = settings.surfaceAtlasImprintCapturesPerFrame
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
 * Asks the law about the imprints whose answers may have changed (`lookAtDue`), takes the imprints it no longer keeps out
 * of the atlas, takes in the feedback of the rays, and returns the requests this image serves, nearest first: those
 * the imprints waiting for their coarsest mip made, in the order of the mesh imprints, asked this image or not. The list
 * is the cache's, written again by the next image.
 */
export function planRequests(
  cache: SurfaceAtlas,
  view: ImprintView,
  limits: ImprintLimits,
  feedback?: Feedback,
): readonly SurfaceRequest[] {
  const { law, stats } = cache
  const { requests, finer, histogram, served, due } = law
  if (cache.meshImprints.length === 0) {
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
  hideImprints(cache)
  law.requestCount = 0
  histogram.fill(0)
  const first = listWaiting(cache, 0, MESH_IMPRINTS_PER_SLICE)
  const finerCount =
    feedback && cache.settings.surfaceAtlasFeedback
      ? feedbackRequests(cache, feedback, view.origins, finer, histogram)
      : 0
  for (let at = 0; at < finerCount; at++) requests[law.requestCount++] = finer[at]
  listWaiting(cache, first, INT32_MAX)
  stats.lockedImprintsToUpdate += law.requestCount - finerCount
  cutAtBudget(requests, law.requestCount, histogram, cache.settings, served)
  return served
}
