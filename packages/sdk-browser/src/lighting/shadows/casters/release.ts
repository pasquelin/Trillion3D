// What the shadows keep of the casters with the session, let go: the placements' words, the shadow
// changes with the diff's memory and its buffers on their device (`castDiff.ts`), the casters' list
// and decoded clusters (`casterFeed.ts`) — what the session's close calls (`frame/io/metrics.ts`),
// and the shadows module's stop (`modules/shadows/life.ts`). No pass.
import type { WebgpuLightState } from '../../../frame/backend/state/lights.ts'
import type { CastChanges } from './castChanges.ts'
import type { CastDiffGpu } from './castDiff.ts'
import type { CasterFeed } from './casterFeed.ts'

export const gpus = new WeakMap<CastChanges, CastDiffGpu>()

/** Where a buffer let go goes: destroyed at once (`destroyNow`, after the last submit or on a
 *  device replaced), or retired with the image that may still name it. */
type Give = (buffer: GPUBuffer) => void

/** A buffer destroyed at once. */
const destroyNow: Give = (buffer) => buffer.destroy()

/** Gives what the diff of `casts` holds on its device. */
function releaseCastDiff(casts: CastChanges | undefined, give: Give) {
  const gpu = casts && gpus.get(casts)
  if (!casts || !gpu) return
  giveCastDiffGpu(gpu, give)
  gpus.delete(casts)
}

/** Each buffer the diff made on its device handed to `give`. */
function giveCastDiffGpu(gpu: CastDiffGpu, give: Give) {
  give(gpu.params)
  if (gpu.arrivals) give(gpu.arrivals)
  if (gpu.walk.buffer) give(gpu.walk.buffer)
  if (gpu.ranks) give(gpu.ranks)
}

/** The buffers the diff made on a device that was replaced, destroyed at once. */
export const destroyCastDiffGpu = (gpu: CastDiffGpu) => giveCastDiffGpu(gpu, destroyNow)

/** Gives what the list and the memory hold. */
function releaseCastChanges(casts: CastChanges | undefined, give: Give) {
  if (!casts) return
  give(casts.buffer)
  if (casts.state) give(casts.state)
}

/** @internal Gives the casters' buffers (destroyed at once by default). */
export function releaseCasterFeed(feed: CasterFeed | undefined, give: Give = destroyNow) {
  if (!feed) return
  give(feed.list)
  give(feed.pages)
  give(feed.work)
  give(feed.args)
}

/** Gives what the shadows keep of the casters with the session — the placements' words, the shadow
 *  changes with the diff's memory, the casters' list and decoded clusters —, each buffer handed to
 *  `give` (destroyed at once by default: the session's close, after its last submit). */
export function releaseShadowCasters(
  lights: Pick<WebgpuLightState, 'rootWords' | 'casts' | 'casters'>,
  give: Give = destroyNow,
) {
  if (lights.rootWords) give(lights.rootWords)
  lights.rootWords = undefined
  releaseCastDiff(lights.casts, give)
  releaseCastChanges(lights.casts, give)
  lights.casts = undefined
  releaseCasterFeed(lights.casters, give)
  lights.casters = undefined
}
