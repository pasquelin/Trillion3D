// The sorted translucency buffers asked of the device: awaited by the frame, refused, given back during the ask. After the session's first image
// neither they, the combination's pipelines nor the depth fold hold a frame: the layers are drawn blended until they land. A project that sorts
// starts the combination, and the depth fold where the device folds the depth into the table, with what no frame waits for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import {
  disposeOit,
  oitBuffersAwaited,
  oitBuffersOf,
  oitCombineCompiled,
  oitCombinePipelines,
  type OitBuffers,
} from './oitResources.ts'
import { startOitStages } from './oitPass.ts'
import { depthFoldReady } from '../../blend/objectShadow/objectShadowDepthFold.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { PIXELS, SAMPLES, headsOf, session, settle, started } from './oitResources.fixture.ts'
import {
  heldCompiles,
  noteFirstImage,
  pipelinesSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { OIT_COMBINE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The pass that folds the depth into the packed table, by its label. */
const FOLD = 'Trillion3D translucent object shadow depth fold'
/** A frame gate nothing reads: what a landing tells it is `oitLanding.test.ts`'s. */
const GATE = { resourcesChanged() {} }

test('a project that sorts its translucency starts its combination, and the depth fold where the device folds the depth into the table, no frame waiting', async () => {
  const fake = fakeDevice(),
    { device } = fake
  const rt = {
    vis: { blendPipelines: { oit: {}, objectShadowRead: 'foldedDepth' } },
  } as never as WebgpuPagesRuntime
  startOitStages(rt, device)
  assert.deepEqual(heldCompiles(device), [], 'no frame waits for them')
  await pipelinesSettled(device)
  assert.ok(
    oitCombinePipelines(device).every((pipeline) => pipeline.ready),
    'the combination compiled',
  )
  assert.ok(
    fake.computePipelines.some(({ label }) => label === FOLD),
    'the depth fold compiled',
  )
})

test('the depth fold asked after the session’s first image holds no frame: the layers are drawn blended until it lands', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  assert.equal(depthFoldReady(device), false, 'compiling: nothing collected')
  assert.deepEqual(
    heldCompiles(device).filter((label) => label === FOLD),
    [],
    'no frame waits for it',
  )
  await pipelinesSettled(device)
  assert.equal(depthFoldReady(device), true, 'landed')
})

test('the first buffers asked after the session’s first image hold no frame: the layers are drawn blended until they land', async () => {
  const s = session(Infinity)
  try {
    noteFirstImage(s.gpu.device)
    const encoder = s.encode()
    assert.equal(
      oitBuffersOf(s.gpu.device, s.owner, encoder, PIXELS, SAMPLES, s.host),
      undefined,
      'asked: none yet, the layers drawn blended',
    )
    assert.equal(oitBuffersAwaited(s.owner), undefined, 'no frame waits for them')
    await settle()
    dropSubmitted(encoder)
    assert.ok(await s.image(), 'landed: the next image sorts')
  } finally {
    s.finish()
  }
})

test('the combination asked after the session’s first image holds no frame: the layers are drawn blended until it lands', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const waited = () => heldCompiles(device).filter((label) => label === OIT_COMBINE_PASS)
  assert.equal(oitCombineCompiled(device, GATE), false, 'compiling: nothing composed')
  assert.deepEqual(waited(), [], 'no frame waits for it')
  await pipelinesSettled(device)
  assert.equal(oitCombineCompiled(device, GATE), true, 'landed')
  // Before a session's first image it is asked, that image waiting for it, sorted.
  const loading = fakeDevice().device
  assert.equal(oitCombineCompiled(loading, GATE), false)
  assert.ok(
    heldCompiles(loading).some((label) => label === OIT_COMBINE_PASS),
    'the first image waits for it',
  )
  await pipelinesSettled(loading)
})

test('the combination compiled is only read: a drawn frame starts and asks none of its pipelines', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  oitCombineCompiled(device, GATE)
  await pipelinesSettled(device)
  const calls: string[] = []
  for (const pipeline of oitCombinePipelines(device)) {
    const { start, ask } = pipeline
    Object.assign(pipeline, {
      start: () => (calls.push('start'), start()),
      ask: () => (calls.push('ask'), ask()),
    })
  }
  for (let frame = 0; frame < 3; frame++) assert.equal(oitCombineCompiled(device, GATE), true)
  assert.deepEqual(calls, [], 'compiled: nothing asked of the ledger')
})

