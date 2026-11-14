// A page's per-step hook (`world.physics.onStep`) run whole, page and worker, on the committed
// module (`../session/liveWorld.fixture.ts`): once a step, in order, whatever the frames; what it
// writes lands on its step; what it reads is the state `stepDelay` steps before — the same stream
// at any display rate, a late worker's catch-ups included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { liveWorld } from '../session/liveWorld.fixture.ts'

/** Steps the script runs. */
const STEPS = 100

/** A crate of 1 kg falling from rest, 50 m up, that nothing slows: pushed 20 m/s up by the hook at
 *  step 30, launched at 5 m/s up at step 60, its vertical velocity read at each step. Run at frames
 *  of `seconds`, the worker's results reaching the page a frame `late` or not: the steps the hook
 *  was told, what it read, and the world's gravity and step delay. */
async function script(seconds: number, late: boolean) {
  const world = await liveWorld()
  try {
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.position.set(0, 50, -20)
    crate.physics = { type: 'dynamic', mass: 1, damping: { linear: 0, angular: 0 } }
    world.scene.add(crate)
    const { handle } = world.physics
    const [told, read]: [number[], number[]] = [[], []]
    handle.onStep((step) => {
      told.push(step)
      read.push(crate.physics!.velocity.y)
      if (step === 30) crate.physics!.applyImpulse(0, 20, 0)
      if (step === 60) crate.physics!.velocity.set(0, 5, 0)
    })
    world.late = late
    while (told.length < STEPS) world.frame(seconds)
    assert.equal(handle.error, null)
    const { gravity, stepDelay } = handle
    return { told: told.slice(0, STEPS), read: read.slice(0, STEPS), gravity, stepDelay }
  } finally {
    world.restore()
  }
}

test('a hook runs once a step in order, its writes land on its step, and it reads the state five steps before, at any frame rate', async () => {
  const at60 = await script(PHYSICS_STEP, false)
  assert.deepEqual(
    at60.told,
    Array.from({ length: STEPS }, (_, i) => i + 1),
  )
  assert.equal(at60.stepDelay, 5)
  const g = -at60.gravity.y,
    dt = PHYSICS_STEP
  /** The crate's velocity after step `n`: at rest before the first, pushed at 30, launched at 60. */
  const after = (n: number) =>
    n <= 0 ? 0 : n < 30 ? -g * n * dt : n < 60 ? 20 - g * n * dt : 5 - g * (n - 59) * dt
  at60.read.forEach((v, i) => {
    const expected = after(i + 1 - at60.stepDelay)
    assert.ok(Math.abs(v - expected) < 1e-3, `step ${i + 1}: read ${v}, not ${expected}`)
  })
  for (const [seconds, late] of [
    [1 / 30, false],
    [1 / 144, false],
    [1 / 20, true],
  ] as const) {
    const other = await script(seconds, late)
    assert.deepEqual(other.told, at60.told, `told at ${seconds} s`)
    assert.deepEqual(other.read, at60.read, `read at ${seconds} s${late ? ', late' : ''}`)
  }
})
