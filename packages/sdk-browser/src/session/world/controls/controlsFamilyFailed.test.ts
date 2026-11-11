// The pawn family failing to load: the possession is kept, the world's frames ask the family again as
// every family is asked while the world needs it — an idle one's asked a frame after the round that
// failed —, and a world that no longer needs it waits for nothing; no rejection is left unhandled. No
// fixture loads the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../host/families.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'

test('a pawn family that fails to load keeps the possession, asked again while the world needs it', async (t) => {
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
  // A kind written asks no frame; the round failed, the controls ask one — an idle world's frames
  // wait for the family and ask it again, as for any family.
  controls.kind = 'character'
  assert.equal(asked.frames, 0, 'a kind written asks no frame')
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual([load.mock.callCount(), asked.frames], [1, 1], 'the failed round asks a frame')
  assert.deepEqual(frameFamilies({ pawns: loop }), ['pawn'], 'which waits for the family')
  // Each frame asks the family again, once.
  const gets = get.mock.callCount()
  loop.update(1 / 60)
  loop.update(1 / 60)
  assert.equal(get.mock.callCount(), gets + 2, 'one ask a frame')
  // A pawn taken meanwhile is taken at the call, its controller still waited for.
  const pawn = { body: new Object3D() }
  controls.possess(pawn)
  assert.deepEqual([controls.kind, controls.pawn], ['pawn', pawn], 'taken at the call')
  // Given back to the character the world waits for, then to none: its frames wait for nothing.
  controls.unpossess()
  controls.kind = 'none'
  assert.deepEqual([controls.kind, frameFamilies({ pawns: loop })], ['none', []])
  // Taken again, and the family come at last: the pawn's controller made at the next frame.
  controls.possess(pawn)
  get.mock.restore()
  load.mock.restore()
  await families.pawn.load()
  loop.update(1 / 60)
  assert.deepEqual([controls.pawn, loop.waiting, typeof loop.place], [pawn, false, 'function'])
  controls.dispose()
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(unhandled, [])
})
