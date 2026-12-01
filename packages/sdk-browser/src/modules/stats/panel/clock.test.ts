// The panel's clock: one point a tick on the sparkline and the image strip, on the clock's time,
// whatever a viewer's reread (a tab chosen, a control, the strip pointed at) read between two ticks.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsAsk } from '../collect.ts'
import type { PanelParts, PanelState } from './build.ts'
import { costMeter, startClock } from './clock.ts'
import type { sparkline } from './spark.ts'
import type { ImageStrip } from './strip.ts'

type Spark = ReturnType<typeof sparkline>

/** A report the collector builds, its CPU time `cpuMs`. */
const report = (cpuMs: number) =>
  ({ summary: { cpuMs, gpuNowMs: null }, strip: null }) as unknown as StatsReport

test('a tick pushes one point whatever a reread read between two ticks: none lost, none doubled', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let built = report(1)
  const state = { frameWidth: 640, frameHeight: 360, latest: null } as PanelState
  const pushed: (number | null)[] = []
  let slots = 0
  const clock = startClock({
    parts: {
      area: { isConnected: true },
      panel: { hasAttribute: () => false },
    } as unknown as PanelParts,
    state,
    read: () => built,
    render: () => {},
    image: () => {},
    spark: { push: (cpuMs: number | null) => void pushed.push(cpuMs) } as unknown as Spark,
    strip: { push: () => void slots++ } as unknown as ImageStrip,
    place: () => {},
    ask: { paused: false } as StatsAsk,
    meter: costMeter(),
  })
  clock.sync()
  // A reread between two ticks: the collector built a report the next tick is handed again.
  built = report(2)
  state.latest = built
  t.mock.timers.tick(250)
  // An early tick after a late one is handed the report the last tick pushed: no point, so no
  // slot reads as a quarter second with no image.
  t.mock.timers.tick(250)
  built = report(3)
  t.mock.timers.tick(250)
  assert.deepEqual(
    pushed,
    [1, 2, 3],
    'a point each report a tick reads, the reread one at its tick',
  )
  assert.equal(slots, 3, 'a strip slot each point')
  clock.stop()
})
