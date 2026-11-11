// A world that never touches its clock steps its frames as before it had one: stepping a controller
// and telling their hooks the real seconds too, 20 000 of them, once warm, run no collection and the
// heap grows by less than two boxed numbers a frame — the one the controller's step is handed, as
// any number a function is given, and the compiler's own bookkeeping —; the controller is never
// asked whether it steps on the real time. A file of its own: a clock of another test's would make
// the frames' calls of it polymorphic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldFrames, NOT_DRAWN } from './frames.ts'
import { FRAMES, settledRuns } from './allocation.fixture.ts'

test('a world that never touches its clock steps its frames allocating nothing, its controller never asked for the real time', async () => {
  const frames = createWorldFrames(undefined, 10),
    scene = new Object3D(),
    metrics = { ...NOT_DRAWN }
  let asked = 0
  const real = new Float64Array(1)
  const controls = {
    autoUpdate: true,
    get realTime() {
      return asked++ < 0
    },
    update: () => {},
  }
  frames.add(({ realDelta }) => void (real[0] += realDelta))
  const runs = await settledRuns(() => {
    frames.step(controls, scene)
    frames.dispatch(metrics)
  }, 32)
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.equal(asked, 0, 'the controller never asked')
  assert.ok(real[0] > 0, 'the hooks told the real seconds')
})
