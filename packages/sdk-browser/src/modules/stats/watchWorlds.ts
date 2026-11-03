import type { StatsWorldFigures } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsSource } from './collect.ts'
import { frameSeries } from './frameSeries.ts'
import { seriesViewsGpuMs } from './frameViews.ts'
import { unprofiledOnFrame } from './profile.ts'
import { timeReader } from './timeReader.ts'

/** One other world watched lightly: its frame time instrument (`timeReader`) and the views its
 *  frames drew (`frameSeries`). */
function watchWorld(world: StatsSource) {
  const series = frameSeries(),
    time = timeReader(world)
  const unhook = unprofiledOnFrame(world)(({ metrics }) => series.push(metrics, performance.now()))
  return {
    stop() {
      unhook()
      time.stop()
    },
    figures(now: number): StatsWorldFigures {
      series.trim(now)
      time.keepOpen(now)
      time.read(now)
      const window = time.time()
      return {
        fps: window?.frame.rate ?? null,
        gpuMs: time.gpu()?.frame?.mean ?? null,
        viewsGpuMs: seriesViewsGpuMs(series.views, time.gpu()?.views),
        cpuMs: window?.frame.cpuMs?.mean ?? null,
      }
    },
  }
}

/**
 * The page's other worlds than `main`, each watched lightly, only while someone reads: each `read`
 * brings the watches in line with `worlds()` (a world made since is watched, one gone is let go)
 * and hands back every other world's figures of the last second, in the list's order. `stop` lets
 * them all go; a later `read` watches again, so a panel that is folded or hidden costs the other
 * worlds nothing.
 */
export function watchWorlds(main: StatsSource, worlds: () => readonly StatsSource[]) {
  const watched = new Map<StatsSource, ReturnType<typeof watchWorld>>()
  const stop = () => {
    for (const watch of watched.values()) watch.stop()
    watched.clear()
  }
  return {
    read(now: number): StatsWorldFigures[] {
      const live = worlds().filter((world) => world !== main)
      for (const [world, watch] of watched)
        if (!live.includes(world)) {
          watch.stop()
          watched.delete(world)
        }
      for (const world of live) if (!watched.has(world)) watched.set(world, watchWorld(world))
      return live.map((world) => watched.get(world)!.figures(now))
    },
    stop,
  }
}
