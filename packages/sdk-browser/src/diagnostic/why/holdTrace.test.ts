// What the hold's traces say past the record of why each image was drawn (`holdTrace.ts`): every
// work unsettled, every term, the compiles, the temporal pass and the witness of a drawn frame; the
// wait before targets the device refused are asked again, traced and recorded. The real bricks:
// `holdWebgpuFrame` on a settled runtime, its traces on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { establishedRt, settledRt, temporalRt } from '../../frame/loop/hold.fixture.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { holdWebgpuFrame } from '../../frame/loop/hold.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { taaForgettingImages, taaHistoryImages } from '../../post/taa/landing.ts'
import { openWhy } from './window.ts'

installGpuGlobals()

/** Turns `rt`'s traces on: each trace's details, built, by its phase. */
function traced(rt: ReturnType<typeof settledRt>) {
  const traces: Record<string, Record<string, unknown>> = {}
  Object.assign(rt.diag, {
    traceEnabled: true,
    traceDiagnostic: (phase: string, _message: string, details: () => Record<string, unknown>) =>
      void (traces[phase] = details()),
  })
  return traces
}

test('a drawn frame’s trace names every work unsettled, every term, the compiles, the temporal pass and the witness', () => {
  const { rt, device } = establishedRt()
  const traces = traced(rt)
  Object.assign(rt.run, {
    gpuMetricsReady: false,
    overBudget: true,
    diagnostic: 'frame-difference',
  })
  assert.equal(holdWebgpuFrame(rt, device), false)
  const { because, reasons, everyImage, compiling, taaRuns, stable, sameRevisions } =
    traces['frame-drawn']
  assert.deepEqual(
    [because, reasons, everyImage, compiling, taaRuns, stable, sameRevisions],
    [
      'metricsPending',
      ['metricsPending', 'overBudget'],
      ['frameDifference'],
      false,
      false,
      true,
      true,
    ],
  )
})

test('a frame held on targets refused says, traced and recorded, the whole milliseconds before they are asked again', () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  const traces = traced(rt)
  ;(rt.gpu as { targetGrant?: unknown }).targetGrant = { mode: 'held' }
  const why = openWhy(rt.run.gate.why!)
  /** The wait the last frame held on an answer traced. */
  const tracedRetry = () => traces['frame-held-on-answer'].retryInMs as number | null
  holdWebgpuFrame(rt, h.device)
  assert.equal(tracedRetry(), null, 'in flight: no wait')
  Object.assign(rt.gpu.targetGrant!, { settled: true, retryAt: refusalNow() + 1000 })
  holdWebgpuFrame(rt, h.device)
  const tracedMs = tracedRetry()!
  const [inFlight, refused] = why.read()!.images
  assert.deepEqual([inFlight.answer, inFlight.retryInMs], ['targets in flight', null])
  assert.equal(refused.answer, 'targets refused')
  for (const ms of [tracedMs, refused.retryInMs!])
    assert.ok(Number.isInteger(ms) && ms > 990 && ms <= 1000, `${ms} ms left of 1000`)
})

test('a trace asks the terms again after the noise’s clock moved: the progress kept is the hold’s', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  traced(rt)
  Object.assign(frame, { hasHistory: true, accumulated: 5, sample: 5 % frame.phases })
  const reader = openWhy(rt.run.gate.why!)
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.deepEqual(reader.read()!.progress, {
    sinceChange: null,
    forgetting: taaForgettingImages(frame, 64, 64),
    images: 5,
    needed: taaHistoryImages(frame, 64, 64),
  })
})
