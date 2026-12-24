// What the content churn proof reads of a round beside the device's bytes (`contentChurnPage.ts`): the
// main thread's time — the event loop's active time over the round (`eventLoopUtilization`) and the
// time of each frame the world was asked (`world.render`) —, the device's time of each frame drawn
// (`gpuFrameMs`), the compactions of the session's ranks the round saw (`layout.ranksEpoch`), and the
// roots let go for good the ranks still hold once it ended (`layout.rootsLeft`).
import { performance } from 'node:perf_hooks'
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

/** The value at fraction `q` of `values` sorted (nearest rank). */
const quantile = (values: readonly number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
}

/** What a rule's rounds weigh, the proof's table: the device's peak, its plateau after each
 *  compaction, the compactions per hundred rounds, the main thread's time a round (p50, p95), and
 *  the slowest frame of a round that compacted, on the main thread and on the device, beside the
 *  slowest of the others. */
export function weighed(reads: readonly ({ gpu: number } & RoundTimes)[]) {
  const compacted = reads.filter((read) => read.compactions > 0),
    calm = reads.filter((read) => read.compactions === 0)
  const worst = (list: typeof reads, key: 'worstFrame' | 'worstGpu') =>
    list.reduce((top, read) => Math.max(top, read[key]), 0)
  return {
    rounds: reads.length,
    peak: reads.reduce((top, read) => Math.max(top, read.gpu), 0),
    plateaus: compacted.map((read) => read.gpu),
    compactionsPer100:
      (100 * reads.reduce((sum, read) => sum + read.compactions, 0)) / reads.length,
    activeMs: {
      p50: quantile(
        reads.map((read) => read.active),
        0.5,
      ),
      p95: quantile(
        reads.map((read) => read.active),
        0.95,
      ),
    },
    worstFrameMs: { compacting: worst(compacted, 'worstFrame'), calm: worst(calm, 'worstFrame') },
    worstGpuMs: { compacting: worst(compacted, 'worstGpu'), calm: worst(calm, 'worstGpu') },
  }
}
