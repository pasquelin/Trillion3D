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
import type { UnsettledReason } from '../../diagnostic/why/names.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  askPassSlots,
  encodePoint,
  fillSlotResources,
  passSlotsArrived,
  slotMetric,
  slotsSettling,
} from './run.ts'
import { servedOcclusion, turn } from './passSlot.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { PassSlotCode } from './passSlot.ts'

installGpuGlobals()

/** The bit the occlusion's settling sets, as the frame's table gives it. */
const BITS = { occlusion: 1 << 5 } as Record<UnsettledReason, number>
const view = {} as GPUTextureView
const encoder = {} as GPUCommandEncoder

/** The surfaces of resident clusters, none: no row wants a target a surface asks for. */
const NO_SURFACES: never[] = []

/** The session's blend state as it opens: no water item, so the water's row wants no image
 *  (`waterWanted`). */
const NO_WATER = { waterItems: [] }

/** The scene's exposure a number, held: the automatic exposure's row wants no image. */
const FIXED_EXPOSURE = { exposure: 1 }

/** The session's visibility as it opens: no displaced surface in its material table, so the
 *  displacement's row wants no image (`displacementWanted`). */
const NO_DISPLACED = { materialTable: { displaced: { count: 0 } } }

/** A runtime the occlusion's row reads (`modules/ambientOcclusion/wanted.ts`): its settings — the defaults, or
 *  `context` —, the bounce off, a lit store, its view lit or raw (`clusters`), and its lighting made;
 *  no surface of a resident cluster nor water item, a fixed exposure and no displaced surface, which
 *  the other rows' questions read (`wantsSubsurface`, `waterWanted`, `exposureMeasureWanted`,
 *  `displacementWanted`). */
const runtime = (lit = true, context: Record<string, unknown> = {}) =>
  ({
    context,
    bounce: { wanted: false },
    run: { diagnostic: lit ? 'beauty' : 'clusters' },
    lights: { store: { unlit: false, environment: FIXED_EXPOSURE } },
    views: { active: { overrides: { lighting: true } } },
    gpu: { deferred: {} },
    layout: { clusters: { infoEpoch: 0, surfaces: { list: () => NO_SURFACES } } },
    blendState: NO_WATER,
    vis: NO_DISPLACED,
  }) as unknown as WebgpuPagesRuntime

/** A code that records its calls, settling as `settles` says. */
function recordingCode(calls: string[], settles = true): PassSlotCode {
  return {
    encode: (_rt, point, frame) => void calls.push(`${point} ${frame.encoder === encoder}`),
    resources(_rt, into, lit) {
      into.ambientOcclusion = lit ? view : undefined
    },
    metrics: () => ({ method: 'disc', drawn: true, bytes: 64, why: null }) as never,
    settling: () => settles,
  }
}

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

/** A runtime whose frame gate hears what moves its resources, into `causes`. */
const heard = (causes: number[]) =>
  Object.assign(runtime(), {
    run: {
      diagnostic: 'beauty',
      gate: { resourcesChanged: (cause: number) => causes.push(cause) },
    },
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

test('a capture waits for the code its view wants, arrived or refused, and for none its view does not want', async () => {
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 2)
  try {
    assert.equal(passSlotsArrived(runtime(false)), undefined, 'a raw view waits for nothing')
    assert.equal(served.tries(), 0)
    const waiting = passSlotsArrived(runtime())
    assert.ok(waiting, 'the lit view waits for the code')
    let ended = false
    void waiting.then(() => void (ended = true))
    await turn()
    assert.equal(ended, false, 'its round is on its way')
    // Every load of the round refused: the capture goes on without the row, the refusal told.
    served.open()
    await waiting
    assert.deepEqual([served.demand.arrived, served.refusals()], [false, 1])
  } finally {
    served.restore()
  }
})

test('a runtime that asked a code is told of its arrival whichever round brings it', async () => {
  const { device } = fakeDevice()
  // Its own round refused whole (`HTTP_ATTEMPTS`); the clock moved past the family's pause, another
  // path's round — a capture's wait — brings the code.
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 2)
  served.open()
  const before = stillClock(1000)
  const causes: number[] = []
  try {
    // Kept alive to the end: the arrival reaches a runtime weakly.
    const rt = heard(causes)
    askPassSlots(rt, device, false)
    await served.demand.settled()
    assert.deepEqual(causes, [], 'its own round refused: nothing to draw again')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      await passSlotsArrived(runtime())
      await turn()
      assert.equal(served.demand.arrived, true)
      assert.deepEqual(causes, [CAUSE.programLanded], 'told of the arrival another round brought')
      assert.ok(rt.run.gate)
    } finally {
      after()
    }
  } finally {
    before()
    served.restore()
  }
})

test('a capture waits for no code refused within its pause, and leaves its wait when its session closes', async () => {
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 2)
  served.open()
  const before = stillClock(1000)
  try {
    // A round refused whole (`HTTP_ATTEMPTS`) a moment ago: its pause runs.
    served.demand.get()
    await served.demand.settled()
    assert.equal(served.demand.resting(), true)
    assert.equal(passSlotsArrived(runtime()), undefined, 'drawn without it, at once')
    assert.equal(served.tries(), 2, 'no round asked')
  } finally {
    before()
    served.restore()
  }
  const waiting = servedOcclusion(async () => ({ passSlot: recordingCode([]) }))
  const closing = new AbortController()
  try {
    const capture = passSlotsArrived(runtime(true, { signal: closing.signal }))
    assert.ok(capture, 'the code on its way: the capture waits')
    closing.abort(new Error('SESSION_CLOSED'))
    await assert.rejects(capture, /SESSION_CLOSED/)
  } finally {
    waiting.restore()
  }
})
