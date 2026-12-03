// The History chart under the pointer: a drag that leaves the chart is dropped and no longer drawn;
// what the pointer has the chart read and draw is the panel's own time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { opening } from '../../stats.fixture.ts'
import { mounted } from '../mounted.fixture.ts'

/** The span a drag covers, as the chart paints it. */
const DRAG_COLOUR = 'rgba(96,165,250,.18)'

/** A pen that records the colours of the rectangles it fills, every other stroke a no-op. */
function recordingPen(filled: string[]) {
  const state: Record<string | symbol, unknown> = {}
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key]
      if (key === 'measureText') return () => ({ width: 10 })
      if (key === 'fillRect') return () => void filled.push(String(target.fillStyle))
      return () => {}
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
  })
}

test("a drag that leaves the chart is dropped and drawn no more; the pointer counts as the panel's own time", async (t) => {
  const panel = mounted(t, false)
  panel.tab('History').dispatch('click')
  await opening()
  for (let k = 0; k < 6; k++) panel.tick(250)
  const [chart] = panel.byClass('t3x-chart')
  const filled: string[] = []
  const pen = recordingPen(filled)
  chart.getContext = () => pen as never
  const spans = () => panel.instruments!.report.asked.panel!.n
  const before = spans()
  chart.dispatch('pointerdown', { offsetX: 100 })
  chart.dispatch('pointermove', { offsetX: 300 })
  assert.ok(filled.includes(DRAG_COLOUR), 'the span dragged drawn')
  filled.length = 0
  chart.dispatch('pointerleave')
  assert.ok(filled.length > 0 && !filled.includes(DRAG_COLOUR), 'drawn again without it')
  panel.tick(250)
  assert.equal(spans(), before + 3, "the chart's three handlers timed with the tick's")
  panel.stop()
})
