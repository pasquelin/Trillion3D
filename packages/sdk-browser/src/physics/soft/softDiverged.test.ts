import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, EVENT, FLAG } from '../../../../sdk-core/src/physics/layout.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { events, startModule, type Module } from '../module.fixture.ts'
import { addBox, BOX, CLOTH, flatCloth, FLOOR, settle, softWorld } from './soft.fixture.ts'
import { stateDump } from '../stateDump.fixture.ts'

/** `stateDump`'s motion as the reference module simulates this scene, with each step's events
 *  hashed as a set. It proves the poses, the soft words and the event set equal the reference's,
 *  not its event order: the canonical order of the merged records is the accepted route. A soft
 *  body takes a 1 cm thickness (`SOFT_VERTEX_RADIUS`): the same module built with a radius of 0
 *  gives the reference's own, `d54edc7d…` (motion) and `014b9452…` (whole), so the thickness alone
 *  moves it. A contact's impulse takes its bodies' turn and bounce: with every event's impulse
 *  word zeroed, the modules with and without the turn and bounce give the same two hashes
 *  (`167f1388…` and `6bd49e2d…`), so only the impulses move. The one impulse estimate of rigid and
 *  soft touches moved them again (`308bb20e…` and `d5cc715a…` before): with every impulse zeroed
 *  and each step's events sorted, the module before it and this one give the same two hashes
 *  (`167f1388…` and `65b9a780…`), so only the impulses and the event order move. Its volume
 *  declares the gas the reference's default gave it (`REFERENCE_PRESSURE`). A soft body starts
 *  just off its rest shape (`SOFT_IMPERFECTION`, `soft.cpp`), which moved them again (`61d4ead1…`
 *  and `18b54d36…` before, which the same module built with no imperfection still gives). The
 *  reference's body defaults (linear damping 0.01, no angular damping, friction 0.7 and restitution
 *  0.3 averaged, a 10 m/s² restitution threshold) and Jolt's own contact estimate moved them again
 *  (`a271ae3d…` and `1909ce77…` before). Jolt past v5.6.0 (6a985659) moved them again (`5de94946…`
 *  and `5cd6e9c5…` before): its cloth's attachments and bends take an approximate reciprocal square
 *  root, its contacts their cached tangents and a friction clamp by it (#2141); two runs give the
 *  same two hashes. The world's penetration slop of 5 mm, the bodies pressed out of each other
 *  past it, moved them again (`0db52bf1…` and `eff8f3eb…` at 2 cm before). */
const DEVELOP_MOTION = '565cb9582fe8a74abbd3650dfc89078a0932caaae7ca45d982f7b281a0519929'
/** `stateDump` whole, vertices bit for bit, as the write-back of one matrix per body gives it, the
 *  events in the order the engine sent them (see `stateDump`), not the module's callback order. */
const FULL_DUMP = '70ea680040b18695d6579690ec9f79bfc488731d8b2c2d706a3a462a605ccb37'

test('a finite scene steps exactly as before, but for pinned cloths that never stretch and the thickness of soft bodies', async () => {
  assert.deepEqual(stateDump(await startModule()), { motion: DEVELOP_MOTION, full: FULL_DUMP })
})

/** A module whose cloth rests on the floor and on a box (the pairs entered), all wanting events;
 *  then the body `index` sent to `x`, not finite, in a step of no time. */
async function spoiled(index: number, x: number, cone = false) {
  const jolt = await softWorld()
  const record = flatCloth(jolt, 1, [], true)
  addBox(jolt, 1, 0.1, FLAG.events)
  settle(jolt, record, 2)
  const writer = new CommandWriter()
  // A view cone: a body gone non-finite is in none, and is named all the same.
  if (cone) writer.view([0, 1, 5], [0, 0, -1], 0.5, 400)
  writer.teleport(index & BODY_INDEX, [x, 1, 0], [0, 0, 0, 1])
  const posed = jolt.step(writer.take(), 0)
  return { jolt, record, posed }
}

/** The bodies the last step's leaves named beside `id`, sorted. */
const leftBy = (jolt: Module, id: number) =>
  events(jolt)
    .filter((e) => e[0] === EVENT.end && (e[1] === id || e[2] === id))
    .map((e) => (e[1] === id ? e[2] : e[1]))
    .sort()

test('a soft body whose vertices go non-finite sends none, is named once, and leaves', async () => {
  for (const x of [NaN, Infinity, -Infinity]) {
    const { jolt, record } = await spoiled(CLOTH, x)
    assert.equal(jolt.soft().length, 0, `${x}: no vertex reaches the page`)
    assert.deepEqual(jolt.diverged(), [CLOTH], `${x}: named`)
    assert.deepEqual(leftBy(jolt, CLOTH), [FLOOR, BOX].sort(), `${x}: its pairs left`)
    // Commands the page wrote before it heard are skipped; its removal frees the slot.
    const writer = new CommandWriter()
    writer.teleport(CLOTH & BODY_INDEX, [0, 1, 0], [0, 0, 0, 1])
    jolt.step(writer.take(), 1 / 60)
    assert.deepEqual(jolt.diverged(), [], `${x}: named once`)
    writer.remove(CLOTH & BODY_INDEX)
    jolt.step(writer.take(), 0)
    flatCloth(jolt, 1, [])
    assert.ok(settle(jolt, record, 1 / 60).every(Number.isFinite), `${x}: a new body takes it`)
  }
})

test('a rigid body whose pose goes non-finite sends none, is named once, and leaves', async () => {
  for (const [x, cone] of [NaN, Infinity, -Infinity].flatMap(
    (x) =>
      [
        [x, false],
        [x, true],
      ] as const,
  )) {
    const { jolt, posed } = await spoiled(BOX, x, cone)
    assert.equal(posed, 0, `${x}: no pose reaches the page`)
    assert.deepEqual(jolt.diverged(), [BOX], `${x}: named`)
    assert.deepEqual(leftBy(jolt, BOX), [FLOOR, CLOTH].sort(), `${x}: its pairs left`)
    jolt.step(null, 1 / 60)
    assert.deepEqual(jolt.diverged(), [], `${x}: named once`)
  }
})
