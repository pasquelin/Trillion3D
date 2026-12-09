// The restitution threshold written on a live world (`world.physics.restitutionThreshold`) reaches
// the module's next step through the worker, in order, the session kept: the same box landing at
// 1 m/s lands dead past 2 m/s and bounces whole under it. Run whole, page and worker, on the
// committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { bouncing, liveWorld } from './liveWorld.fixture.ts'

test('the restitution threshold written live is the next step’s: a landing dead past it, whole under it', async () => {
  const world = await liveWorld()
  try {
    const { land } = bouncing(world, 2, { gravityScale: 0 })
    world.physics.handle.restitutionThreshold = 120
    assert.equal(land(), 0, 'past 2 m/s at 1/60 s, dead')
    world.physics.handle.restitutionThreshold = 0
    assert.equal(land(), 1, 'the same session, it bounces whole')
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})
