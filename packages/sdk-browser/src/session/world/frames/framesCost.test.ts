// A world that never touches its clock steps its frames — a controller stepped, the hooks told the
// real seconds too — allocating nothing, whatever the optimiser inlines: 20 000 frames, once warm,
// run no collection and the heap grows by less than one boxed number a frame. Every number the
// frames' parts hand each other lies in a typed slot or a field, and the seconds the controller is
// handed are one box kept while the step lives the same seconds, a fixed step here
// (`FramesState.handed`). The controller is never asked whether it steps on the real time. The
// display frame's timestamp is read where a browser's document timeline holds it, a field: the
// bytes counted are the frames', not those of the platform's clock. A file of its own: a clock of
// another test's would make the frames' calls of it polymorphic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldFrames, NOT_DRAWN } from './frames.ts'
import { FRAMES, settledRuns } from './allocation.fixture.ts'

test('a world that never touches its clock steps its frames allocating nothing, its controller never asked for the real time', async (t) => {
  const timeline = { currentTime: 0 }
  Object.assign(globalThis, { document: { timeline } })
  t.after(() => delete (globalThis as { document?: unknown }).document)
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
    timeline.currentTime += 1000 / 60
    frames.step(controls, scene)
    frames.dispatch(metrics)
  })
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.equal(asked, 0, 'the controller never asked')
  assert.ok(real[0] > 0, 'the hooks told the real seconds')
})
