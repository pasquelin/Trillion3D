// The History chart's scale stands on most of the seconds shown, never on one spike: its top is a
// high percentile of the figures drawn, at least twice the budget; a spike past it is clipped and
// marked. No two figures of the scale overlap.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { HistoryPoint } from '../../history.ts'
import { chartTop, spacedTicks } from './historyPane.ts'

/** A second of `frameMs`, its GPU and CPU under it. */
const second = (at: number, frameMs: number): HistoryPoint => ({
  at,
  frameMs,
  frameMaxMs: frameMs,
  gpuMs: frameMs * 0.8,
  gpuMaxMs: frameMs * 0.8,
  cpuMs: frameMs * 0.2,
  cpuMaxMs: frameMs * 0.2,
  stutters: 0,
  causes: [],
})

test("one loading spike leaves the chart's top on the seconds around it", () => {
  const points = Array.from({ length: 60 }, (_, i) => second(i * 1000, i === 3 ? 250 : 42))
  const top = chartTop(points, 16.67)
  assert.ok(top < 50, `the top stands on the 42 ms seconds (${top})`)
  assert.ok(top >= 42, 'every usual second fits under it')
})

test("the chart's top is at least twice the budget, a tenth above", () => {
  const points = Array.from({ length: 30 }, (_, i) => second(i * 1000, 4))
  assert.equal(chartTop(points, 8.33), 8.33 * 2 * 1.1)
  assert.equal(chartTop([], 16.67), 16.67 * 2 * 1.1, 'nothing kept: the budget alone')
})

test('a figure of the scale too near one already written is left out', () => {
  // 16.65 ms and 8.33 ms on a chart whose top is 250 ms, 170 px tall: 6 px apart.
  const y = (ms: number) => 170 - (ms / 250) * 170
  assert.deepEqual(spacedTicks([8.33, 16.65, 250], y, 12), [8.33, 250])
  assert.deepEqual(
    spacedTicks([16.67, 33.33, 34], (ms) => 600 - ms * 10, 12),
    [16.67, 33.33],
  )
})
