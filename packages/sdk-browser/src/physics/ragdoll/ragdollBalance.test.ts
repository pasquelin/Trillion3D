import test from 'node:test'
import assert from 'node:assert/strict'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, heard, shove } from './ragdollReflexes.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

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

test('thrown up off its feet, it steps from the ground alone, is pushed by no ground, and its balance goes', async () => {
  const { world, ragdoll, told } = await standing()
  // Up and forward: its soles leave the ground for a third of a second.
  shove(ragdoll, [0, 0.99, -0.13], 300)
  let last = centreOf(ragdoll)
  const across: number[] = []
  let [lost, stepped] = [-1, -1]
  for (let f = 0; f < 20; f++) {
    world.run(1)
    const now = centreOf(ragdoll)
    across.push(Math.hypot(now.x - last.x, now.z - last.z) * 60)
    last = now
    if (lost < 0 && told.includes('lostBalance')) lost = f
    if (stepped < 0 && told.includes('stumbled')) stepped = f
  }
  // The shove reaches its bodies before its reflexes run: that step its soles are still down.
  assert.ok(stepped <= 0, `a step from the ground at the shove at most (frame ${stepped})`)
  assert.ok(lost >= 0 && lost < 15, `no sole down, its balance went (frame ${lost}, ${told})`)
  const [early, late] = [across[1], across[8]]
  assert.ok(late > 0.8 * early, `its momentum across is its own (${early} m/s, then ${late})`)
})

test('legs whose root is a thigh are no legs to balance on: active, they stand as animated', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const { parts } = ragdoll.asset
  const [thighL, calfL, thighR, calfR] = [-1, 1].flatMap((side) =>
    (['thigh', 'calf'] as const).map((role) => parts[ragdoll.part(role, side as -1 | 1).index]),
  )
  // The left thigh the root, the right leg hanging from it: no part above the left hip.
  ragdoll.setAsset({
    parts: [
      { ...thighL, parent: -1 },
      { ...calfL, parent: 0 },
      { ...thighR, parent: 0 },
      { ...calfR, parent: 2 },
    ],
  })
  world.run(2)
  const animated = ragdoll.parts.map(({ position }) => [...position.elements])
  ragdoll.mode = 'active'
  world.run(120)
  const stray = maxOf(ragdoll.parts.map(({ position }, k) => gap(position.elements, animated[k])))
  assert.ok(stray < 0.02, `held as animated, every part within 2 cm (${stray.toFixed(3)} m)`)
})

test('its balance off and nothing holding it, it falls as any active ragdoll: it lies, rests and gets up', async () => {
  const { world, ragdoll, told } = await standing()
  ragdoll.reflexes = { balance: 0 }
  ragdoll.hold = 0
  shove(ragdoll, FRONT, 60)
  world.run(600)
  assert.ok(told.includes('fallen'), `it fell (${told})`)
  assert.ok(told.includes('lostBalance'), `its fall began (${told})`)
  assert.ok(told.includes('gotUp'), `at rest after its fall, it got up (${told})`)
})
