import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, MS, sampledImage, timedSession, timer } from './imageTimer.fixture.ts'
import { createTimeline, type ImageSpan } from './timeline.ts'
import { openTime } from '../window.ts'
import { PAUSE_MS } from '../../../frame/refreshClock.ts'

/** A device span from `begin` to `end` ms. */
const span = (begin: number, end: number) => ({
  beginNs: BigInt(begin) * MS,
  endNs: BigInt(end) * MS,
})

test('two neighbouring images publish exactly the device idle between them', async () => {
  const { timing, samples, image } = timer()
  image(1, [[1, 3]])
  await timing.flush()
  // One submission: `hostGapMs` is zero and cannot hold the idle, the new field does.
  image(2, [[5, 9]])
  await timing.flush()
  assert.equal(samples[0].idleBetweenMs, null, 'no image before the first')
  assert.equal(samples[1].idleBetweenMs, 2)
  assert.equal(samples[1].hostGapMs, 0)
  assert.equal(samples[1].frameMs, 4, 'the image itself is untouched')
  timing.dispose()
})

test('the image after a sampled one is read into the second readback, so the pair needs no wait', async () => {
  const { timing, samples, image } = timer(12)
  assert.equal(image(1, [[1, 3]]), true)
  // Image 1's readback is still in flight: image 2, its neighbour, is timed beside it.
  assert.equal(image(2, [[4, 6]]), true)
  assert.equal(timing.stats().pending, 2)
  // Image 3 is neither the cadence's nor a neighbour of one: not sampled.
  assert.equal(image(3, [[7, 8]]), false)
  await timing.flush()
  assert.deepEqual(
    samples.map((sample) => [sample.frame, sample.idleBetweenMs]),
    [
      [1, null],
      [2, 1],
    ],
  )
  assert.equal(timing.stats().maxPending, 2)
  timing.dispose()
})

test('an image whose previous SAMPLED image is not the one before it publishes no idle', async () => {
  // Image 2 ran on the device untimed (a capture, a held frame): the gap from image 1 to image 3
  // holds its work, and is no idle.
  const { timing, samples, image } = timer()
  image(1, [[1, 3]])
  await timing.flush()
  image(3, [[20, 22]])
  await timing.flush()
  assert.equal(samples[1].frame, 3)
  assert.equal(samples[1].idleBetweenMs, null)
  timing.dispose()
})

test('a predecessor not timed whole leaves no end to measure from', () => {
  const timeline = createTimeline()
  // An invalid timestamp resolves no span (`summarizeTimestamps`).
  assert.equal(timeline.read(1, null), null)
  assert.equal(timeline.read(2, span(5, 6)), null)
  assert.equal(timeline.read(3, span(7, 9)), 1)
})

test('a readback landing after a later image leaves nothing and measures nothing', () => {
  const timeline = createTimeline()
  timeline.read(2, span(5, 6))
  assert.equal(timeline.read(1, span(1, 3)), null)
  assert.equal(timeline.read(3, span(8, 9)), 2, 'image 2 is still the end kept')
})

test('a timeline that went backwards, or a pause, publishes no idle; a zero idle is published', () => {
  /** The idle of image 2, `span`, after image 1 ended at 3 ms. */
  const after = (begin: number, end: number) => {
    const timeline = createTimeline()
    timeline.read(1, span(1, 3))
    return timeline.read(2, span(begin, end))
  }
  assert.equal(after(1, 2), null, 'backwards')
  assert.equal(after(3, 4), 0, 'no bubble, measured')
  // The ceiling: the refresh clock's pause, one rule for a gap that is no frame.
  assert.equal(after(3 + PAUSE_MS, 200 + PAUSE_MS), PAUSE_MS)
  assert.equal(after(4 + PAUSE_MS, 200 + PAUSE_MS), null, 'a pause')
})

