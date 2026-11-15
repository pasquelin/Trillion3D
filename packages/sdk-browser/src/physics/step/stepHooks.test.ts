// The page's per-step hooks (`world.physics.onStep`) on a fake worker: with none, a frame sends its
// steps in one advance as before; with one, each step the frame owes is told to the hooks, then
// sent apart with their writes; a world at rest runs them and is sent a step only once they wake
// it, standing at the step before; a hook removed, or the world disposed, runs no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fakeWorkers, idleTick, loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'

/** A world's physics on a fake worker, ready, one crate in it; `hook` notes in `steps` each step it
 *  runs at, and pushes the crate at those `pushed` holds; `told` lists the commands and the
 *  advances the page sent since the last call. */
async function world() {
  const sent: { type: string; to?: number; steps?: number; apart?: boolean }[] = []
  const { workers, restore } = fakeWorkers((message) => sent.push(message as never))
  const scene = new Group()
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), true)
  await loaded()
  workers[0].onmessage({ data: { type: 'ready' } })
  const crate = new Mesh(box(), new Material('meshStandard'))
  crate.physics = 'dynamic'
  scene.add(crate)
  sent.length = 0
  const told = () =>
    sent
      .splice(0)
      .flatMap(({ type, to, steps, apart }) =>
        type === 'commands'
          ? [type]
          : type === 'advance'
            ? [`${to}/${steps}${apart ? ' apart' : ''}`]
            : [],
      )
  const steps: [number, number][] = [],
    pushed = new Set<number>()
  const hook = (step: number, dt: number) => {
    steps.push([step, dt])
    if (pushed.has(step)) crate.physics!.applyImpulse(0, 1, 0)
  }
  /** A frame `count` fixed steps after the last: its time set, then run (`frames/frames.ts`). */
  const frame = (count: number) => (physics.time(count * PHYSICS_STEP), physics.frame())
  return { physics, workers, told, steps, pushed, hook, frame, restore }
}

test('with no hook a frame sends its steps in one advance; with one, each step apart after the hooks told it, their writes with it', async () => {
  const { physics, workers, told, steps, pushed, hook, frame, restore } = await world()
  try {
    frame(1.5)
    assert.deepEqual(told(), ['commands', '1/1'], 'the crate made at the first step')
    frame(2)
    assert.deepEqual(told(), ['3/2'], 'no hook: the frame’s two steps in one advance')
    const off = physics.handle.onStep(hook)
    ;[4, 5, 6].forEach((step) => pushed.add(step))
    frame(2.75)
    assert.deepEqual(told(), [
      ...['commands', '4/1 apart'],
      ...['commands', '5/1 apart'],
      ...['commands', '6/1 apart'],
    ])
    assert.deepEqual(steps, [
      [4, PHYSICS_STEP],
      [5, PHYSICS_STEP],
      [6, PHYSICS_STEP],
    ])
    // The newest state the page holds moves on: the clock owes the next step.
    workers[0].onmessage({ data: { ...idleTick, steps: 1, step: 6 } })
    off()
    frame(1.25)
    assert.deepEqual(told(), ['7/1'], 'its hook removed: one advance again')
    assert.equal(steps.length, 3, 'the hook removed runs no more')
  } finally {
    restore()
  }
})

test('a world at rest runs its hooks each step, sent nothing until they wake it, then standing at the step before', async () => {
  const { physics, workers, told, steps, pushed, hook, frame, restore } = await world()
  try {
    physics.handle.onStep(hook)
    frame(1.5)
    assert.deepEqual(told(), ['commands', '1/1 apart'])
    // The page's one waking message heard, the world rests at step 1.
    workers[0].onmessage({ data: { ...idleTick, steps: 1, step: 1, resting: true, heard: 1 } })
    frame(3.3)
    assert.deepEqual(told(), [], 'at rest, nothing sent')
    pushed.add(5)
    frame(3)
    assert.deepEqual(told(), ['commands', '5/1 apart', '6/1 apart', '7/1 apart'], 'woken at 5')
    assert.deepEqual(
      steps.map(([step]) => step),
      [1, 2, 3, 4, 5, 6, 7],
    )
    // Woken at 5, the world stands at 4, no state of it delivered since: the clock owes up to 9.
    frame(3)
    assert.deepEqual(
      steps.slice(7).map(([step]) => step),
      [8, 9],
    )
  } finally {
    restore()
  }
})

test('the world’s disposal removes its hooks; a hook that is no function is refused', async () => {
  const { physics, workers, steps, hook, frame, restore } = await world()
  try {
    assert.throws(() => physics.handle.onStep(3 as never), /^TypeError: physics\.onStep takes/)
    physics.handle.onStep(hook)
    frame(1.5)
    assert.equal(steps.length, 1)
    physics.dispose()
    physics.handle.enabled = true
    await loaded()
    workers.at(-1)!.onmessage({ data: { type: 'ready' } })
    frame(2)
    assert.equal(steps.length, 1, 'the hook went with the world')
  } finally {
    restore()
  }
})
