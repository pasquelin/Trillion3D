import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { createRings } from '../../../../../math/src/sequence/rings.ts'
import { STATS_PERIOD_MS, type PanelCost, type StatsAsk } from '../collect.ts'
import { WINDOW_MS } from '../frameSeries.ts'
import type { PanelParts, PanelState } from './build.ts'
import type { sparkline } from './spark.ts'
import type { ImageStrip } from './strip.ts'
import { cpuNow, msSince } from '../../../diagnostic/time/stopwatch.ts'

/** What the panel's clock reads and drives. */
export interface ClockContext {
  parts: PanelParts
  state: PanelState
  /** The report as the panel shows it now (full unless folded with the details window closed). */
  read: () => StatsReport | null
  render: (report: StatsReport) => void
  /** Writes the rate of the image just shown (`createRenderer`'s `image`). */
  image: () => void
  spark: ReturnType<typeof sparkline>
  /** The image strip, pushed with the sparkline: one slot a point. */
  strip: ImageStrip
  place: () => void
  /** What the viewer asked: the display paused, and where the panel's own time is kept. */
  ask: StatsAsk
  /** The panel's own time (`costMeter`): each tick's added, and the spans it timed between. */
  meter: PanelMeter
}

/** The ticks a second holds at most, with room: four a second. */
const TICKS_KEPT = 16

/** The panel's own main-thread time over the last second: `add` a tick's, the reads and draws
 *  `timed` between two ticks counted in the next — every handler of the panel's viewer, its details
 *  window's too —; `perSecond` their sum, ms, and the spans timed (`PanelCost`, one object
 *  rewritten). Three rings made once: nothing allocated a tick. */
export function costMeter() {
  const rings = createRings(3, TICKS_KEPT)
  const cost: PanelCost = { ms: 0, n: 0 }
  let betweenMs = 0,
    between = 0
  return {
    add(at: number, ms: number) {
      rings.push(0, at)
      rings.push(1, ms + betweenMs)
      rings.push(2, 1 + between)
      betweenMs = between = 0
    },
    /** `work`, its time counted in the next tick's. */
    timed<A extends unknown[], R>(work: (...args: A) => R) {
      return (...args: A) => {
        const begun = cpuNow()
        try {
          return work(...args)
        } finally {
          betweenMs += msSince(begun)
          between++
        }
      }
    },
    perSecond(now: number) {
      const at = rings.values(0),
        ms = rings.values(1),
        spans = rings.values(2)
      cost.ms = cost.n = 0
      for (let i = 0; i < at.length; i++) {
        if (at[i] <= now - WINDOW_MS) continue
        cost.ms += ms[i]
        cost.n += spans[i]
      }
      return cost
    },
  }
}

/** The panel's own time (`costMeter`). */
type PanelMeter = ReturnType<typeof costMeter>

/** `work` with its time counted as the panel's own (`PanelMeter.timed`). */
export type Timed = PanelMeter['timed']

/** A tick, or a read or draw between ticks, that threw: its message kept for the controls' line,
 *  the error said on the console once a message; the clock ticks on, the handler returns. */
function noteFault(state: PanelState, said: Set<string>, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (!said.has(message)) console.error('The stats panel did not read or draw', error)
  said.add(message)
  state.fault = message
}

/** What runs a read or draw of the panel's with its fault kept (`noteFault`), never thrown: each
 *  message said once for every tick and handler it guards. */
function faultKeeper(state: PanelState) {
  const said = new Set<string>()
  return <A extends unknown[]>(work: (...args: A) => void) =>
    (...args: A) => {
      try {
        work(...args)
      } catch (error) {
        noteFault(state, said, error)
      }
    }
}

/**
 * The panel's timer: a tick reads the latest report, pushes one point of it to the sparkline and the
 * strip (one a tick, never one a report: a reread between two ticks takes no point) and draws it,
 * only while the panel is on a visible page; folded, a tick writes the header alone; paused, it
 * reads (its readers stay open) and draws nothing. Between ticks, `shown` writes the header's rate
 * as each image is shown (`ClockContext.image`). The panel's own time is kept (`StatsAsk.panel`):
 * each tick's, and what the panel reads and draws between ticks — each image's rate, and for its
 * viewer —, each such handler wrapped by `meter.timed`;
 * a fault of either is kept alike (`noteFault`, `guarded`), never thrown to the page. `sync` starts
 * or stops the timer by the page's visibility; `stop` clears it.
 */
export function startClock(context: ClockContext) {
  const { parts, state, read, render, spark, strip, place, ask, meter } = context
  const { area, panel } = parts
  const guarded = faultKeeper(state)
  const image = meter.timed(guarded(context.image))
  let pushed: StatsReport | null = null
  const draw = guarded(() => {
    const report = read()
    if (!report || ask.paused) return
    // A point a tick, on the clock's time, whatever was read between two ticks: a report a reread
    // built since the last tick (the collector hands it again while it is fresh) is pushed now,
    // once; a tick that comes early after a late one, and gets the report the last pushed, pushes
    // none (its images would read as none drawn). A held or earlier image's GPU time is not this
    // report's: the sparkline gets a gap.
    if (report !== pushed) {
      spark.push(report.summary.cpuMs, report.summary.gpuNowMs)
      strip.push(report.strip)
      pushed = report
    }
    state.latest = report
    const first = panel.hasAttribute('data-empty')
    render(report)
    if (first) place()
  })
  // The frame is out of the page or under a closed ancestor: nothing to read or draw. The panel
  // itself starts empty (not displayed), so only its frame says whether the page shows it.
  const unseen = () => !area.isConnected || state.frameWidth <= 0 || state.frameHeight <= 0
  const tick = () => {
    if (unseen()) return
    const begun = cpuNow()
    draw()
    const now = cpuNow()
    meter.add(begun, now - begun)
    ask.panel = meter.perSecond(now)
  }
  let timer: ReturnType<typeof setInterval> | undefined
  const sync = () => {
    const running = !globalThis.document?.hidden
    if (running && timer === undefined) {
      tick()
      timer = setInterval(tick, STATS_PERIOD_MS)
    } else if (!running && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
  globalThis.document?.addEventListener('visibilitychange', sync)
  return {
    sync,
    /** An image of the world read was shown: its rate written at once (`ClockContext.image`), its
     *  time the panel's own, while the clock runs on a page that shows the panel, once it drew a
     *  report, the display not paused; else nothing but these tests. */
    shown() {
      if (timer === undefined || ask.paused || !state.latest || unseen()) return
      image()
    },
    /** `work`, its fault kept as a tick's (`faultKeeper`): a read or draw the viewer asks between
     *  ticks throws to no handler. */
    guarded,
    stop() {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
      globalThis.document?.removeEventListener('visibilitychange', sync)
    },
  }
}
