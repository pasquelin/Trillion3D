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
import { engineWorld } from './engineWorld.fixture.ts'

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
