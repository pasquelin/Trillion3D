import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { lowestOf, made, statusOf } from './ragdollBehaviour.fixture.ts'
import { centreOf, heard, shove } from './ragdollReflexes.fixture.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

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
  // In the air nothing pushes it across: its legs let go of between the two frames go with it. A
  // leg let go of held toward rest for a frame would take a third of its 22 kg's share (some 12 %).
  const [early, late] = [across[1], across[8]]
  assert.ok(late > 0.9 * early, `its momentum across is its own (${early} m/s, then ${late})`)
})

test('let go 0.4 m over the ground, it lands on its feet: its balance kept, never fallen, its soles on the ground', async () => {
  const world = await ragdollWorld()
  // Its model stays where it was let go: it stands 0.4 m under its animation.
  const { ragdoll } = made(world, [0, 0.4, 0])
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  let fell = false
  for (let f = 0; f < 150; f++) {
    world.run(1)
    fell ||= ragdoll.fallen
  }
  const calves = ([-1, 1] as const).map((side) => ragdoll.part('calf', side).index)
  const [soles, pelvis] = [
    minOf(calves.map((k) => lowestOf(ragdoll, k))),
    ragdoll.parts[0].position.y,
  ]
  assert.ok(!told.includes('lostBalance'), `it kept its balance (${told})`)
  assert.ok(!fell, 'on its feet under its animation, it never read fallen')
  assert.ok(Math.abs(soles) < 0.01, `its soles stand on the ground (${soles.toFixed(3)} m over it)`)
  assert.ok(pelvis > 0.85, `its pelvis stands over them (${pelvis.toFixed(3)} m)`)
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

test('in a world with no gravity nothing weighs: its balance on, it holds its pose and answers a hit', async () => {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = world.place()
  world.run(2)
  const animated = ragdoll.parts.map(({ position }) => [...position.elements])
  ragdoll.mode = 'active'
  world.run(120)
  const strays = ragdoll.parts.map(({ position }, k) => gap(position.elements, animated[k]))
  assert.ok(maxOf(strays) < 0.02, `held as animated, every part within 2 cm (${strays})`)
  const arm = ragdoll.part('lowerArm', -1)
  ragdoll.hit(arm.position, { x: 0, y: 0, z: -20 })
  world.run(3)
  const knocked = gap(arm.position.elements, animated[arm.index])
  assert.ok(knocked > 0.04, `a hit moves its arm (${knocked.toFixed(3)} m)`)
  world.run(120)
  const back = maxOf(ragdoll.parts.map(({ position }, k) => gap(position.elements, animated[k])))
  assert.ok(back < 0.02, `and it comes back to its pose (${back.toFixed(4)} m)`)
})

test('fallen, then carried to stand elsewhere, it stands there: the fall it was in is not begun again', async () => {
  const { world, ragdoll, told } = await standing()
  ragdoll.reflexes = { getUp: 0 }
  shove(ragdoll, FRONT, 180)
  world.run(180)
  assert.ok(ragdoll.fallen, 'it fell')
  // The game stands its actor back up 5 m aside: past a metre in a frame, its bodies go with it.
  ragdoll.model.position.x = 5
  const before = told.length
  world.run(120)
  const pelvis = ragdoll.parts[0].position
  const after = told.slice(before)
  assert.ok(!after.includes('lostBalance'), `its balance kept where it was carried (${after})`)
  assert.ok(!ragdoll.fallen, 'not fallen')
  assert.ok(pelvis.y > 0.85, `its pelvis stands (${pelvis.y.toFixed(3)} m)`)
  assert.ok(Math.abs(pelvis.x - 5) < 0.2, `where it was carried (x ${pelvis.x.toFixed(3)} m)`)
})

test('its balance let go of in the middle of a step, it stumbles no more; its balance back, it stands', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world)
  const told = heard(ragdoll)
  ragdoll.mode = 'active'
  world.run(30)
  shove(ragdoll, FRONT, 40)
  const stumbling = () => ((statusOf(world, id) ?? 0) & S.stumbling) !== 0
  for (let f = 0; f < 60 && !stumbling(); f++) world.run(1)
  assert.ok(stumbling(), `it stepped to catch the shove (${told})`)
  // Held by the animation alone from here: the step it was taking is no more.
  ragdoll.reflexes = { balance: 0 }
  world.run(2)
  assert.ok(!stumbling(), 'its balance off, it takes no step')
  world.run(60)
  ragdoll.reflexes = { balance: 1 }
  world.run(120)
  assert.ok(!stumbling(), 'its balance back, it stands still')
  assert.ok(!told.includes('lostBalance') && !ragdoll.fallen, `it never fell (${told})`)
  assert.equal(told.filter((e) => e === 'stumbled').length, 1, `one step told (${told})`)
})
