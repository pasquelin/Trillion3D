// A standing body's steps keep its legs apart (`ragdollReflexes.h` law 1; `ragdollStep.cpp`
// besideHip, ownSide, roundOther, besideApart, swingStep). Realism and cost alike: a person who
// stumbles and steps does not rub one leg against the other — its swinging foot goes round the leg
// it stands on and comes down under its own hip, at the width it stood at —; and two parts of a
// body nearer than the world's contact distance (`CONTACTS.ahead`, the library's own, which the
// module never sets) meet a contact the world solves at each step, touching or not, and hold a
// joint at its stop when its hold aims a leg through the other. Shoved back at a leg a second, a
// footed body's second step came down 7 cm from the other ankle, its shin pressed on the other
// leg, its feet touching, and its frames cost 15 % more than a catch's. Lengths in metres.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { CONTACTS, HUMANOID } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { shod, standingBody } from './ragdollBehaviourShot.fixture.ts'
import { massOf } from './ragdollBehaviourStand.fixture.ts'
import { capsuleEnds } from './ragdollEdgeBody.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import { PUSH, SIDES } from './ragdollStumbleSteps.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Seconds it is watched after the shove: its steps, and the stance it closes after them. */
const WATCH = 3
/** A leg's parts. */
const LEG = ['thigh', 'calf', 'foot']
/** Below it, a length squared is none. */
const NONE = 1e-12

const clamp = (x: number) => Math.min(1, Math.max(0, x))

/** The least distance between the segments `p1`→`q1` and `p2`→`q2`. */
function segmentsApart(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3) {
  const d1 = q1.clone().sub(p1),
    d2 = q2.clone().sub(p2),
    r = p1.clone().sub(p2)
  const [a, e, f] = [d1.dot(d1), d2.dot(d2), d2.dot(r)]
  let s = 0,
    t = 0
  if (a <= NONE) t = e <= NONE ? 0 : clamp(f / e)
  else if (e <= NONE) s = clamp(-d1.dot(r) / a)
  else {
    const [b, c] = [d1.dot(d2), d1.dot(r)],
      denom = a * e - b * b
    s = denom > NONE ? clamp((b * f - c * e) / denom) : 0
    t = (b * s + f) / e
    if (t < 0) [t, s] = [0, clamp(-c / a)]
    else if (t > 1) [t, s] = [1, clamp((b - c) / a)]
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t))
}

/** The ranks of `ragdoll`'s leg parts on `side` (-1 its left, 1 its right). */
const legOf = (ragdoll: Ragdoll, side: number) =>
  ragdoll.asset.parts.flatMap((part, k) =>
    LEG.includes(part.role) && part.side === side ? [k] : [],
  )

/** How near `ragdoll`'s legs stand now: the least gap between a part of one and a part of the
 *  other, capsule to capsule (`capsuleEnds`, less their radii), and the two parts. */
function legsGap(ragdoll: Ragdoll) {
  const parts = ragdoll.asset.parts
  let least = Infinity,
    which = ''
  for (const a of legOf(ragdoll, -1))
    for (const b of legOf(ragdoll, 1)) {
      const [p1, q1] = capsuleEnds(ragdoll, a),
        [p2, q2] = capsuleEnds(ragdoll, b)
      const gap = segmentsApart(p1, q1, p2, q2) - parts[a].radius - parts[b].radius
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
