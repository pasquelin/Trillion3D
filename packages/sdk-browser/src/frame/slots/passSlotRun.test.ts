// The pass slots' runner (`./run.ts`) over the occlusion's row, its family served by the test: while
// the code is absent a frame reads what an image that drew none leaves — no resource, no settling, the
// metric of a view that draws none, no pass —; once it arrived every read is its code's; an image that
// wants the code asks it, the preparation waiting for it on the compile ledger, a frame after it never,
// the arrival drawing the view again; a refused round asked again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldCompileLabel, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { askPassSlots, encodePoint, fillSlotResources, slotMetric, slotsSettling } from './run.ts'
import { servedOcclusion, turn } from './passSlot.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { PassSlotCode } from './passSlot.ts'
import { BITS, encoder, heard, recordingCode, runtime, view } from './passSlotRun.fixture.ts'

installGpuGlobals()

test('while the code is absent, a frame reads no resource, no settling, the idle metric and encodes nothing', () => {
  const served = servedOcclusion(() => new Promise(() => {}))
  try {
    const into = { ambientOcclusion: view } as DirectLightResources
    fillSlotResources(runtime(), into, true)
    assert.equal(into.ambientOcclusion, undefined, 'the last texture let go: the stand-in is bound')
    assert.equal(slotsSettling(runtime(), BITS), 0)
    // The metric keeps its shape: `null` until an image of the view passed the occlusion's point, then
    // what the code reads for a view that draws none, by the method set.
    const passing = (rt: WebgpuPagesRuntime) =>
      encodePoint(rt, 'occlusion', {} as GPUDevice, encoder, {} as EngineCamera)
    const lit = runtime()
    assert.equal(slotMetric(lit, 'ambientOcclusion'), null, 'no image passed its point')
    passing(lit)
    assert.deepEqual(slotMetric(lit, 'ambientOcclusion'), {
      method: 'disc',
      drawn: false,
      bytes: 0,
      why: null,
    })
    assert.equal(slotMetric(runtime(), 'ambientOcclusion'), null, "another view's passage")
    const horizon = runtime(true, { ambientOcclusionMethod: 'horizon' })
    passing(horizon)
    assert.equal(slotMetric(horizon, 'ambientOcclusion')?.method, 'horizon')
    const unmade = Object.assign(runtime(), { gpu: {} })
    passing(unmade)
    assert.equal(slotMetric(unmade, 'ambientOcclusion'), null, 'no lighting yet: no image read it')
    assert.equal(served.tries(), 0, 'a read starts no fetch')
  } finally {
    served.restore()
  }
})

test('once the code arrived, each read is its code’s, and its passes are encoded at their point', async () => {
  const calls: string[] = []
  const served = servedOcclusion(async () => ({ passSlot: recordingCode(calls) }))
  served.open()
  await served.demand.load()
  try {
    encodePoint(runtime(), 'occlusion', {} as GPUDevice, encoder, {} as EngineCamera)
    assert.deepEqual(calls, ['occlusion true'])
    const into = {} as DirectLightResources
    fillSlotResources(runtime(), into, true)
    assert.equal(into.ambientOcclusion, view)
    fillSlotResources(runtime(), into, false)
    assert.equal(into.ambientOcclusion, undefined, 'an unlit view reads none')
    assert.equal(slotsSettling(runtime(), BITS), BITS.occlusion)
    assert.equal((slotMetric(runtime(), 'ambientOcclusion') as { bytes: number }).bytes, 64)
  } finally {
    served.restore()
  }
  const quiet = servedOcclusion(async () => ({ passSlot: recordingCode([], false) }))
  quiet.open()
  await quiet.demand.load()
  try {
    assert.equal(slotsSettling(runtime(), BITS), 0, 'a history settled owes nothing')
  } finally {
    quiet.restore()
  }
})

