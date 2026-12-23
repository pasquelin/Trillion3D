// Reference mode through the engine's own opening on the mock device (`openMeasuredWorld`), not a
// stand-in: the session's mode is what the world reads, read only (a world hands its sessions the
// option: `referenceMode.test.ts`), and its capture is the reference's, drawn on the main view the engine stands for it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { ReferenceOptions } from '../../frame/reference/referenceMode.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { runtimeKeepingEngine } from '../../../../../tests/kit/device/pagesRuntime.ts'
import { LOADING_MIST_PROGRAM } from '../../lighting/fog/fogPass.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import type { EngineFactory } from '../engine/factory.ts'
import type { BoxHolds } from './readingHolds.ts'
import { FRAME_MS, ledFrame, running } from './restyle.fixture.ts'

/** The session of a world of a box that opens in the mode a page `asked`, on the engine's own
 *  opening over the mock device. */
async function worldAsking(t: TestContext, asked: { reference?: ReferenceOptions }) {
  const { scene, runtime, said } = engineWorld(t, undefined, BACKEND, { given: asked })
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  assert.ok(await runtime.drawable(), `a session draws: ${said.failed}`)
  return runtime.explorer!
}

test('a world asked for reference mode opens its session in it: the mode the world reads is the session’s, read only', async (t) => {
  const session = await worldAsking(t, { reference: { factor: 2, holdFrames: 30 } })
  const mode = session.reference!
  assert.deepEqual([mode.factor, mode.samples, mode.holdFrames, mode.last], [2, 4, 30, null])
  assert.ok(Object.isFrozen(mode))
  assert.throws(() => Object.assign(mode, { factor: 8 }), TypeError)
  assert.equal(typeof (session.capture as { busy?: unknown }).busy, 'function', 'the reference’s')
})

test('its capture is the reference’s, drawn on the engine’s frames: refused by name where the view never holds, a capture aside refused meanwhile', async (t) => {
  const session = await worldAsking(t, { reference: { factor: 2, holdFrames: 12 } })
  const drawn = session.capture()
  // The reference draws the main view's frames: a view drawn aside meanwhile is refused by name.
  await assert.rejects(session.captureView(4, 4), { code: 'REFERENCE_CAPTURE_BUSY' })
  // The mock device brings no readback back, so its surface atlas never lands: the view never holds.
  await assert.rejects(drawn, (error: { code?: string; details?: Record<string, unknown> }) => {
    assert.equal(error.code, 'REFERENCE_NOT_HELD')
    assert.equal(error.details?.frames, 12)
    assert.equal(typeof error.details?.reason, 'string', 'the reason it was still drawn for')
    return true
  })
  assert.equal(session.reference!.last, null, 'no capture recorded')
})

test('a world that asks nothing has no mode, and its capture is the engine’s own', async (t) => {
  const session = await worldAsking(t, {})
  assert.equal(session.reference, null)
  assert.equal((session.capture as { busy?: unknown }).busy, undefined)
})

/** A world in the mode a page `asked`, whose first image was shown before a second box joined it:
 *  whether a frame up to the one the box landed in dithered a row that arrived, then whether the
 *  capture asked at once did — the world's clock stands while it draws, so a dither running then runs
 *  still once it ends. */
async function boxJoining(t: TestContext, asked: { reference?: ReferenceOptions }) {
  const { factory, runtime } = runtimeKeepingEngine()
  const arriving = () => runtime()?.services.clustersArriving?.() === true
  let dithered = false
  // The world's real seconds, one display frame a frame led: they stand while a capture draws.
  const realClock = new Float64Array(1)
  const world = engineWorld(t, undefined, BACKEND, {
    given: { ...asked, engine: factory, realClock },
    ended() {
      realClock[0]! += FRAME_MS / 1000
      dithered ||= arriving()
    },
  })
  // Two shapes: a second mesh of one shape draws pages already resident, which never arrive.
  const boxOf = (width: number) => {
    const box = object.mesh(geometry.box(width, 1, 1), material.meshStandard())
    box.position.set(width, 0, -5)
    world.scene.add(box)
    return box
  }
  const first = boxOf(1)
  await running(world, () => world.draws(first) && runtime()!.run.delay.put > 0)
  // The page's own ask, written as the world runs, brings no dither back in the mode.
  world.runtime.explorer!.setLoadingDisplay('loadingDither', true)
  const second = boxOf(2)
  for (let frame = 0; frame < 80 && !world.draws(second); frame++) await ledFrame(world)
  assert.ok(world.draws(second), 'the second box landed')
  const joining = dithered || arriving()
  if (asked.reference)
    await assert.rejects(world.runtime.explorer!.capture(), { code: 'REFERENCE_NOT_HELD' })
  assert.deepEqual(world.said.failed, [])
  return { joining, capturing: arriving() }
}

test('in reference mode a mesh that arrives after the first image is drawn whole, in the frames before a capture and in the capture', async (t) => {
  assert.equal((await boxJoining(t, {})).joining, true, 'outside the mode it is dithered in')
  assert.deepEqual(await boxJoining(t, { reference: { factor: 2, holdFrames: 4 } }), {
    joining: false,
    capturing: false,
  })
})

/** What a world says arrives (`EngineContext.arriving`): for ever, a box far ahead of the camera,
 *  shown by a stand-in a centimetre off, so that the first image does not wait for it. */
const farArriving = (holds?: BoxHolds) => !holds || holds([-5, -5, -505, 5, 5, -495], 0.01)

/** The loading mist's programs the device made for a world in the mode a page `asked`, a far box on its way,
 *  up to its image shown, then a capture: the first image a mist stands in makes one (`mistPipelines`). */
async function boxFarAway(t: TestContext, asked: { reference?: ReferenceOptions }) {
  const { factory } = runtimeKeepingEngine()
  // The world answers for its own cells, of which this one has none: the far box stands for them.
  const arrivingFar: EngineFactory = (context) =>
    factory(Object.assign(context, { arriving: farArriving }))
  const world = engineWorld(t, undefined, BACKEND, { given: { ...asked, engine: arrivingFar } })
  const near = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  near.position.set(0, 0, -5)
  world.scene.add(near)
  await running(world, () => world.draws(near))
  if (asked.reference)
    await assert.rejects(world.runtime.explorer!.capture(), { code: 'REFERENCE_NOT_HELD' })
  assert.deepEqual(world.said.failed, [])
  return world.gpu.renderPipelines.filter(({ label }) => label?.startsWith(LOADING_MIST_PROGRAM))
    .length
}

test('in reference mode no loading mist stands while the far world arrives, before a capture nor in it: none of its programs is made', async (t) => {
  assert.ok((await boxFarAway(t, {})) > 0, 'outside the mode the mist stands')
  assert.equal(await boxFarAway(t, { reference: { factor: 2, holdFrames: 4 } }), 0)
})
