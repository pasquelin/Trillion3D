// A standing body's steps keep its legs apart (`ragdollReflexes.h` law 1; `ragdollStep.cpp`
// besideHip, ownSide, roundOther, besideApart, swingStep). Realism and cost alike: a person who
// stumbles and steps does not rub one leg against the other — its swinging foot goes round the leg
// it stands on and comes down under its own hip, at the width it stood at —; and two parts of a
// body nearer than the world's contact distance (`CONTACTS.ahead`, the library's own, which the
// module never sets) meet a contact the world solves at each step, touching or not, and hold a
// joint at its stop when its hold aims a leg through the other. A second step set down beside the
// other ankle within that distance presses shin on shin: a contact solved at every step, and a leg
// held at its stop. Lengths in metres.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CONTACTS, HUMANOID } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { shod, standingBody } from './ragdollBehaviourShot.fixture.ts'
import { capsuleEnds } from './ragdollEdgeBody.fixture.ts'
import { segmentsDistance2 } from './ragdollMeasures.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import { PUSH, SIDES } from './ragdollStumbleSteps.fixture.ts'
import { ranks } from './ragdollEdgeBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** Seconds it is watched after the shove: its steps, and the stance it closes after them. */
const WATCH = 3
/** A leg's parts. */
const LEG = ['thigh', 'calf', 'foot']

/** The ranks of `ragdoll`'s leg parts on `side` (-1 its left, 1 its right). */
const legOf = (ragdoll: Ragdoll, side: number) =>
  ranks(ragdoll, (role, of) => LEG.includes(role) && of === side)

/** The two ends of part `k`'s capsule now (`capsuleEnds`), each `[x, y, z]`. */
const endsOf = (ragdoll: Ragdoll, k: number) => capsuleEnds(ragdoll, k).map((end) => end.toArray())

/** How near `ragdoll`'s legs stand now: the least gap between a part of one and a part of the
 *  other, capsule to capsule (`capsuleEnds`, less their radii), and the two parts. */
function legsGap(ragdoll: Ragdoll) {
  const parts = ragdoll.asset.parts
  let least = Infinity,
    which = ''
  for (const a of legOf(ragdoll, -1))
    for (const b of legOf(ragdoll, 1)) {
      const [p1, q1] = endsOf(ragdoll, a),
        [p2, q2] = endsOf(ragdoll, b)
      const gap = Math.sqrt(segmentsDistance2(p1, q1, p2, q2)) - parts[a].radius - parts[b].radius
      if (gap < least) [least, which] = [gap, `left ${parts[a].role}, right ${parts[b].role}`]
    }
  return { least, which }
}

test('shoved at a leg a second toward its front, its back or either side, on feet, it steps with no part of one leg coming within the contact distance of the other leg', async () => {
  for (const [name, way] of SIDES) {
    const { ragdoll, run } = await standingBody({ asset: shod })
    shove(ragdoll, way, PUSH * HUMANOID.leg * massOf(ragdoll))
    let least = Infinity,
      told = 'none read'
    run.run(frames(WATCH), (frame) => {
      const { least: gap, which } = legsGap(ragdoll)
      if (gap < least) [least, told] = [gap, `${which} ${n(gap)} m apart at frame ${frame}`]
    })
    assert.ok(
      least > CONTACTS.ahead,
      `${name}: its legs came within ${n(CONTACTS.ahead)} m of each other, ${told}`,
    )
  }
})
