// Bounds the host samples after the render belong to the image that just drew: the profile row is
// therefore ranked only at the end of the image, and only if it was filled, then filed with its
// frame into the world's record of the frame's time, the one ring every bound window reads, each
// window its own session's rows, the profile's the rows filed for it alone; closed, one test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuTimingState } from '../backend/state/timing.ts'
import { CPU_STEP } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { endCpuFrame, fileFrameTimeOf, hostCpuStep } from './cpuSteps.ts'
import { createTimeRecord } from '../../diagnostic/time/record.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { setDebugMode } from '../../session/host/debugMode.ts'
import { backendTiming } from '../backend/backendApi.ts'
import { frameOf, timedSession } from '../../diagnostic/time/gpu/imageTimer.fixture.ts'
import { openTime } from '../../diagnostic/time/window.ts'
import { createCadenceTally } from '../loop/cadenceTally.ts'
import { createFramePace } from '../framePace.ts'

/** What image close and the frame's row read, and nothing else: a profile, a flag, an image
 *  number, the main view's clock, its cadence totals and pace, the world's record of the frame's
 *  time (`time`, its own by default). */
function banc(time = createTimeRecord()) {
  const timing = createWebgpuTimingState(undefined, undefined, time)
  const scale = { tally: createCadenceTally(), pace: createFramePace() }
  const rt = {
    timing,
    run: { frame: 7, frameVerdict: 'drawn' },
    diag: { traceEnabled: false },
    views: { main: { scale } },
    context: { time },
  } as unknown as WebgpuPagesRuntime
  return { rt, timing, time }
}

/** The image closes, then its frame files its row. */
function close(rt: WebgpuPagesRuntime) {
  endCpuFrame(rt)
  fileFrameTimeOf(rt, 5)
}

test('the four host bounds each have their place in the profile row', () => {
  const { rt, timing } = banc()
  hostCpuStep(rt, 'arrivalsMs', 0.5)
  hostCpuStep(rt, 'pendingMs', 1.25)
  hostCpuStep(rt, 'retainMs', 0.75)
  hostCpuStep(rt, 'submitMs', 2)
  const row = timing.profiler.row
  assert.equal(row[CPU_STEP.arrivalsMs], 0.5)
  assert.equal(row[CPU_STEP.pendingMs], 1.25)
  assert.equal(row[CPU_STEP.retainMs], 0.75)
  assert.equal(row[CPU_STEP.submitMs], 2)
  assert.equal(
    new Set([
      CPU_STEP.arrivalsMs,
      CPU_STEP.pendingMs,
      CPU_STEP.retainMs,
      CPU_STEP.submitMs,
      CPU_STEP.worldMs,
      CPU_STEP.blendWorldMs,
      CPU_STEP.totalMs,
    ]).size,
    7,
    "no bound writes over another's slot",
  )
})

test('an image that has not filled its row deposits nothing, a filled image deposits it once', (t) => {
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  const { rt, timing } = banc()
  hostCpuStep(rt, 'pendingMs', 1.25)
  close(rt)
  assert.equal(
    timing.publishedSteps.read(),
    null,
    'an image that has not filled its row files none',
  )

  timing.profiler.row[CPU_STEP.worldMs] = 0.5
  timing.profiler.row[CPU_STEP.totalMs] = 4
  timing.rowFilled = true
  close(rt)
  close(rt)
  const resume = timing.publishedSteps.read()
  assert.equal(resume?.frames, 1, 'the row is filed once, not twice')
  assert.equal(resume?.steps.pendingMs?.p50, 1.25, 'the host bound is in the image')
  assert.equal(resume?.steps.worldMs?.p50, 0.5)
  assert.equal(resume?.worst[0].frame, 7)
})

test('the host window keeps every filed row until it is read, whatever the publish cadence forgot', (t) => {
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  const { rt, timing } = banc()
  for (const total of [4, 2]) {
    timing.profiler.row[CPU_STEP.totalMs] = total
    timing.rowFilled = true
    close(rt)
  }
  assert.equal(timing.publishedSteps.read()?.frames, 2, 'the publish window reads and forgets')
  assert.equal(timing.hostSteps.read()?.frames, 2, 'the host window still holds both images')
  assert.equal(timing.hostSteps.read(), null, 'read once, then forgotten')
})

test('outside debug mode, no one profiles: a filled image files no row and its next row is free', () => {
  const { rt, timing, time } = banc()
  timing.profiler.row[CPU_STEP.totalMs] = 4
  timing.rowFilled = true
  close(rt)
  assert.equal(timing.rowFilled, false, 'the image is closed')
  assert.deepEqual([time.frames.filed, time.frames.rows], [0, null], 'no row filed, none made')
  assert.equal(timing.publishedSteps.read(), null)
  assert.equal(timing.hostSteps.read(), null)
})

/** Image `frame` of `rt` closes with its bound row filled, its total `ms`. */
function filled(rt: WebgpuPagesRuntime, frame: number, ms: number) {
  rt.run.frame = frame
  rt.timing.profiler.row[CPU_STEP.totalMs] = ms
  rt.timing.rowFilled = true
  close(rt)
}

test('two sessions filing one record: each one reads its own bound rows alone', (t) => {
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  const one = banc(),
    two = banc(one.time)
  one.timing.timeSession = 1
  two.timing.timeSession = 2
  const reader = backendTiming(one.rt).openCpuSteps()
  filled(one.rt, 1, 4)
  filled(two.rt, 1, 9)
  filled(one.rt, 2, 5)
  assert.deepEqual(
    [one.timing.hostSteps.read()?.frames, one.timing.publishedSteps.read()?.steps.totalMs?.max],
    [2, 5],
  )
  assert.equal(two.timing.hostSteps.read()?.frames, 1)
  assert.equal(reader.read()?.steps.totalMs?.max, 5, "the reader's window, its session's")
  reader.close()
})

test("a reader's rows enter no window of the profile (`world.cpuSteps`), nor its slowest images", (t) => {
  const { rt, timing } = banc()
  timing.timeSession = 1
  const reader = backendTiming(rt).openCpuSteps()
  filled(rt, 7, 40) // filed for the reader alone
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  filled(rt, 8, 4)
  const host = timing.hostSteps.read()!
  assert.deepEqual([host.frames, host.worst.map(({ frame }) => frame)], [1, [8]])
  assert.equal(reader.read()?.frames, 2, 'the reader reads both')
  reader.close()
})

test("debug mode on, a reader of the frame's time closed: the profile's windows keep the rows they have not taken", (t) => {
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  const { rt } = timedSession()
  const { timing } = rt,
    reader = openTime(rt.context.time!)
  for (const total of [4, 6]) {
    timing.profiler.row[CPU_STEP.totalMs] = total
    timing.rowFilled = true
    frameOf(rt)
  }
  reader.close()
  assert.equal(timing.hostSteps.read()?.frames, 2, 'the rows debug mode filed, kept')
})

test("closed, a frame's row tests one integer: nothing else of the session is read", () => {
  const { rt } = banc()
  endCpuFrame(rt)
  const read: PropertyKey[] = []
  const counted = <T extends object>(target: T, kept: PropertyKey) =>
    new Proxy(target, {
      get: (of, key) => (key !== kept && read.push(key), Reflect.get(of, key)),
    })
  const closed = counted({ ...rt, timing: counted(rt.timing, 'fileRows') }, 'timing')
  fileFrameTimeOf(closed, 5)
  assert.deepEqual(read, [])
})
