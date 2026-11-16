// What the shadows keep of the casters with the session, let go: the placements' words, the shadow
// changes with the diff's memory and its buffers on their device (`castDiff.ts`), the casters' list
// and decoded clusters (`casterFeed.ts`) — what the session's close calls (`frame/io/metrics.ts`).
// No pass.
import type { WebgpuLightState } from '../../../frame/backend/state/lights.ts'
import type { CastChanges } from './castChanges.ts'
import type { CastDiffGpu } from './castDiff.ts'
import type { CasterFeed } from './casterFeed.ts'

export const gpus = new WeakMap<CastChanges, CastDiffGpu>()

/** Frees what the diff of `casts` holds on its device, with the session. */
export function releaseCastDiff(casts: CastChanges | undefined) {
  const gpu = casts && gpus.get(casts)
  if (!casts || !gpu) return
  destroyCastDiffGpu(gpu)
  gpus.delete(casts)
}

/** The buffers the diff made on its device. */
export function destroyCastDiffGpu(gpu: CastDiffGpu) {
  for (const buffer of [gpu.params, gpu.arrivals, gpu.walk.buffer, gpu.ranks]) buffer?.destroy()
}

/** Releases what the list and the memory hold, with the session. */
export function releaseCastChanges(casts: CastChanges | undefined) {
  casts?.buffer.destroy()
  casts?.state?.destroy()
}

/** Frees the casters' buffers. */
export function releaseCasterFeed(feed: CasterFeed | undefined) {
  if (!feed) return
  for (const buffer of [feed.list, feed.pages, feed.work, feed.args]) buffer.destroy()
}

/** Frees what the shadows keep of the casters with the session: the placements' words, the shadow
 *  changes with the diff's memory, the casters' list and decoded clusters. */
export function releaseShadowCasters(
  lights: Pick<WebgpuLightState, 'rootWords' | 'casts' | 'casters'>,
) {
  lights.rootWords?.destroy()
  lights.rootWords = undefined
  releaseCastDiff(lights.casts)
  releaseCastChanges(lights.casts)
  lights.casts = undefined
  releaseCasterFeed(lights.casters)
  lights.casters = undefined
}
