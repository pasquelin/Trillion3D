import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { heard, shove } from './ragdollReflexes.fixture.ts'

/** The humanoid's front: up across its right (`+x`). */
const FRONT = [0, 0, -1] as const

/** A standing active ragdoll, settled on its feet, and what it tells. */
async function standing() {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  ragdoll.mode = 'active'
  world.run(30)
  return { world, ragdoll, told: heard(ragdoll) }
}

test('a balanced ragdoll pushed lightly stays up, stepping when it must', async () => {
  for (const push of [10, 40]) {
    const { world, ragdoll, told } = await standing()
    const start = ragdoll.parts[0].position.clone()
    shove(ragdoll, FRONT, push)
    world.run(240)
    const pelvis = ragdoll.parts[0].position
    assert.ok(!told.includes('lostBalance'), `${push} N·s: it kept its balance (${told})`)
    assert.ok(!ragdoll.fallen, `${push} N·s: it never fell`)
    assert.ok(pelvis.y > 0.85, `${push} N·s: its pelvis stands (${pelvis.y.toFixed(3)} m)`)
    const moved = start.z - pelvis.z
    if (push === 40) {
      assert.ok(told.includes('stumbled'), `40 N·s: it stepped to catch the push (${told})`)
      assert.ok(moved > 0.05, `40 N·s: it stands where its step caught it (${moved.toFixed(3)} m)`)
    }
  }
})

test('pushed hard, it loses its balance and falls', async () => {
  const { world, ragdoll, told } = await standing()
  // Its get-up off: at rest after its fall it would rise within these three seconds
  // (`ragdollGetUp.test.ts`), and this is the fall's.
  ragdoll.reflexes = { getUp: 0 }
  shove(ragdoll, FRONT, 180)
  world.run(180)
  assert.ok(told.includes('lostBalance'), `it lost its balance (${told})`)
  assert.ok(ragdoll.fallen, 'it fell')
  assert.ok(ragdoll.parts[0].position.y < 0.5, 'its pelvis is down')
  assert.ok(
    told.indexOf('lostBalance') < told.indexOf('fallen'),
    `its balance went before it fell (${told})`,
  )
})
