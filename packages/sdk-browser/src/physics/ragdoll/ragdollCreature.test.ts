// A body that is no person (`ragdollCreature.fixture.ts`, the row `otherSkeletons`,
// `ragdollReflexes.h` law 13): a quadruped with a tail and a bird let go of in the air fall as
// their kinds' ragdolls — every part finite, none through the floor, at rest with every joint
// within its limits, told passive —; standing, the quadruped's tail let go hangs under it within
// its cones; an act drives the parts it has, a force moving it; and a person is no passive body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { lowestOf, made, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { bird, limitsReach, quadruped } from './ragdollCreature.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far past its limits a joint may stand as Jolt holds them under a body's weight: a tenth of
 *  its cone's reach, a twentieth of a radian of its twist. */
const SLACK = { swing: 1.1, twist: 0.05 }
/** How far a part may sink into the floor, metres: Jolt's contact margin. */
const SINK = 0.02
/** How high its paws are let go of over the floor, metres. */
const DROP = 0.4

/** `ragdoll` let go of, limp, run until at rest or `most` seconds: whether it rested, how low any
 *  part's capsule came and whether every part stayed finite. */
function dropped(world: World, ragdoll: Ragdoll, most: number) {
  ragdoll.fall()
  let low = Infinity,
    finite = true
  for (let f = 0; f < most / STEP && !ragdoll.is('settled'); f++) {
    world.run(1)
    ragdoll.parts.forEach(({ position: { x, y, z } }, k) => {
      finite &&= Number.isFinite(x + y + z)
      low = Math.min(low, lowestOf(ragdoll, k))
    })
  }
  return { rested: ragdoll.is('settled'), low, finite }
}

/** The worst of `ragdoll`'s joints against their limits now (`limitsReach`), its root's none. */
function worstJoint(ragdoll: Ragdoll) {
  const reaches = ragdoll.parts.slice(1).map(({ index }) => limitsReach(ragdoll, index))
  return { swing: maxOf(reaches.map((r) => r.swing)), twist: maxOf(reaches.map((r) => r.twist)) }
}

/** Whether `worst` stands within the joints' limits (`SLACK`); what it is, told. */
const within = (worst: ReturnType<typeof limitsReach>) =>
  [
    worst.swing < SLACK.swing && worst.twist < SLACK.twist,
    `swing ${n(worst.swing)} of its cone, twist ${n(worst.twist)} rad past its range`,
  ] as const

for (const [kind, build] of [
  ['quadruped with a tail', quadruped],
  ['bird', bird],
] as const)
  test(`a ${kind} let go of in the air falls as its kind's ragdoll: nothing through the floor, at rest with every joint within its limits, told passive`, async () => {
    const world = await ragdollWorld()
    const { ragdoll } = made(world, [0, DROP, 0], { of: build() })
    const { rested, low, finite } = dropped(world, ragdoll, 8)
    assert.ok(finite, 'a part went non-finite')
    assert.ok(rested, 'it came to rest')
    assert.ok(low > -SINK, `no part through the floor: ${n(low)} m`)
    const [inside, told] = within(worstJoint(ragdoll))
    assert.ok(inside, `its joints within their limits: ${told}`)
    assert.ok(ragdoll.is('passive') && ragdoll.is('fallen'), 'told passive, and fallen')
  })

test('a quadruped standing, its tail let go: the tail hangs under its root, each of its joints within its cone', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { of: quadruped() })
  ragdoll.mode = 'active'
  world.run(30)
  const tail = ragdoll.parts.filter((part) => part.role === 'tail')
  const [root, tip] = [tail[0], tail[tail.length - 1]]
  const rest = root.position.y - tip.position.y
  for (const part of tail) part.strength = 0
  world.run(frames(2))
  // Its three cones of 30°, each turned down to its edge: its tip's bone 0.16 m under its root's.
  const hangs = root.position.y - tip.position.y
  assert.ok(hangs > rest + 0.1, `its tip ${n(hangs)} m under its root, ${n(rest)} m as it stood`)
  for (const part of tail) {
    const [inside, told] = within(limitsReach(ragdoll, part.index))
    assert.ok(inside, `tail ${part.index}: ${told}`)
  }
  assert.ok(ragdoll.is('standing'), 'its legs held as animated')
})

test('a body with nothing to stand on is passive, a person not; an act drives the parts it has: a force moves it', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { of: quadruped() })
  const person = made(world, [3, 0, 0]).ragdoll
  for (const body of [ragdoll, person]) body.mode = 'active'
  world.run(30)
  assert.ok(ragdoll.is('passive') && !person.is('passive'))
  const before = ragdoll.parts[0].position.clone()
  ragdoll.act('force', { toward: { x: 1, y: 0, z: 0 }, value: 1 })
  world.run(30)
  assert.ok(ragdoll.is('acting'), 'a force it takes')
  const moved = ragdoll.parts[0].position.x - before.x
  assert.ok(moved > 0.05, `pushed by its own weight across, it went ${n(moved)} m`)
})
