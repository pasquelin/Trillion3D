// The oracle's full request walk (`fullWalk.fixture.ts`): every imprint asked, in slices of mesh imprints, the
// feedback joined and the cut at the budget, as the cache made it before it kept its answers.
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { feedbackRequests, type Feedback } from './feedback.ts'
import {
  DISTANCE_BINS,
  distanceBin,
  imprintResLevel,
  viewerDistance,
  type ImprintLimits,
} from './imprintResolution.ts'
import { setDesiredLevel, type MeshImprintsInstance, type Vec3 } from './imprintTypes.ts'
import { maxCapturesPerFrame, type ImprintView } from './requests.ts'
import { LOCKED_MIP, type HeldRequest, type SurfaceAtlas, type SurfaceRequest } from './state.ts'
import { removeImprintFromAtlas } from './virtualSurface.ts'

interface Plan {
  readonly requests: SurfaceRequest[]
  readonly hide: number[]
  readonly histogram: Int32Array
  desiredTexels: number
}

function askImprint(
  cache: SurfaceAtlas,
  index: number,
  level: number,
  distance: number,
  plan: Plan,
) {
  const imprint = cache.imprints.at(index)
  plan.desiredTexels += setDesiredLevel(imprint, level)
  if (level === imprint.desiredOnLastAlloc) return
  let pushed = distance
  if (imprint.visible)
    pushed += (1 - saturate((Math.abs(imprint.desiredOnLastAlloc - level) + 1) / 3)) * 2500
  const bin = distanceBin(pushed)
  plan.histogram[bin]++
  plan.requests.push({ imprint: index, resLevel: level, localPage: LOCKED_MIP, bin })
}

function askMeshImprints(
  cache: SurfaceAtlas,
  instance: MeshImprintsInstance,
  origins: readonly Vec3[],
  limits: ImprintLimits,
  plan: Plan,
) {
  const { localToWorld: m, rotation: r } = instance
  const eyes = origins.map(([x, y, z]) => {
    const d = [x - m[12], y - m[13], z - m[14]]
    return [0, 1, 2].map((k) => r[k * 3] * d[0] + r[k * 3 + 1] * d[1] + r[k * 3 + 2] * d[2])
  })
  const least = instance.emissive ? 1 : limits.minResolution
  for (let k = 0; k < instance.numImprints; k++) {
    const index = instance.firstImprint + k
    const imprint = cache.imprints.at(index)
    const distance = minOf(
      eyes.map((e) => viewerDistance(boxPointDistance(imprint.box, 0, e[0], e[1], e[2]))),
    )
    const level = imprintResLevel(
      distance,
      imprint.maxExtent,
      instance.resolutionScale,
      least,
      limits,
    )
    if (level >= 0) askImprint(cache, index, level, distance, plan)
    else if (imprint.visible) plan.hide.push(index)
  }
}

/** Every imprint asked, in slices of 128 mesh imprints; the feedback joined to the first slice; the cut at the budget. */
export function wholePlan(
  cache: SurfaceAtlas,
  view: ImprintView,
  limits: ImprintLimits,
  feedback?: Feedback,
) {
  const slices: Plan[] = []
  for (let slice = 0; slice < ceilDiv(cache.meshImprints.length, 128); slice++) {
    const plan: Plan = {
      requests: [],
      hide: [],
      histogram: new Int32Array(DISTANCE_BINS),
      desiredTexels: 0,
    }
    for (let at = slice * 128; at < Math.min(slice * 128 + 128, cache.meshImprints.length); at++)
      if (cache.meshImprints.has(at))
        askMeshImprints(cache, cache.meshImprints.at(at), view.origins, limits, plan)
    slices.push(plan)
  }
  if (slices.length === 0) return []
  const histogram = new Int32Array(DISTANCE_BINS)
  for (const slice of slices) {
    cache.stats.lockedImprintsToUpdate += slice.requests.length
    cache.stats.desiredTexels += slice.desiredTexels
    slice.histogram.forEach((count, bin) => (histogram[bin] += count))
    for (const index of slice.hide)
      if (cache.imprints.at(index).visible) {
        cache.imprints.at(index).visible = false
        removeImprintFromAtlas(cache, index)
      }
  }
  if (feedback && cache.settings.surfaceAtlasFeedback) {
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
  settings: SurfaceAtlasSettings,
) {
  const reach = maxCapturesPerFrame(settings)
  let count = 0,
    left = 0,
    lastBin = 0
  for (; lastBin < DISTANCE_BINS; lastBin++) {
    count += histogram[lastBin]
    if (count >= reach) {
      left = settings.surfaceAtlasImprintCapturesPerFrame - (count - histogram[lastBin])
      count = settings.surfaceAtlasImprintCapturesPerFrame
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