// What a point's passes hand back — the surface the single-layer water's passes shaded — rides on
// the frame the point hands them (`PassFrame.water`), cleared at each point: no state outside the
// call carries it, and a point that shaded none hands back none, whatever one before shaded.
test('what the passes hand back at a point is that point’s alone: none at the next that shaded none', async () => {
  let shades = true
  const code: PassSlotCode = {
    encode(_rt, _point, frame) {
      if (shades) frame.water = view
    },
  }
  const served = servedOcclusion(async () => ({ passSlot: code }))
  served.open()
  await served.demand.load()
  try {
    const at = () =>
      encodePoint(runtime(), 'occlusion', {} as GPUDevice, encoder, {} as EngineCamera).water
    assert.equal(at(), view, 'the surface shaded at the point')
    shades = false
    assert.equal(at(), undefined, 'none where the point shaded none')
  } finally {
    served.restore()
  }
})

test('a code arrived that holds no reading for the view answers as the row: null before its point, idle after', async () => {
  const code = { ...recordingCode([]), metrics: () => undefined }
  const served = servedOcclusion(async () => ({ passSlot: code }))
  served.open()
  await served.demand.load()
  try {
    const rt = runtime()
    assert.equal(slotMetric(rt, 'ambientOcclusion'), null)
    encodePoint(rt, 'occlusion', {} as GPUDevice, encoder, {} as EngineCamera)
    assert.equal(slotMetric(rt, 'ambientOcclusion')?.drawn, false)
  } finally {
    served.restore()
  }
})

test('at the preparation, an image that wants the code asks it and waits for it; one that wants none asks nothing', async () => {
  const { device } = fakeDevice()
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }))
  try {
    askPassSlots(runtime(false), device, true)
    assert.equal(pipelinesCompiling(device), false, 'a raw view wants none')
    // The sky module on, which a raw view draws none of: its code is not asked either.
    askPassSlots(runtime(false, { skyGate: { drawn: true } }), device, true)
    assert.equal(pipelinesCompiling(device), false, 'a raw view wants none, the sky on')
    assert.equal(served.tries(), 0)
    askPassSlots(runtime(), device, true)
    assert.equal(pipelinesCompiling(device), true, 'the preparation waits for the code')
    assert.equal(heldCompileLabel(device), 'ambientOcclusion code')
    served.open()
    await served.demand.settled()
    await turn()
    assert.equal(served.demand.arrived, true)
    assert.equal(pipelinesCompiling(device), false, 'arrived: nothing waits')
    askPassSlots(runtime(), device, true)
    assert.equal(pipelinesCompiling(device), false, 'arrived: asked no more')
  } finally {
    served.restore()
  }
})

test('after the preparation no frame waits for a code: it is asked, and its arrival draws the view again, once', async () => {
  const { device } = fakeDevice()
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }))
  const causes: number[] = []
  const rt = heard(causes)
  try {
    askPassSlots(rt, device, false)
    askPassSlots(rt, device, false)
    assert.equal(pipelinesCompiling(device), false, 'no frame held on the code')
    served.open()
    await served.demand.settled()
    await turn()
    assert.equal(served.demand.arrived, true)
    assert.deepEqual(causes, [CAUSE.programLanded], 'told once, however often asked')
    assert.ok(rt.run.gate, 'the runtime kept alive: the arrival reaches it weakly')
  } finally {
    served.restore()
  }
})

test('a refused round lets the preparation go, and the next ask starts a new one; after it, a refusal holds nothing and draws nothing again', async () => {
  const { device } = fakeDevice()
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held, then moved past the
  // pause a refusal keeps before a new round (`RETRY_AFTER_CAP_MS`).
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 2)
  served.open()
  const before = stillClock(1000)
  const causes: number[] = []
  try {
    askPassSlots(heard(causes), device, false)
    await served.demand.settled()
    await turn()
    assert.equal(served.demand.arrived, false)
    assert.equal(served.refusals(), 1, 'the refusal told once for its round')
    assert.deepEqual(causes, [], 'a refusal changes no image')
    assert.equal(pipelinesCompiling(device), false)
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      askPassSlots(runtime(), device, true)
      assert.equal(pipelinesCompiling(device), true, 'a new round, the preparation waits again')
      await served.demand.settled()
      assert.equal(served.demand.arrived, true)
      assert.equal(served.tries(), 3)
    } finally {
      after()
    }
  } finally {
    before()
    served.restore()
  }
})
