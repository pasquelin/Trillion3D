// What a grip holds fast and what it hangs from (`ragdollGrab.cpp` holdsFast, gripGives;
// `ragdollReflexes.h` law 10; `ragdollActs.h` law 12): a page's grab as made — a free body no
// heavier than the body held fast, a heavier one hung from; its strength whole whatever the body's
// state; a limp body's grips felt by none —; what a hand holds fast meets its chest; an act ended
// lets go of what its hands still reached for. Realism: a person gripping a heavy crate on a ledge
// hangs from it; a hurt or knocked-out body hanging by grips that hold its weight goes on hanging;
// a box drawn to the chest rests against it, never in it; stopped before its hands close, a person
// keeps them open. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { at, frames, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { BOX, boxOnTable, GRIP_BAR, GRIP_WAIT, offEnd, underBar } from './ragdollGrip.fixture.ts'
import { crateBetweenHands } from './ragdollBehaviourObjects.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Frames its hands reach for the bar; how long it hangs once the ground is gone, s. */
const REACH = 60
const HANG = 2

/** The middle of the top of the box on the table (`boxOnTable`), 0.46 m from the right shoulder,
 *  down and ahead; a box heavier than the body's 68 kg. */
const BOX_TOP = new Vector3(BOX.at[0], BOX.at[1] + BOX.side / 2, BOX.at[2])
const HEAVY = 200

// As made, a page's grab holds fast what is no heavier than the body; a heavier free body holds it
// in place — the hand hangs from it, a point it turns about, no load it carries.
test('its right hand gripping a 200 kg box on a ledge, the ground taken away: it hangs from it, its grip kept', async () => {
  const { world, ragdoll, run, box } = await boxOnTable(HEAVY)
  ragdoll.grab(BOX_TOP, { object: box, hands: 1 })
  run.until(() => run.has(S.gripping), GRIP_WAIT)
  assert.ok(run.has(S.gripping), 'it never gripped the box')
  world.scene.remove(world.ground)
  world.touch()
  run.run(frames(HANG))
  assert.ok(run.rose.has(S.hanging), 'off its feet, it never hung from the box')
  assert.ok(!run.fell.has(S.gripping), `it let go at ${at(run.fell.get(S.gripping))}`)
  assert.ok(run.has(S.hanging), `it hangs no more from ${at(run.fell.get(S.hanging))}`)
})

/** The page's strength of each hand on the bar (`underBar`), N: its 670 N on two hands, 335 N each,
 *  under it — but over the 175 N a body of no health keeps of it (`health.floor` 0.35), and over
 *  the none a knocked-out one keeps. */
const STRENGTH = 500

/** The humanoid hanging from the bar by both hands at `STRENGTH`, the ground gone, `weaken` asked of
 *  it 0.5 s into its hang: its status's rises and falls over the `HANG` s after. */
async function hanging(weaken: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll, run } = await underBar()
  ragdoll.grab(GRIP_BAR, { strength: STRENGTH })
  run.run(REACH)
  assert.ok(run.has(S.gripping), 'it never gripped the bar')
  world.scene.remove(world.ground)
  world.touch()
  run.run(frames(0.5))
  assert.ok(run.has(S.gripping), `its grips of ${STRENGTH} N let it go before it was weakened`)
  weaken(ragdoll)
  run.run(frames(HANG))
  return run
}

// As made (`grip.load` 0) the page's strength is the hand's whole, whatever is left of the body:
// what it holds there it holds hurt too.
test('hanging by two grips of 500 N, its health gone: they hold its 670 N on, as made', async () => {
  const run = await hanging((ragdoll) => ragdoll.act('health', { value: 0 }))
  assert.ok(!run.fell.has(S.gripping), `hurt, it let go at ${at(run.fell.get(S.gripping))}`)
})

// A limp body's grips are felt only by a hand that feels its load (`grip.load`): as made, knocked
// out, it hangs on as it hung.
test('hanging by two grips of 500 N, knocked out at once: limp, it goes on hanging, as made', async () => {
  const run = await hanging((ragdoll) => ragdoll.act('giveWay', { value: 0 }))
  assert.ok(!run.fell.has(S.gripping), `knocked out, it let go at ${at(run.fell.get(S.gripping))}`)
})

/** How far the middle of what it holds may come nearer its chest's surface than half its side,
 *  metres: a face resting on it, pressed in by the contacts' own give. */
const PRESSED = 0.02

// What a hand holds fast meets the body but its gripping end: drawn in, it rests against its chest.
test('a 2 kg box between its hands drawn in at pull 1, its stand gone: it rests against its chest, never in it', async () => {
  const { ragdoll, run, animate, side, unstand } = await crateBetweenHands(2, { pull: 1 })
  assert.ok(run.has(S.gripping), 'it never gripped the box')
  unstand()
  const chest = rankOf(ragdoll, 'chest')
  let nearest = Infinity
  const each = () => (nearest = Math.min(nearest, offEnd(ragdoll, chest, run.poses[0].position)))
  run.run(frames(1.5), each, animate)
  assert.ok(
    nearest >= side / 2 - PRESSED,
    `the box's middle came ${n(nearest)} m off its chest, its side ${n(side)} m`,
  )
})

// An act's grab ends with it: a hand still reaching for what the act was about opens with it, as
// one that had closed on it does.
test('asked to carry its crate and stopped as its hands reach for it: once the act is over, no hand grips it', async () => {
  const { world, ragdoll, object, id } = await staged(ragdollBehaviour('carryTwoHands'))
  assert.ok(object, 'its scene holds a crate')
  const run = reader(world, id)
  ragdoll.act('carry', { object })
  run.until(() => run.has(S.reaching), 3)
  assert.ok(run.has(S.reaching) && !run.has(S.gripping), 'its hands never reached for the crate')
  ragdoll.act('carry', null)
  run.run(frames(HANG))
  assert.ok(
    !run.has(S.gripping),
    `stopped, it grips the crate from ${at(run.rose.get(S.gripping))}`,
  )
})
