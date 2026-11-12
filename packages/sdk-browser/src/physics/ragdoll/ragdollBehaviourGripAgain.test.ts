// A grip opened and asked again, and a hand on its way (`ragdollGrab.cpp` holdGrip, grabStep and
// handStatus, `ragdollReach.ts` opened): a hand whose grip a pull past its strength opened reaches
// again as the page asks the same point once more, and grips again; a hand reaching for a point
// within its reach tells it (`RAGDOLL_STATUS.reaching`) until it grips, its grip then told by its
// own hand's bit; one stretched toward a point out of its reach never tells it. Realism: a person
// told to hold on closes the hand again whenever it slips, and an arm stretched toward what it
// cannot reach is not on its way to it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  HUMANOID,
  made,
  personJoints,
  statusOf,
  STEP,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { at, tuned } from './ragdollBehaviourBody.fixture.ts'

/** Frames it stands first; the longest a grip takes to close, s. */
const SETTLE = 30
const GRIPS_WITHIN = 1.5
/** A point of the world in the open, before and below its right shoulder: some 0.46 m from it. */
const POINT = new Vector3(0.18, 1.2, -0.3)
/** A grip's strength its arm's own weight pulls past, newtons. */
const WEAK = 1

/** The humanoid standing, balance on, `SETTLE` frames: its world, ragdoll and id. */
async function standing() {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  world.run(SETTLE)
  return { world, ragdoll, id }
}

/** `frames` frames of `world`: ragdoll `id`'s status after each, the last one written kept. */
function statuses(world: World, id: number, frames: number) {
  const seen: number[] = []
  let status = 0
  for (let f = 0; f < frames; f++) {
    world.run(1)
    status = statusOf(world, id) ?? status
    seen.push(status)
  }
  return seen
}

test(`its right hand on a point in the open at ${WEAK} N, asked it each frame: its arm's weight opens the grip, and it grips again within ${GRIPS_WITHIN} s`, async () => {
  const { world, ragdoll } = await standing()
  const told: string[] = []
  let frame = 0
  for (const event of ['grabbed', 'released'] as const)
    ragdoll.on(event, () => told.push(`${event} at ${at(frame)}`))
  const grabbed = () => told.filter((event) => event.startsWith('grabbed')).length
  for (; frame < Math.round(GRIPS_WITHIN / STEP) && grabbed() < 2; frame++) {
    ragdoll.grab(POINT, { hands: 1, strength: WEAK })
    world.run(1)
  }
  assert.ok(grabbed() >= 2, `told ${told.join(', ') || 'nothing'} in ${at(frame)}`)
})

test('a hand reaching for a point within its reach tells it until it grips, then its own hand’s grip; stretched toward one out of its reach, it never tells it', async () => {
  const within = await standing()
  within.ragdoll.grab(POINT, { hands: 1 })
  const seen = statuses(within.world, within.id, Math.round(GRIPS_WITHIN / STEP))
  const reached = seen.findIndex((status) => status & S.reaching),
    gripped = seen.findIndex((status) => status & S.gripping)
  const told = `reaching from ${at(reached + 1)}, gripping from ${at(gripped + 1)}`
  assert.ok(gripped >= 0 && reached >= 0 && reached <= gripped, told)
  const hands = seen[gripped] & (S.leftGripping | S.rightGripping)
  assert.equal(hands, S.rightGripping, `${told}: its hands' bits ${hands}`)
  const after = seen.slice(gripped + 1)
  const both = after.filter((status) => status & S.gripping && status & S.reaching)
  assert.equal(both.length, 0, `${told}: reaching on ${both.length} frames once it gripped`)
  const beyond = await standing()
  const far = tuned('grab.reach') * HUMANOID.arm + 0.3
  beyond.ragdoll.grab(new Vector3(0.18, 1.55, -far), { hands: 1 })
  const stretched = statuses(beyond.world, beyond.id, Math.round(1 / STEP))
  const reaching = stretched.filter((status) => status & S.reaching).length
  assert.equal(
    reaching,
    0,
    `stretched toward a point out of its reach: reaching on ${reaching} frames`,
  )
})
