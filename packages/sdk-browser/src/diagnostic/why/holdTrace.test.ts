// What the hold's traces say past the record of why each image was drawn (`holdTrace.ts`): every
// work unsettled, every term, the compiles, the temporal pass and the witness of a drawn frame; the
// wait before targets the device refused are asked again, traced and recorded; the compile a frame
// held on `pipelines` waited for, recorded by its label. The real bricks: `holdWebgpuFrame` on a
// settled runtime, its traces on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { establishedRt, settledRt, temporalRt } from '../../frame/loop/hold.fixture.ts'
import { holdFrame } from '../../frame/loop/holdFrame.fixture.ts'
import { holdWebgpuFrame, imageDrawn, imageNotDrawn } from '../../frame/loop/hold.ts'
import { NOT_DRAWN } from './names.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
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
  assert.equal(holdFrame(rt, device), false)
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
  holdFrame(rt, h.device)
  assert.equal(tracedRetry(), null, 'in flight: no wait')
  Object.assign(rt.gpu.targetGrant!, { settled: true, retryAt: refusalNow() + 1000 })
  holdFrame(rt, h.device)
  const tracedMs = tracedRetry()!
  const [inFlight, refused] = why.read()!.images
  assert.deepEqual(
    [inFlight.answer, inFlight.retryInMs, inFlight.compile],
    ['targets in flight', null, null],
  )
  assert.equal(refused.answer, 'targets refused')
  for (const ms of [tracedMs, refused.retryInMs!])
    assert.ok(Number.isInteger(ms) && ms > 990 && ms <= 1000, `${ms} ms left of 1000`)
})

test('a frame held on compiles is recorded with the label of the last asked of those the frames wait for, the next named as it lands; a frame drawn names none, its slot of the ring written round too', async () => {
  const h = deferredLightingHarness()
  const rt = settledRt()
  rt.gpu.device = h.device
  const why = openWhy(rt.run.gate.why!)
  const lands: (() => void)[] = []
  const held = (label: string) =>
    track(h.device, new Promise<void>((resolve) => lands.push(resolve)), true, label)
  const turns = async () => {
    await Promise.resolve()
    await Promise.resolve()
  }
  held('first program')
  track(h.device, new Promise<void>(() => {}), false, 'started, no frame waits for it')
  holdFrame(rt, h.device)
  held('second program')
  holdFrame(rt, h.device)
  lands[1]()
  await turns()
  holdFrame(rt, h.device)
  lands[0]()
  await turns()
  holdFrame(rt, h.device)
  assert.deepEqual(
    why.read()!.images.map(({ verdict, answer, compile }) => [verdict, answer, compile]),
    [
      ['heldOnAnswer', 'pipelines', 'first program'],
      ['heldOnAnswer', 'pipelines', 'second program'],
      ['heldOnAnswer', 'pipelines', 'first program'],
      ['drawn', null, null],
    ],
  )
  // The ring written round: the image filed in the first one's slot, held on no answer, names no
  // compile.
  const { capacity } = rt.run.gate.why!.ring
  for (let k = 4; k <= capacity; k++) holdFrame(rt, h.device)
  const last = why.read()!.images.at(-1)!
  assert.deepEqual([last.answer, last.compile], [null, null])
})

test('a trace asks the terms again after the noise’s clock moved: the progress kept is the hold’s', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  traced(rt)
  Object.assign(frame, { hasHistory: true, accumulated: 5, sample: 5 % frame.phases })
  const reader = openWhy(rt.run.gate.why!)
  assert.equal(holdFrame(rt, device), false)
  assert.deepEqual(reader.read()!.progress, {
    sinceChange: null,
    forgetting: taaForgettingImages(frame, 64, 64),
    images: 5,
    needed: taaHistoryImages(frame, 64, 64),
  })
})

test('a drawn frame is traced as the hold decided it, once submitted; one not drawn is not traced', () => {
  const { rt, device } = establishedRt()
  const traces = traced(rt),
    drawn = () => traces['frame-drawn']
  Object.assign(rt.run, { diagnostic: 'frame-difference' })
  assert.equal(holdWebgpuFrame(rt, device), false, 'asked')
  assert.equal(drawn(), undefined, 'nothing traced before the image is submitted')
  const decided = { ...rt.run.gate.revisions }
  // What the frame's work moves after the decision is not the decision's.
  rt.run.gate.revisions.resources++
  imageDrawn(rt)
  assert.deepEqual(drawn()?.revisions, decided, 'the revisions the hold read')
  delete traces['frame-drawn']
  assert.equal(holdWebgpuFrame(rt, device), false)
  imageNotDrawn(rt, NOT_DRAWN.targets)
  imageDrawn(rt)
  assert.equal(drawn(), undefined, 'not drawn: never traced')
})

test('a drawn frame’s trace is built only where the trace takes it: a full queue builds none', () => {
  const { rt, device } = establishedRt()
  let built = 0
  Object.assign(rt.diag, {
    traceEnabled: true,
    // The queue full: the trace is dropped, its details never asked.
    traceDiagnostic: () => {},
  })
  Object.defineProperty(rt.blendState, 'lobed', {
    configurable: true,
    get: () => (built++, false),
  })
  Object.assign(rt.run, { diagnostic: 'frame-difference' })
  assert.equal(holdWebgpuFrame(rt, device), false)
  imageDrawn(rt)
  assert.equal(built, 0, 'nothing of the trace read')
})