test('the first buffers are waited for by the frame while they are asked, and not once granted or refused', async () => {
  const s = session(Infinity)
  try {
    assert.equal(oitBuffersAwaited(s.owner), undefined)
    const encoder = s.encode()
    assert.equal(oitBuffersOf(s.gpu.device, s.owner, encoder, PIXELS, SAMPLES, s.host), undefined)
    const pending = oitBuffersAwaited(s.owner)
    assert.ok(pending)
    await pending
    assert.equal(oitBuffersAwaited(s.owner), undefined)
    dropSubmitted(encoder)
    // A growth keeps the sorting going: the frames do not wait for it.
    const buffers = await s.image()
    assert.ok(buffers)
    buffers.own.nodes = 400_000
    await s.image()
    assert.equal(oitBuffersAwaited(s.owner), undefined)
  } finally {
    s.finish()
  }
})

test('a pool refused by the device is drawn smaller through the engine grant and told as a gpu-out-of-memory diagnostic', async () => {
  const s = session(Infinity)
  try {
    const buffers = await started(s)
    buffers.own.nodes = 400_000
    s.refusing.limit = 8_000_000
    await s.image()
    await s.image()
    assert.deepEqual(s.diagnostics, ['gpu-out-of-memory'])
  } finally {
    s.finish()
  }
})

test('a pool refused by a failure that is no refusal leaves no head buffer behind', async () => {
  const s = session(0, 'throw')
  try {
    const heads = headsOf(s)
    await s.image()
    await settle()
    assert.ok(heads.made() >= 1)
    assert.equal(heads.destroyed(), heads.made())
  } finally {
    s.finish()
  }
})

test('a view given back during its ask destroys that set at once, its answer landing on nothing — no refusal, no warning —; asked again at once, it asks anew, one set held', async () => {
  const s = session(Infinity)
  try {
    const heads = headsOf(s)
    const encoder = s.encode()
    assert.equal(oitBuffersOf(s.gpu.device, s.owner, encoder, PIXELS, SAMPLES, s.host), undefined)
    assert.equal(heads.made(), 1)
    disposeOit(s.gpu.device, s.owner)
    assert.equal(
      heads.destroyed(),
      1,
      'the set of the ask given back destroyed at once, not at its landing',
    )
    // The view asks again at once: an ask of its own, which the frames wait for before the session's first image.
    const again = s.encode()
    assert.equal(oitBuffersOf(s.gpu.device, s.owner, again, PIXELS, SAMPLES, s.host), undefined)
    assert.ok(oitBuffersAwaited(s.owner), 'the new ask awaited before the first image')
    assert.equal(heads.made() - heads.destroyed(), 1, 'one set held, never two')
    await settle()
    assert.equal(
      heads.destroyed(),
      1,
      'the old answer lands on nothing: nothing more destroyed, nothing taken',
    )
    dropSubmitted(encoder)
    dropSubmitted(again)
    assert.ok(
      oitBuffersOf(s.gpu.device, s.owner, s.encode(), PIXELS, SAMPLES, s.host),
      'the next image takes the new ask’s grant',
    )
    assert.equal(s.warnings.length, 0)
  } finally {
    s.finish()
  }
  // Refused after the view was given back: not a refusal of the view, nor the warning of the device.
  const refused = session(0)
  try {
    const encoder = refused.encode()
    oitBuffersOf(refused.gpu.device, refused.owner, encoder, PIXELS, SAMPLES, refused.host)
    disposeOit(refused.gpu.device, refused.owner)
    await settle()
    assert.equal(refused.warnings.length, 0)
    dropSubmitted(encoder)
  } finally {
    refused.finish()
  }
})

test('samples lowered after a refusal are asked again once the refusal lifts', async () => {
  const s = session(Infinity)
  try {
    const buffers = await started(s)
    assert.equal(buffers.samples, SAMPLES)
    // The buffers held keep fewer samples than were asked, as after a refusal at the floor: the device now grants more.
    const lowered = Object.assign(buffers, { samples: 1, asked: SAMPLES })
    assert.equal(lowered.samples, 1)
    let now: OitBuffers | undefined
    for (let frame = 0; frame < 6 && now?.samples !== SAMPLES; frame++) now = await s.image()
    assert.equal(now?.samples, SAMPLES)
  } finally {
    s.finish()
  }
})
