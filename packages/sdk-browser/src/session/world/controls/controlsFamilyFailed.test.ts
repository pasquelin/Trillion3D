// The pawn family failing to load: the possession is kept, no frame waits for the family nor asks it
// again — a round that failed is told once by the family, the next is the page's to ask, setting
// its controls again —, and a world that no longer needs it waits for nothing; no rejection is left
// unhandled. No fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../host/families.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import type { MeasuredWorldOptions } from '../../options.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'

test('a pawn family that fails to load keeps the possession, holds no frame, and is asked again by the page alone', async (t) => {
  const unhandled: unknown[] = []
  process.on('unhandledRejection', (error) => void unhandled.push(error))
  assert.equal(families.pawn.arrived, false)
  // Every round fails, as a chunk the network refuses.
  const refusal = new EngineError('FAMILY_LOAD_FAILED', 'the pawn family did not load')
  const get = t.mock.method(families.pawn, 'get', () => undefined)
  const load = t.mock.method(families.pawn, 'load', () => Promise.reject(refusal))
  const asked = { frames: 0 }
  const controls = worldControlsHandle(
    'orbit',
    () => new Camera('perspective'),
    fixtureSurface(400).element,
    () => void asked.frames++,
  )
  const loop = controlsLoop(controls)
  // The options a session draws its frames with, the controls' loop among them.
  const session: MeasuredWorldOptions = { manifestUrl: '', pawns: loop }
  controls.kind = 'character'
  await new Promise((done) => setTimeout(done, 0))
  // The round failed: nothing to draw anew, no frame asked; the controls wait, no frame does.
  assert.deepEqual([load.mock.callCount(), asked.frames], [1, 0], 'one round, no frame asked')
  assert.deepEqual([loop.waiting, frameFamilies(session)], [true, []], 'no frame waits for it')
  // The frames draw on and never ask the family again: no new round, no new refusal told.
  const gets = get.mock.callCount()
  loop.update(1 / 60)
  loop.update(1 / 60)
  assert.deepEqual([get.mock.callCount(), load.mock.callCount()], [gets, 1], 'no ask from a frame')
  // A pawn taken meanwhile is taken at the call, its controller still waited for.
  const pawn = { body: new Object3D() }
  controls.possess(pawn)
  assert.deepEqual([controls.kind, controls.pawn], ['pawn', pawn], 'taken at the call')
  // Given back to the character the world waits for, then to none: its controls wait for nothing.
  controls.unpossess()
  controls.kind = 'none'
  assert.deepEqual([controls.kind, loop.waiting], ['none', false])
  // Taken again — the page's ask —, and the family come at last: the controller made at the next
  // frame.
  controls.possess(pawn)
  assert.equal(load.mock.callCount(), 2, 'the page asked it again')
  get.mock.restore()
  load.mock.restore()
  await families.pawn.load()
  loop.update(1 / 60)
  assert.deepEqual([controls.pawn, loop.waiting, typeof loop.place], [pawn, false, 'function'])
  controls.dispose()
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(unhandled, [])
})
