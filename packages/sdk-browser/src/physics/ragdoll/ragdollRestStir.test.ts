// At rest after its fall, a ragdoll stays at rest through a stir — a tap, a contact's jitter —: it
// lies anew only when moved fast or for long, and is told settled once; moved, its relaxed muscles
// keep the pose it rested in last, never the one it first landed in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { lowestOf, made, watch } from './ragdollBehaviour.fixture.ts'
import { setMotion, turnBetween } from './ragdollBehaviourBody.fixture.ts'
import { heard, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A tap up on its head as it lies, N·s: some 0.13 to 0.17 m/s on its 5.7 kg head (as the module
 *  evens its masses) — faster than rest (0.08 m/s), not three times it — for a frame or two, the
 *  ground stopping it. */
const TAP = 1

test('at rest after its fall, a tap on its head leaves it at rest: settled is told once', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // A plain fall, no guard of its head: what the tap stirs is its rest alone.
  ragdoll.reflexes = { protectHead: 0 }
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  for (let f = 0; f < 600 && !told.includes('settled'); f++) world.run(1)
  assert.ok(told.includes('settled'), `it came to rest (${told})`)
  // At rest past its writhe, every part slow for well over its rest time.
  world.run(90)
  const before = told.length
  const head = ragdoll.part('head')
  const centre = new Vector3(...ragdoll.asset.parts[head.index].center)
    .applyQuaternion(head.quaternion)
    .add(head.position)
  ragdoll.hit(centre, { x: 0, y: TAP, z: 0 })
  world.run(120)
  const after = told.slice(before)
  assert.ok(!after.includes('settled'), `the tap told it settled anew (${after})`)
  assert.ok(ragdoll.settled, 'it is at rest')
})

/** Its muscles as strong as the page makes them: lying, they keep a tenth of each joint's load —
 *  enough to turn a limb in the air within a toss, not to drag one along the ground. */
const STRONGEST = 4
/** How far a joint may turn as it flies, tossed up whole, rad: its relaxed muscles holding the pose
 *  it rested in, nothing turns it. */
const KEPT = 0.05
/** Frames it must fly for the pull of a pose it does not lie in to show. */
const FLOWN = 20

/** Each part's turn in its parent's (none for the root). */
const jointTurns = (ragdoll: Ragdoll) =>
  ragdoll.parts.map((part, k) => {
    const parent = ragdoll.asset.parts[k].parent
    if (parent < 0) return null
    return new Quaternion()
      .copy(ragdoll.parts[parent].quaternion)
      .invert()
      .multiply(part.quaternion)
  })

test('at rest again after it was rolled over, tossed up whole it keeps the shape it rests in, not the one it first landed in', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world)
  ragdoll.reflexes = { getUp: 0, writhe: 0 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(30)
  shove(ragdoll, [0, 0, -1], 180)
  const rest = (what: string) => {
    for (let f = 0; f < 600 && !run.has(RAGDOLL_STATUS.rested); f++) run.run(1)
    assert.ok(run.has(RAGDOLL_STATUS.rested), `${what}, it came to rest`)
  }
  rest('fallen')
  // Rolled over: thrown up spinning about its length, its limbs flung out, it lands another way.
  setMotion(world, ragdoll, [0, 2.5, 0], [0, 0, 8])
  run.run(10)
  rest('rolled over')
  ragdoll.strength = STRONGEST
  setMotion(world, ragdoll, [0, 3, 0], [0, 0, 0])
  const lay = jointTurns(ragdoll)
  let turned = 0,
    flown = 0
  for (let f = 0; f < 60; f++) {
    run.run(1)
    if (minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k))) < 0.03) continue
    flown++
    jointTurns(ragdoll).forEach((turn, k) => {
      const was = lay[k]
      if (turn && was) turned = Math.max(turned, turnBetween(turn, was))
    })
  }
  assert.ok(flown >= FLOWN, `it flew ${flown} frames, ${FLOWN} asked`)
  assert.ok(turned <= KEPT, `a joint turned ${turned.toFixed(3)} rad as it flew, ${KEPT} at most`)
})
