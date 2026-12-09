// The fixed step written on a live world (`world.physics.fixedStep`) reaches the module's next step
// through the worker, in order, the session kept (`jolt_fixed_step`): a falling body falls on as it
// fell, and the restitution speed is reckoned again in the new step — the same landing dead at
// 1/60 s bounces whole at 1/120 s. Run whole, page and worker, on the committed module
// (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { rounded } from '../bodyPushes.fixture.ts'
import { bouncing, liveWorld } from './liveWorld.fixture.ts'

test('the fixed step written live is the next step’s, the session kept: a fall goes on as it fell, and a landing is reckoned at the new step', async () => {
  const world = await liveWorld()
  try {
    const { handle } = world.physics
    const { crate, land } = bouncing(world, 50)
    const session = world.physics.session()
    world.frames(30)
    const falling = () => -rounded(crate.physics!.velocity)[1]
    const before = falling()
    handle.fixedStep = 1 / 120
    world.frames(30)
    assert.ok(Math.abs(falling() - before - 9.8 * 0.5) < 0.05, `fell on: ${before} → ${falling()}`)
    assert.equal(world.physics.session(), session, 'the same session')
    // 90 m/s² past which a landing bounces: 1.5 m/s at 1/60 s, 0.75 m/s at 1/120 s.
    crate.physics!.gravityScale = 0
    handle.restitutionThreshold = 90
    assert.equal(land(), 1, 'at 1/120 s, past 0.75 m/s: it bounces whole')
    handle.fixedStep = 1 / 60
    assert.equal(land(), 0, 'at 1/60 s, short of 1.5 m/s: dead')
    assert.equal(handle.error, null)
  } finally {
    world.restore()
  }
})
