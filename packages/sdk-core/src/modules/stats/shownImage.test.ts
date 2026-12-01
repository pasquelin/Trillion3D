// The images the stats panel says: the last shown, its interval from the image shown before (the
// withheld ones between summed in), the last drawn while every image is withheld, the GPU timer's
// last sample beside, marked when it is an earlier image's; a held view says none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../contracts/metrics.ts'
import { fileImage, imageFigures, imageRecords } from './shownImage.ts'

const REFRESH = 1000 / 60

/** A frame's metrics: image `frame`, `verdict`, its interval and CPU, `more` beside. */
const metricsOf = (
  frame: number,
  verdict: FrameMetrics['frameVerdict'],
  rafIntervalMs: number | null,
  more: Partial<FrameMetrics> = {},
) =>
  ({
    frame,
    frameVerdict: verdict,
    rafIntervalMs,
    cpuFrameMs: 2,
    displayRefreshMs: REFRESH,
    ...more,
  }) as FrameMetrics

test('each image shown says its own interval, never a mean: 16, 16, 120, 16 ms', () => {
  const records = imageRecords(),
    figures = imageFigures(1000)
  const said = [16, 16, 120, 16].map((ms, i) => {
    assert.equal(fileImage(records, metricsOf(i, 'drawn', ms), i * 100), true)
    const { fps, shownMs, refreshes } = figures.read(records, i * 100, false)
    return [Math.round(fps!), shownMs, refreshes]
  })
  assert.deepEqual(said, [
    [63, 16, 1],
    [63, 16, 1],
    [8, 120, 7],
    [63, 16, 1],
  ])
})

test('an image shown after withheld ones: its interval spans them; all withheld for a window: none', () => {
  const records = imageRecords(),
    figures = imageFigures(1000)
  fileImage(records, metricsOf(0, 'drawn', REFRESH), 0)
  assert.equal(fileImage(records, metricsOf(1, 'withheld', REFRESH), 10), false)
  assert.equal(fileImage(records, metricsOf(2, 'still', REFRESH), 20), false, 'held: no image')
  fileImage(records, metricsOf(3, 'drawn', REFRESH), 30)
  assert.equal(figures.read(records, 30, false).shownMs, 2 * REFRESH)
  fileImage(records, metricsOf(4, 'withheld', 40, { cpuFrameMs: 5 }), 1100)
  const withheld = figures.read(records, 1100, false)
  assert.deepEqual(
    [withheld.withheld, withheld.fps, withheld.frameMs, withheld.cpuMs, withheld.refreshes],
    [true, null, 40, 5, null],
    'the last image drawn said, no rate, no screen',
  )
  assert.equal(withheld.bound, null, 'the display bounds no image withheld')
  const held = figures.read(records, 1100, true)
  assert.deepEqual([held.held, held.fps, held.frameMs, held.bound], [true, null, null, null])
})

test("the GPU is the timer's last sample: this image's, or an earlier one's said as such", () => {
  const records = imageRecords(),
    figures = imageFigures(1000)
  const gpu = (frame: number) => ({
    gpuFrameMs: 9,
    gpuIdleMs: 0.5,
    gpuPassMs: { frame, totalMs: 9, passes: [] },
  })
  fileImage(records, metricsOf(7, 'drawn', REFRESH, gpu(7)), 0)
  let read = figures.read(records, 0, false)
  assert.deepEqual([read.gpuMs, read.gpuIdleMs, read.gpuLast], [9, 0.5, false])
  fileImage(records, metricsOf(8, 'drawn', 3 * REFRESH, { gpuFrameMs: null }), 50)
  read = figures.read(records, 50, false)
  assert.deepEqual([read.gpuMs, read.gpuLast, read.bound], [9, true, 'pacing'])
  fileImage(records, metricsOf(9, 'drawn', null), 60)
  read = figures.read(records, 60, false)
  assert.deepEqual([read.fps, read.shownMs], [null, null], 'an interval unmeasured: none')
})