test('an image the queue took sooner after the one before than that one ran was queued behind it: its gap is the device’s own time, no idle', () => {
  /** Whether image 2, at 4–9 ms, taken `after` ms after image 1 (`first` on the device), was
   *  queued behind it. */
  const queued = (after: number, first: ImageSpan | null = span(1, 3)) => {
    const timeline = createTimeline()
    timeline.read(1, first, 1, 100)
    timeline.read(2, span(4, 9), 2, 100 + after)
    return timeline.chained
  }
  assert.equal(queued(0.5), true, 'taken 0.5 ms after an image of 2: behind it, 1 ms its own')
  assert.equal(queued(2.5), false, 'taken past its end: the gap may be a wait for the CPU')
  assert.equal(queued(Number.NaN), false, 'not known, not read')
  assert.equal(queued(0.5, null), false, 'no end to measure from, no gap')
})

test('an image queued behind the one before carries its gap as `untimedMs`; one taken past its end, none', async () => {
  const { timing, samples, image } = timer()
  // Taken at once one after the other, the first running 2 ms on the device: queued behind it.
  image(1, [[1, 3]], true)
  image(2, [[4, 9]], true)
  await timing.flush()
  assert.deepEqual([samples[1].idleBetweenMs, samples[1].untimedMs], [1, 1])
  // Taken 5 ms after an image that ran 1 ms: the device may have waited for it.
  await new Promise((done) => setTimeout(done, 5))
  image(3, [[10, 11]], true)
  await new Promise((done) => setTimeout(done, 5))
  image(4, [[13, 14]], true)
  await timing.flush()
  assert.deepEqual([samples[3].idleBetweenMs, samples[3].untimedMs], [2, null])
  timing.dispose()
})

// The pace weighs a whole spacing on the device's own time beside an image (`untimedMs`,
// `framePaceLaw.ts` `readBeside`): with a reader of the frame's time open, the work outside the
// images was timed and taken off that gap, and the pace read a device lighter than the one it ran
// on whenever the panel was open.
test('the gap before a chained image keeps the work outside the images, timed or not; a view drawn beside, counted with the image, is left out', async () => {
  /** Image 2 (7–9 ms) queued behind image 1 (1–3 ms), work between them at 4–5 ms told to their
   *  timeline as the work outside the images (`outside`) or a view's image: its idle and own gap. */
  const gap = async (outside: boolean) => {
    const timeline = createTimeline(),
      { timing, samples, image } = timer(1, timeline)
    image(1, [[1, 3]], true)
    timeline.between([span(4, 5)], outside)
    image(2, [[7, 9]], true)
    await timing.flush()
    timing.dispose()
    return [samples[1].idleBetweenMs, samples[1].untimedMs]
  }
  assert.deepEqual(await gap(true), [3, 4], 'the device ran the work outside the images: its own')
  assert.deepEqual(await gap(false), [3, 3], "a view's image: the frame's cost holds it already")
})

test('a device without `timestamp-query` publishes no idle: the metric and the frame time read none, never a 0', async () => {
  const session = timedSession({ supported: false })
  const { rt, time } = session
  const reader = openTime(time)
  // Three images 4 ms apart on the device: timed, the second and the third would each read 4.
  for (let k = 1; k <= 3; k++) frameOf(rt, () => sampledImage(session, 10 * k, 10 * k + 6))
  await reader.flush()
  const { images, gpu } = reader.read()!
  reader.close()
  assert.equal(rt.timing.gpuTiming!.stats().reason, 'timestamp-query-unavailable')
  assert.deepEqual(
    images.map(({ gpuMs }) => gpuMs),
    [null, null],
    'two frames read, the last left for the next read, none timed',
  )
  assert.equal(rt.timing.lastGpuIdleMs, null, 'the metric (`FrameMetrics.gpuIdleMs`): none')
  assert.equal(gpu.idleAtMost, null, 'the frame time (`TimeWindow.gpu.idleAtMost`): none')
})
