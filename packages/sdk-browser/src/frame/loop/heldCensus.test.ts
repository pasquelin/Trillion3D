// A frame held empty says why: the main view's images held empty, in all and by the answer each
// was held on, the answer holding it now, and the programs asked since its first image, published
// in the frame's metrics (`metricsOf`). An image drawn or held still moves none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { followFirstImage } from './firstImage.ts'
import { metricsOf } from '../io/metrics.ts'
import { heldFrame } from './holdMetrics.fixture.ts'
import { askedWhileLoading, track } from '../../lighting/deferred/compileLedger.ts'
import { noteHeldEmpty } from '../../diagnostic/why/heldCensus.ts'
import { DEVICE_ANSWER } from '../../diagnostic/why/names.ts'

/** The held engine (`heldFrame`), its device the one its frames are held on. */
function heldRt() {
  const held = heldFrame()
  held.rt.gpu.device = held.device
  return held
}

const grantOf = (rt: ReturnType<typeof heldRt>['rt']) =>
  rt.gpu as unknown as { targetGrant?: { mode: string; settled?: boolean } }

test('each image held empty is counted under the answer it was held on, the answer holding it now published', async () => {
  const { rt, device } = heldRt()
  grantOf(rt).targetGrant = { mode: 'held' }
  holdWebgpuFrame(rt, device)
  holdWebgpuFrame(rt, device)
  const first = metricsOf(rt)
  assert.deepEqual(
    [first.imagesHeldEmpty, first.heldEmptyByAnswer, first.heldOn],
    [2, { 'targets in flight': 2 }, 'targets in flight'],
  )
  const read = first.heldEmptyByAnswer
  // Settled and still held: refused at this size.
  grantOf(rt).targetGrant!.settled = true
  holdWebgpuFrame(rt, device)
  grantOf(rt).targetGrant = undefined
  let arrives!: () => void
  track(device, new Promise<void>((resolve) => (arrives = resolve)), true, 'a late program')
  holdWebgpuFrame(rt, device)
  const then = metricsOf(rt)
  assert.deepEqual(
    [then.imagesHeldEmpty, then.heldEmptyByAnswer, then.heldOn],
    [4, { 'targets in flight': 2, 'targets refused': 1, pipelines: 1 }, 'pipelines'],
  )
  assert.deepEqual(read, { 'targets in flight': 2 }, 'a table read stays as it was read')
  arrives()
  await Promise.resolve()
  await Promise.resolve()
  holdWebgpuFrame(rt, device)
  const after = metricsOf(rt)
  assert.deepEqual(
    [after.frameVerdict, after.imagesHeldEmpty, after.heldOn],
    ['still', 4, null],
    'answered: held still, the count kept, held on nothing now',
  )
})

test('an image held still or drawn counts nothing and makes no table', () => {
  const { rt, device } = heldRt()
  const none = rt.run.heldEmptyByAnswer
  assert.equal(holdWebgpuFrame(rt, device), true, 'held still')
  rt.capture.capturing = true
  assert.equal(holdWebgpuFrame(rt, device), false, 'a capture is drawn')
  const metrics = metricsOf(rt)
  assert.deepEqual(
    [metrics.imagesHeldEmpty, metrics.heldOn, metrics.heldEmptyByAnswer],
    [0, null, {}],
  )
  assert.equal(rt.run.heldEmptyByAnswer, none, 'the empty table is the one made once')
})

test('an image of a view beside the main one held empty is not the main view’s: counted by none', () => {
  const { rt } = heldRt()
  const { views, run } = rt
  run.heldOn = DEVICE_ANSWER.pipelines
  views.active = { ...views.main }
  noteHeldEmpty(rt)
  assert.deepEqual([run.imagesHeldEmpty, run.heldEmptyByAnswer], [0, {}])
  views.active = views.main
  noteHeldEmpty(rt)
  assert.deepEqual([run.imagesHeldEmpty, run.heldEmptyByAnswer], [1, { pipelines: 1 }])
})

test('the programs asked after the first image are counted once each, the last one named; none before it', () => {
  const { rt, device } = heldRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  // The loop's frame clock and the diagnostic the opening is said on.
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.diag, { engineDiagnostic: () => {} })
  // Swapped in: the first image waits for a program the frames are held on.
  const before = new Promise<void>(() => {})
  track(device, before, false, 'asked while loading')
  assert.deepEqual(
    [metricsOf(rt).programsAskedLate, metricsOf(rt).lastProgramAskedLate],
    [0, null],
    'none before the first image',
  )
  followFirstImage(rt)
  assert.equal(rt.run.initialLoad, false, 'the first image is shown')
  assert.deepEqual([metricsOf(rt).programsAskedLate, metricsOf(rt).lastProgramAskedLate], [0, null])
  const late = new Promise<void>(() => {})
  track(device, late, false, 'a motion program')
  track(device, late, true, 'a motion program')
  track(device, before, true, 'asked while loading')
  track(device, new Promise<void>(() => {}), true, 'a shape program')
  const metrics = metricsOf(rt)
  assert.deepEqual(
    [metrics.programsAskedLate, metrics.lastProgramAskedLate],
    [2, 'a shape program'],
    'each compile once, asked again or held since',
  )
})

test('a program the frames are held on, asked before the first image and landed since, is counted by none', async () => {
  const { rt, device } = heldRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.diag, { engineDiagnostic: () => {} })
  const { promise, resolve } = Promise.withResolvers<void>()
  track(device, promise, true, 'held while loading')
  followFirstImage(rt)
  assert.equal(rt.run.initialLoad, true, 'the first image waits for it')
  resolve()
  await new Promise((settled) => setImmediate(settled))
  followFirstImage(rt)
  assert.equal(rt.run.initialLoad, false)
  assert.deepEqual([metricsOf(rt).programsAskedLate, metricsOf(rt).lastProgramAskedLate], [0, null])
  track(device, new Promise<void>(() => {}), true, 'a late program')
  assert.deepEqual(
    [metricsOf(rt).programsAskedLate, metricsOf(rt).lastProgramAskedLate],
    [1, 'a late program'],
  )
})

test('a program its caller swaps in is asked while the view loads, started once the first image is shown', () => {
  const { rt, device } = heldRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  Object.assign(rt.diag, { engineDiagnostic: () => {} })
  const calls: string[] = []
  const program = { ask: () => calls.push('ask'), start: () => calls.push('start') }
  assert.equal(askedWhileLoading(device, program), false, 'loading: asked, the first image waits')
  followFirstImage(rt)
  assert.equal(askedWhileLoading(device, program), true, 'shown: started, no frame held')
  assert.deepEqual(calls, ['ask', 'start'])
})
