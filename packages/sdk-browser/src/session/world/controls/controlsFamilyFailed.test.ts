// The avatar family failing to load: the possession is kept, no frame waits for the family nor asks it
// again — a try that fails is told once, by the family —, a world that no longer needs it waits for
// nothing, and no rejection is left unhandled. The controls wait on: the next try, which a rebuild
// starts — the character's kind set again, an avatar possessed, a new camera —, asks one frame once the
// family has come, which makes the controller (`controlsSlot.ts`, `hear`). The family is the
// engine's own loader on a chunk the test refuses, then gives.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { RETRY_AFTER_CAP_MS } from '../../../geometry/cluster/retryCap.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families, familyRefusals } from '../../host/families.ts'
import { onDemand } from '../../host/onDemand.ts'
import { frameFamilies } from '../../frameFamilies.ts'
import type { MeasuredWorldOptions } from '../../options.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

/** The avatar family on the engine's loader (`onDemand`), its chunk refused while `chunk.fails`, then
 *  the real one: the families' table's for the test, the loader's wait on a mocked timer, each
 *  refusal it tells counted (`told`). */
function failingFamily(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const chunk = { fails: true },
    real = families.avatar
  const family = onDemand(
    'avatar',
    async () => {
      if (chunk.fails) throw new Error('offline')
      return real.load()
    },
    (error) => familyRefusals.emit(error),
  )
  families.avatar = family
  const told: unknown[] = []
  const hear = (error: unknown) => void told.push(error)
  familyRefusals.subscribe(hear)
  t.after(() => {
    families.avatar = real
    familyRefusals.unsubscribe(hear)
  })
  return { family, chunk, told }
}

/** `world.controls` from the orbit, on the camera `view` holds, the frames it asks counted. */
function counted() {
  const view = { camera: new Camera('perspective') }
  const asked = { frames: 0 }
  const controls = worldControlsHandle(
    'orbit',
    () => view.camera,
    fixtureSurface(400).element,
    () => void asked.frames++,
  )
  return { controls, loop: controlsLoop(controls), asked, view }
}

test('an avatar family that fails to load keeps the possession, holds no frame, and is asked again by no frame', async (t) => {
  const unhandled: unknown[] = []
  const heard = (error: unknown) => void unhandled.push(error)
  process.on('unhandledRejection', heard)
  t.after(() => void process.off('unhandledRejection', heard))
  const { family, told } = failingFamily(t)
  const get = t.mock.method(family, 'get')
  const { controls, loop, asked } = counted()
  // The options a session draws its frames with, the controls' loop among them.
  const session: MeasuredWorldOptions = { manifestUrl: '', avatars: loop }
  controls.kind = 'character'
  await family.settled()
  // The try failed, told once: nothing to draw anew, no frame asked; the controls wait, no frame does.
  assert.deepEqual([told.length, asked.frames], [1, 0], 'told once, no frame asked')
  assert.deepEqual([loop.waiting, frameFamilies(session)], [true, []], 'no frame waits for it')
  // The frames draw on and never ask the family again.
  const gets = get.mock.callCount()
  loop.update(1 / 60)
  loop.update(1 / 60)
  assert.equal(get.mock.callCount(), gets, 'no ask from a frame')
  // An avatar taken meanwhile is taken at the call, its controller still waited for; given back to the
  // character, then to none: the controls wait for nothing.
  const avatar = { body: new Object3D() }
  controls.possess(avatar)
  assert.deepEqual([controls.kind, controls.avatar, loop.waiting], ['avatar', avatar, true])
  controls.unpossess()
  controls.kind = 'none'
  assert.deepEqual([controls.kind, loop.waiting], ['none', false])
  controls.dispose()
  await turns(1)
  assert.deepEqual(unhandled, [])
})

/** The family refused under the character, then asked again by `ask`: once that try's wait is over
 *  and the family has come, exactly one frame is asked, nothing more told, and that frame makes the
 *  controller. */
async function askedAgain(t: TestContext, ask: (handle: ReturnType<typeof counted>) => void) {
  const { family, chunk, told } = failingFamily(t)
  const handle = counted()
  handle.controls.kind = 'character'
  await family.settled()
  assert.deepEqual([told.length, handle.asked.frames, handle.loop.waiting], [1, 0, true], 'refused')
  ask(handle)
  const frames = handle.asked.frames,
    trying = family.settled()
  chunk.fails = false
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await trying
  assert.deepEqual([handle.asked.frames - frames, told.length], [1, 1], 'come: one frame asked')
  handle.loop.update(1 / 60)
  assert.deepEqual([handle.loop.waiting, typeof handle.loop.place], [false, 'function'], 'made')
  return handle
}

/** What asks the character again once the family failed: the kind set again, or a new camera it
 *  follows. */
const CHARACTER_ASKS: [string, Parameters<typeof askedAgain>[1]][] = [
  ['the character set again', ({ controls }) => void (controls.kind = 'character')],
  [
    'a new camera',
    (handle) => {
      handle.view.camera = new Camera('perspective')
      handle.controls.follow()
    },
  ],
]

for (const [by, ask] of CHARACTER_ASKS)
  test(`asked again by ${by}, the family that came asks one frame, which makes it`, async (t) => {
    const { controls } = await askedAgain(t, ask)
    assert.equal(controls.avatar, 'character')
    controls.dispose()
  })

test('asked again by an avatar possessed, the family that came asks one frame, which makes it', async (t) => {
  const avatar = { body: new Object3D() }
  const { controls } = await askedAgain(t, ({ controls }) => controls.possess(avatar))
  assert.deepEqual([controls.kind, controls.avatar], ['avatar', avatar])
  controls.dispose()
})
