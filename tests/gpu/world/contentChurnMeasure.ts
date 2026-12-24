// What the content churn proof reads of a round beside the device's bytes (`contentChurnPage.ts`): the
// main thread's time — the event loop's active time over the round (`eventLoopUtilization`) and the
// time of each frame the world was asked (`world.render`) —, the device's time of each frame drawn
// (`gpuFrameMs`), the compactions of the session's ranks the round saw (`layout.ranksEpoch`), and the
// roots let go for good the ranks still hold once it ended (`layout.rootsLeft`).
import { performance } from 'node:perf_hooks'
import { mean, spread } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'

/** A round's times: the main thread's active time (ms), the slowest frame it asked on the main
 *  thread and on the device (ms), the compactions it saw, and the roots let go the ranks still hold. */
export type RoundTimes = {
  active: number
  worstFrame: number
  worstGpu: number
  compactions: number
  left: number
}

type Renders = { render(): unknown }

/** Times the rounds of `world`, its runtime `runtime`: `round()` closes the round begun at the last
 *  call (at the first, at the timer's making) and returns its times; `release()` gives the world its
 *  own `render` back. */
export function roundTimer(world: Renders, runtime: () => WebgpuPagesRuntime | undefined) {
  const render = world.render.bind(world)
  let worstFrame = 0,
    worstGpu = 0
  world.render = () => {
    const start = performance.now()
    const drawn = render()
    worstFrame = Math.max(worstFrame, performance.now() - start)
    worstGpu = Math.max(worstGpu, lastFrameOf(world)?.gpuFrameMs ?? 0)
    return drawn
  }
  const epoch = () => runtime()?.layout.ranksEpoch ?? 0
  let loop = performance.eventLoopUtilization(),
    at = epoch()
  return {
    round(): RoundTimes {
      const used = performance.eventLoopUtilization(loop)
      const compactions = epoch() - at,
        left = runtime()?.layout.rootsLeft ?? 0
      const times = { active: used.active, worstFrame, worstGpu, compactions, left }
      loop = performance.eventLoopUtilization()
      at = epoch()
      worstFrame = worstGpu = 0
      return times
    },
    release: () => void (world.render = render),
  }
}

/** What a rule's rounds weigh, the proof's table: the device's peak, its plateau after each
 *  compaction, the compactions per hundred rounds, the main thread's time a round (p50, p95), and
 *  the slowest frame of a round that compacted, on the main thread and on the device, beside the
 *  slowest of the others. */
export function weighed(reads: readonly ({ gpu: number } & RoundTimes)[]) {
  const compacted = reads.filter((read) => read.compactions > 0),
    calm = reads.filter((read) => read.compactions === 0)
  const worst = (list: typeof reads, key: 'worstFrame' | 'worstGpu') =>
    Math.max(0, maxOf(list.map((read) => read[key])))
  return {
    rounds: reads.length,
    peak: maxOf(reads.map((read) => read.gpu)),
    plateaus: compacted.map((read) => read.gpu),
    compactionsPer100: 100 * mean(reads.map((read) => read.compactions)),
    activeMs: spread(reads.map((read) => read.active)),
    worstFrameMs: { compacting: worst(compacted, 'worstFrame'), calm: worst(calm, 'worstFrame') },
    worstGpuMs: { compacting: worst(compacted, 'worstGpu'), calm: worst(calm, 'worstGpu') },
  }
}
