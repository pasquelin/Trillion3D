// What a fall does not cast again (`ragdollBrace.cpp`), counted frame by frame as the scene's
// casts (`jolt_scene_cast_visits`), each bound from the casts' own sites as
// `ragdollReflexCost.test.ts` counts them: a hand down where its cast met the ground is not cast
// under again while it stays there (`handDown`, `Reflexes::footing`), and its soles' ends are cast
// under for its landing only once it is slow (`hasLanded`, `feetBearing`). Lengths in metres,
// speeds in metres a second; the ground's top at 0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { centreOf, HUMANOID, lineOf, lowestOf, pointOf } from './ragdollBehaviour.fixture.ts'
import { tuned } from './ragdollBehaviourBody.fixture.ts'
import { motionOf, solesOf } from './ragdollBehaviourStand.fixture.ts'
import { FELLS, NO_REFLEXES, shove, standing } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The most casts its chest's path takes at a step: its chords (`ragdollBrace.cpp`
 *  PREDICT_CHORDS). */
const CHORDS = 2
/** How near the ground a hand's end or a sole comes to touch it (`fall.touch`); how slowly a fall
 *  moves before its feet are asked whether they bear it (`fall.landStill`). */
const TOUCH = tuned('fall.touch') * HUMANOID.leg
const STILL = tuned('fall.landStill') * HUMANOID.leg

/** The parts that end `ragdoll`'s arms, left then right: its hands, else its forearms
 *  (`ragdollArms.h` endOf). */
const armEnds = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => {
    const hand = ragdoll.asset.parts.findIndex((p) => p.role === 'hand' && p.side === side)
    return hand >= 0 ? hand : ragdoll.part('lowerArm', side).index
  })

/** How high over the ground the lowest point of part `k`'s capsule end away from its joint
 *  stands: a hand's, as its fall reads it (`handDown`). */
function endLow(ragdoll: Ragdoll, k: number) {
  const part = ragdoll.asset.parts[k],
    joint = pointOf(ragdoll, k, part.joint.position)
  const middle = centreOf(ragdoll, k),
    half = lineOf(ragdoll, k).multiplyScalar(part.halfHeight)
  const [a, b] = [middle.clone().add(half), middle.clone().sub(half)]
  return (a.distanceTo(joint) >= b.distanceTo(joint) ? a : b).y - part.radius
}

/** Whether a lowest point `low` lies on the ground: within `fall.touch` of it. */
const lies = (low: number) => Math.abs(low) < TOUCH

/** The fall from a hard shove, its head unguarded (`ragdollReflexCost.test.ts` fallCasts): frame
 *  by frame, as its step begins, whether both its arms' ends lie on the ground, whether each of its
 *  soles does, and how fast its centre moved over the frame before; the casts the frame takes;
 *  and the first frame its balance is lost in. */
async function fallOnHands() {
  const { world, ragdoll } = await standing({ reflexes: { protectHead: 0, getUp: 0 }, frames: 20 })
  const visits = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const [ends, soles, body] = [armEnds(ragdoll), solesOf(ragdoll), motionOf(ragdoll)]
  shove(ragdoll, [0, 0, -1], FELLS)
  const frames: { hands: boolean; soles: boolean[]; speed: number; casts: number }[] = []
  let lost = -1
  for (let f = 0; f < 240; f++) {
    const hands = ends.every((k) => lies(endLow(ragdoll, k))),
      down = soles.map((k) => lies(lowestOf(ragdoll, k)))
    const [speed, before] = [body.velocity.length(), visits()]
    world.run(1)
    frames.push({ hands, soles: down, speed, casts: visits() - before })
    body.read()
    if (lost < 0 && ragdoll.is('lostBalance')) lost = f
  }
  return { frames, lost }
}

test("falling on, its hands down where their casts met the ground are not cast under again: its hands at rest, a frame casts its chest's path and what of its soles is not at rest", async () => {
  const { frames, lost } = await fallOnHands()
  // Each frame of its fall whose hands lay on the ground as the frame before began too — cast
  // under then, or known —, moving faster than its feet are asked whether they bear it: its
  // chest's path, and one under each sole that did not lie on the ground at both those frames.
  const rest = frames.flatMap((frame, f) => {
    const was = f > 0 ? frames[f - 1] : undefined
    if (lost < 0 || f - 1 < lost || !was?.hands || !frame.hands || frame.speed <= STILL) return []
    const moved = frame.soles.filter((on, s) => !on || !was.soles[s]).length
    return [{ f, casts: frame.casts, most: CHORDS + moved }]
  })
  const read = rest.map(({ f, casts, most }) => `${f} (${casts} of ${most})`).join(', ')
  const told = `balance lost at frame ${lost}; hands at rest at frame (casts of most): ${read}`
  assert.ok(rest.length > 0, `its hands come to rest on the ground while it still falls: ${told}`)
  assert.ok(
    rest.every(({ casts, most }) => casts <= most),
    `no cast under its hands while they rest: ${told}`,
  )
})

/** The humanoid let go of as its trunk is thrown down at `FELLS`: limp, every fall reflex off but
 *  its over-wall's — which keeps its reflexes running (`reflexesRun`) and, no wall met, casts
 *  nothing —: no muscle, brace nor guard, its landing's look at its feet (`hasLanded`) all that
 *  casts in its fall. Frame by frame, how fast its centre moved over the frame before, and the
 *  casts the frame takes. */
async function thrownDown() {
  const { world, ragdoll } = await standing({ frames: 20 })
  const visits = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const body = motionOf(ragdoll)
  ragdoll.reflexes = { ...NO_REFLEXES, overWall: 1 }
  ragdoll.fall()
  shove(ragdoll, [0, -1, 0], FELLS)
  const frames: { speed: number; casts: number }[] = []
  for (let f = 0; f < 120; f++) {
    const [speed, before] = [body.velocity.length(), visits()]
    world.run(1)
    frames.push({ speed, casts: visits() - before })
    body.read()
  }
  return frames
}

test("thrown down dead, its soles' ends are cast under only once it is slow: no frame casts while it falls faster than its landing looks at its feet", async () => {
  const fast = (await thrownDown()).filter(({ speed }) => speed > STILL)
  const casts = fast.map((frame) => frame.casts).join(',')
  const told = `${fast.length} frames faster than ${STILL.toFixed(3)} m/s, casting ${casts}`
  assert.ok(fast.length > 0, `it falls: ${told}`)
  assert.ok(
    fast.every((frame) => frame.casts === 0),
    `nothing cast while it falls fast: ${told}`,
  )
})
