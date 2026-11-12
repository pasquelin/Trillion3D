// Every row of the catalogue (`RAGDOLL_BEHAVIOURS`) is shown on the test humanoid as the row says
// — its scene built from `needs`, the body put in its `from`, `ragdoll.show(id)` —, and does what
// the row says: its `events` told in order, and `ends` reached `within` seconds. One scene a need,
// one start a state, no case a row: what a page builds its lab from runs here first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_BEHAVIOURS,
  type RagdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  made,
  personJoints,
  STEP,
  withHands,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { n, reader } from './ragdollBehaviourBody.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The test humanoid's measures before it is made (`ragdollBehaviour.fixture.ts` HUMANOID): what
 *  a scene is sized by; and how far its soles' front stands ahead of its place, m — its calves'
 *  ends, as round as they are. */
const HEIGHT = 1.8
const LEG = 0.9
const SOLE = 0.05

/** What `need` puts in `world` before the body: how high the body then stands, and the object it
 *  is given. */
function built(world: World, need: RagdollNeed): { stand?: number; object?: Mesh } {
  if (need.kind === 'ledge') {
    const top = need.height * HEIGHT,
      edge = -(SOLE + need.ahead * LEG)
    block(world, [4, top, 4], [0, top / 2, edge + 2])
    return { stand: top }
  }
  if (need.kind === 'wall') {
    const [top, near] = [need.height * HEIGHT, -need.ahead * LEG]
    block(world, [3, top, 0.2], [0, top / 2, near - 0.1])
  }
  if (need.kind === 'object') return { object: block(world, [0.2, 0.2, 0.2], [0.6, 1, 0], 2) }
  if (need.kind === 'weapon')
    return { object: block(world, [0.04, 0.06, 0.3], [0.5, 1.2, -0.3], 1) }
  return {}
}

/** Runs `world` until `done`, `most` seconds at most; whether it came. */
function until(world: World, done: () => boolean, most: number) {
  for (let f = 0; f < most / STEP && !done(); f++) world.run(1)
  return done()
}

/** The humanoid in `row`'s scene, in the state the row starts from. */
async function staged(row: RagdollBehaviour) {
  const world = await ragdollWorld()
  const scene = row.needs.map((need) => built(world, need))
  const stand = scene.find((s) => s.stand !== undefined)?.stand ?? 0
  const object = scene.find((s) => s.object)?.object
  const { ragdoll } = made(world, [0, stand, 0], { asset: (a) => withHands(personJoints(a)) })
  ragdoll.mode = 'active'
  world.run(30)
  if (row.needs.some((need) => need.kind === 'weapon')) {
    world.wanted.add(joint.fixed(ragdoll.part('hand', 1), object!, { collide: false }))
    world.touch()
    world.run(10)
  }
  if (row.from === 'lying') {
    ragdoll.reflexes = { getUp: 0 }
    ragdoll.fall()
    assert.ok(
      until(world, () => ragdoll.is('settled'), 10),
      `${row.id}: it lay at rest first`,
    )
  }
  if (row.from === 'gripping') {
    ragdoll.show('grab')
    assert.ok(
      until(world, () => ragdoll.is('gripping'), 3),
      `${row.id}: it gripped first`,
    )
  }
  return { world, ragdoll, object }
}

/** Whether `told` holds `events` in their order, others between. */
function inOrder(told: readonly string[], events: readonly string[]) {
  let from = 0
  for (const event of events) {
    const at = told.indexOf(event, from)
    if (at < 0) return false
    from = at + 1
  }
  return true
}

/** A joint's row is the page's to start: an object welded to the hand goes where the arm goes — a
 *  box put in the hand as it is welded, where the module holds it read from its poses. */
function held(world: World, ragdoll: Ragdoll) {
  const hand = ragdoll.part('hand', 1)
  const box = block(world, [0.1, 0.1, 0.1], hand.position.toArray(), 1)
  world.wanted.add(joint.fixed(hand, box, { collide: false }))
  world.touch()
  const run = reader(world, -1, [box])
  const gap = () => hand.position.distanceTo(run.poses[0].position)
  run.run(5)
  const before = gap()
  ragdoll.hit(hand.position, { x: 0, y: 0, z: -10 })
  run.run(30)
  assert.ok(Math.abs(gap() - before) < 0.02, `the box left its hand (${n(gap())} m, ${n(before)})`)
}

for (const row of RAGDOLL_BEHAVIOURS as readonly RagdollBehaviour[])
  test(`${row.id}: shown as its row says, it tells ${row.events.join(', ') || 'nothing'} and is ${row.ends} within ${row.within} s`, async () => {
    const { world, ragdoll, object } = await staged(row)
    const told = heard(ragdoll),
      id = row.id as RagdollBehaviourId
    if (row.trigger.kind === 'joint') {
      assert.throws(() => ragdoll.show(id), RangeError, 'a joint is the page’s to add')
      held(world, ragdoll)
    } else ragdoll.show(id, object ? { object } : {})
    world.run(Math.ceil(row.within / STEP))
    assert.ok(inOrder(told, row.events), `it told ${told.join(', ') || 'nothing'}`)
    assert.ok(ragdoll.is(row.ends), `it is ${row.ends} (told ${told.join(', ') || 'nothing'})`)
  })
