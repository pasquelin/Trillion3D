// The interval of the last image shown: its own, never a mean; from the image shown before it, the
// withheld ones between summed in; a held frame files nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../contracts/metrics.ts'
import { fileShown, shownInterval, shownVerdictOf } from './shownImage.ts'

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

test('a paced loop shows each image at its present, not at its drawing: its rate the pace’s', () => {
  const into = shownInterval()
  // Drawn for their slot two refreshes apart (`drawnOwed`), each put on the canvas at the frame
  // after it (`owedShown`); a still frame between them puts the last one on.
  const owed = (ms: number, shown: number | null, verdict: FrameMetrics['frameVerdict']) =>
    ({ ...metricsOf(verdict, ms), owedShown: shown }) as FrameMetrics
  assert.equal(fileShown(into, owed(2 * REFRESH, null, 'drawnOwed')), false, 'not on the canvas')
  assert.equal(fileShown(into, owed(2 * REFRESH, 1, 'drawnOwed')), true, 'the first at its present')
  assert.equal(into.ms, 4 * REFRESH, 'from the start: the first image counts its own and the next')
  assert.equal(fileShown(into, owed(2 * REFRESH, 2, 'drawnOwed')), true)
  assert.equal(into.ms, 2 * REFRESH, 'every image its own interval: 30 images a second')
  assert.equal(fileShown(into, { ...owed(2 * REFRESH, 3, 'still'), frameHeld: true }), true)
  assert.equal(into.ms, 2 * REFRESH, 'a still frame at its present counts its refresh')
})

test('the verdict of the image a frame showed: its own shown with it, or the one put on at its slot', () => {
  assert.equal(shownVerdictOf({ frameVerdict: 'noiseFinal' }), 'noiseFinal')
  assert.equal(shownVerdictOf({ frameVerdict: 'drawnOwed' }), null, 'not on the canvas yet')
  assert.equal(
    shownVerdictOf({ frameVerdict: 'drawnOwed', owedShownVerdict: 'noiseFinal' }),
    'noiseFinal',
    'the one before it went on at this frame',
  )
  assert.equal(shownVerdictOf({ frameVerdict: 'still' }), null)
  assert.equal(
    shownVerdictOf({ frameVerdict: 'drawn', owedShownVerdict: 'noiseFinal' }),
    'noiseFinal',
    'the final image went on, whatever went on after it',
  )
  assert.equal(
    shownVerdictOf({ frameVerdict: 'swapped', owedShownVerdict: 'drawn' }),
    'swapped',
    'else its own shown image, the one on the canvas after it',
  )
})

test('two images drawn for their slot that went on since the frame before share its time', () => {
  const into = shownInterval()
  fileShown(into, { frameVerdict: 'drawnOwed', rafIntervalMs: REFRESH } as FrameMetrics)
  const both = {
    ...metricsOf('drawnOwed', REFRESH),
    owedShown: 2,
    owedShownCount: 2,
  } as FrameMetrics
  assert.equal(fileShown(into, both), true)
  assert.equal(into.ms, REFRESH, 'two images over two refreshes: one each')
})

test("an image put on at its slot and the frame's own shown with it share the frame's time", () => {
  const into = shownInterval()
  fileShown(into, metricsOf('drawnOwed', REFRESH))
  const both = {
    ...metricsOf('drawn', 2 * REFRESH),
    owedShown: 1,
    owedShownCount: 1,
  } as FrameMetrics
  assert.equal(fileShown(into, both), true)
  assert.equal(into.ms, 1.5 * REFRESH, 'three refreshes, two images')
})
