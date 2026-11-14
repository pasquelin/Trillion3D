// A reader's window of the loop's cadence (`window.ts` `cadenceOf`): the loop's running totals read
// as differences over the window's frames, so a window holds its own frames' ticks and nothing
// before them; the drawn frames; the pace as its last frame filed it, and why it shows no image a
// refresh sooner, read by its own law; the window's bound from what was counted where neither
// processor holds the frame; the device's answers, and how late they came after their image's GPU
// work where the image began on an idle device; none across two sessions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, mainSample, timedSession } from './gpu/imageTimer.fixture.ts'
import { createTimeRecord } from './record.ts'
import { fileGpuSample, joinAnswer } from './filing.ts'
import { openTime } from './window.ts'
import { CADENCE } from '../../frame/loop/cadenceTally.ts'

test("a window reads the loop's totals gained over its own frames, and the pace its last frame filed", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  const { tally, pace } = rt.views.main.scale
  // What the loop counted before the window's frames is no window's.
  tally[CADENCE.ticks] = 40
  tally[CADENCE.paceTicks] = 11
  frameOf(rt)
  tally[CADENCE.ticks] += 3
  tally[CADENCE.paceTicks] += 2
  frameOf(rt)
  tally[CADENCE.ticks] += 3
  tally[CADENCE.paceTicks] += 1
  tally[CADENCE.drainTicks] += 1
  tally[CADENCE.missedTicks] += 1
  tally[CADENCE.heldSubmits] += 1
  tally[CADENCE.heldSubmitMs] += 4
  tally[CADENCE.heldSubmitsTimed] += 1
  // The ragdoll page's pace: three refreshes an image, its GPU read 14.9 ms and 19.6 ms high.
  pace.spacing = 3
  Object.assign(pace.reading, { gpuMean: 14.9, gpu: 19.6, cpuMean: 2.4, cpu: 3, work: 14.9 })
  frameOf(rt)
  frameOf(rt) // the frame read waits for the next: its interval is that frame's
  const { cadence, frame } = reader.read()!
  reader.close()
  const { pace: paced, ...counted } = cadence!
  assert.deepEqual(counted, {
    ticks: 6,
    missed: 1,
    drawn: 3,
    leftOut: { drain: 1, saturated: 0, pace: 3, cap: 0, measuring: 0 },
    heldSubmits: 1,
    heldSubmitMs: 4,
    answerMs: null,
    answerLateMs: null,
    untimedMs: null,
  })
  assert.deepEqual(
    [paced!.spacing, paced!.spacingLow, paced!.spacingHigh, paced!.delay, paced!.lateShare],
    [3, 1, 3, 3, null],
  )
  assert.deepEqual([paced!.slotted, paced!.alone, paced!.reading.gpu], [true, true, 19.6])
  assert.deepEqual(
    [paced!.refusal!.rule, paced!.refusal!.refreshes, paced!.refusal!.frames],
    ['chained', 2, 1],
    'the GPU read high in a row refuses an image every two refreshes',
  )
  // Two refreshes a frame, CPU 2.45 ms, the GPU untimed: what the loop counted holds the frame.
  assert.deepEqual([frame.refreshes, frame.bound], [2, 'pace'])
})

test("the device's answers, and how late they came after their image's GPU work where it began on an idle device", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time),
    session = rt.timing.timeSession
  frameOf(rt)
  // Its image ran 14.9 ms, begun 0.4 ms after the image before ended; answered 17.5 ms after its
  // submit: 2.6 ms after its work at most.
  joinAnswer(time, session, rt.timing.round, 17.5)
  fileGpuSample(time, session, 0, { ...mainSample(1, 14.9), round: rt.timing.round })
  frameOf(rt)
  // Begun behind the image before: its answer waited for that work too, no lateness of its own.
  joinAnswer(time, session, rt.timing.round, 16)
  fileGpuSample(time, session, 0, {
    ...mainSample(2, 15),
    round: rt.timing.round,
    idleBetweenMs: 0,
  })
  frameOf(rt)
  const { cadence } = reader.read()!
  reader.close()
  assert.deepEqual([cadence!.answerMs!.n, cadence!.answerMs!.mean], [2, 16.75])
  assert.deepEqual([cadence!.answerLateMs!.n, cadence!.answerLateMs!.mean.toFixed(2)], [1, '2.60'])
})

test("the device's own time before the images queued behind the one before, and the pace's reading of it", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time),
    session = rt.timing.timeSession
  frameOf(rt)
  // Queued behind the image before: 0.5 ms of the device's own between them.
  const round = () => rt.timing.round
  fileGpuSample(time, session, 0, { ...mainSample(1, 15), round: round(), untimedMs: 0.5 })
  rt.views.main.scale.pace.reading.untimed = 0.6
  frameOf(rt)
  // Begun on a device that may have waited for it: no such time.
  fileGpuSample(time, session, 0, { ...mainSample(2, 15), round: round(), untimedMs: null })
  frameOf(rt)
  const { cadence } = reader.read()!
  reader.close()
  assert.deepEqual([cadence!.untimedMs!.n, cadence!.untimedMs!.mean], [1, 0.5])
  assert.equal(cadence!.pace!.reading.untimed, 0.6, 'what the law weighs a whole spacing on')
})

test('a window holds the frame time the loop aimed at as its last frame filed it, the refresh beside it', () => {
  const { rt, time } = timedSession()
  const reader = openTime(time),
    scale = rt.views.main.scale as unknown as { budgetMs: number | null; refreshMs: number }
  scale.budgetMs = null
  frameOf(rt)
  // The render scale aims at four refreshes of 120 Hz: 30 images a second.
  scale.budgetMs = 4 * scale.refreshMs
  frameOf(rt)
  frameOf(rt)
  const window = reader.read()!
  reader.close()
  assert.deepEqual([window.budgetMs, window.refreshMs], [4 * scale.refreshMs, scale.refreshMs])
})

test('a window across two sessions counts nothing: their totals are two loops', () => {
  const time = createTimeRecord()
  const a = timedSession({ time }),
    b = timedSession({ time })
  const reader = openTime(time)
  frameOf(a.rt)
  frameOf(b.rt)
  frameOf(a.rt)
  frameOf(b.rt)
  const window = reader.read()!
  reader.close()
  assert.ok(window.images.length >= 2, 'frames of both sessions read')
  assert.equal(window.cadence, null)
})
