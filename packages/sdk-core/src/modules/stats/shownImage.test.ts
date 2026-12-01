// The interval of the last image shown: its own, never a mean; from the image shown before it, the
// withheld ones between summed in; a held frame files nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../contracts/metrics.ts'
import { fileShown, shownInterval } from './shownImage.ts'

const REFRESH = 1000 / 60

/** A frame's metrics: its verdict and interval. */
const metricsOf = (verdict: FrameMetrics['frameVerdict'], rafIntervalMs: number | null) =>
  ({ frameVerdict: verdict, rafIntervalMs }) as FrameMetrics

test('each image shown files its own interval, never a mean: 16, 16, 120, 16 ms', () => {
  const into = shownInterval()
  const filed = [16, 16, 120, 16].map((ms) => [fileShown(into, metricsOf('drawn', ms)), into.ms])
  assert.deepEqual(filed, [
    [true, 16],
    [true, 16],
    [true, 120],
    [true, 16],
  ])
})

test('an image shown after withheld ones spans them; a held frame files nothing', () => {
  const into = shownInterval()
  fileShown(into, metricsOf('drawn', REFRESH))
  assert.equal(fileShown(into, metricsOf('withheld', REFRESH)), false)
  assert.equal(fileShown(into, metricsOf('still', 500)), false, 'held: no image')
  assert.equal(into.ms, REFRESH, 'the last image shown stands')
  fileShown(into, metricsOf('drawn', REFRESH))
  assert.equal(into.ms, 2 * REFRESH)
})

test('an interval unmeasured leaves the image shown none, the next its own', () => {
  const into = shownInterval()
  fileShown(into, metricsOf('withheld', null))
  fileShown(into, metricsOf('drawn', REFRESH))
  assert.equal(into.ms, null)
  fileShown(into, metricsOf(undefined, 20))
  assert.equal(into.ms, 20, 'an engine that does not hold its frames shows every image')
})
