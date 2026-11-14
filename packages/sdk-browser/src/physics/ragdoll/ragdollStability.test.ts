// A body of real masses — a hand of 0.4 kg on a forearm of 1.5, an arm of 4.1 on a chest of 12 —
// held together by its joints' solve alone (`ragdoll.cpp` stiffen, solverOn;
// `muscle.velocitySteps`, `positionSteps`), never by masses evened along its chains: limp down a
// flight of stairs, hung by both wrists, struck hard at its chest, no part flies off faster than
// its fall and its blow allow, no joint turns past its limits, none comes off its joint; and the
// module runs each part at its asset's own mass. Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block, centreOf, G, made, pointOf, STEP, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { NO_REFLEXES, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import type { Written } from './ragdollWords.fixture.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** A part's joint as its RAGDOLL made it: its parent's rank, its place and its twist and plane
 *  axes in its parent's bone frame — the axes at its swing cone's middle — and in its own
 *  (`RAGDOLL_PART_AT.jointOnParent`, `jointOnPart`), and its limits: its half cones about its
 *  normal and its plane axes, its least and its most twist (`limits`). */
interface Made {
  readonly parent: number
  readonly onParent: readonly number[]
  readonly onPart: readonly number[]
  readonly limits: readonly number[]
}

/** Each part's joint in the RAGDOLL `command` (the root's has no parent). */
function jointsOf({ words, floats }: Written): Made[] {
  const A = RAGDOLL_PART_AT
  return Array.from({ length: words[2] }, (_, k) => {
    const o = RAGDOLL_WORDS + k * RAGDOLL_PART_WORDS
    const read = (at: number, count: number) => [...floats.subarray(o + at, o + at + count)]
    return {
      parent: k === 0 ? -1 : words[o + A.parent],
      onParent: read(A.jointOnParent, 9),
      onPart: read(A.jointOnPart, 9),
      limits: read(A.limits, 4),
    }
  })
}

/** The turn from a joint's frame to its part's — its twist axis x, its plane axis z, y the plane
 *  axis across the twist one —, as Jolt's swing-twist constraint lays it (`SwingTwistConstraint`
 *  mConstraintToBody). */
function frameOf(axes: readonly number[]) {
  const x = new Vector3(axes[3], axes[4], axes[5]).normalize()
  const z = new Vector3(axes[6], axes[7], axes[8]).normalize()
  const y = z.clone().cross(x)
  const m = [x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1]
  return new Quaternion().setFromRotationMatrix({ elements: m })
}

/** How far past its limits part `k`'s joint stands now, rad: its turn from its parent's side of
 *  the joint to its own split into a swing and a twist about its twist axis as Jolt splits it
 *  (`Quat::GetSwingTwist`); the swing past the ellipse of its half cones' half-angle sines (its
 *  swing y about the normal axis, z about the plane one), the twist past its range. */
function pastLimits(ragdoll: Ragdoll, joints: readonly Made[], k: number) {
  const { parent, onParent, onPart, limits } = joints[k]
  const from = ragdoll.parts[parent].quaternion.clone().multiply(frameOf(onParent))
  const to = ragdoll.parts[k].quaternion.clone().multiply(frameOf(onPart))
  let [x, y, z, w] = from.invert().multiply(to).toArray()
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w]
  const s = Math.hypot(w, x)
  const twist = 2 * Math.atan2(x, w)
  const [sy, sz] = s > 0 ? [(w * y - x * z) / s, (w * z + x * y) / s] : [y, z]
  const [a, b] = [limits[0], limits[1]].map((half) => Math.max(Math.sin(half / 2), 1e-6))
  const out = Math.hypot(sy / a, sz / b),
    swung = Math.hypot(sy, sz)
  const swing = out > 1 ? 2 * (Math.asin(Math.min(1, swung)) - Math.asin(swung / out)) : 0
  return Math.max(swing, twist - limits[3], limits[2] - twist, 0)
}

/** How far apart part `k`'s joint stands now on its parent and on the part, m. */
function gapOf(ragdoll: Ragdoll, joints: readonly Made[], k: number) {
  const { parent, onParent, onPart } = joints[k]
  return pointOf(ragdoll, parent, onParent).distanceTo(pointOf(ragdoll, k, onPart))
}

/** The stairs' steps, each `RISE` high and `RUN` deep — 8 of them, a storey's flight's half. */
const [STEPS, RISE, RUN] = [8, 0.18, 0.3]
/** The shove that takes the limp body off its landing, N·s on its trunk: some 2 m/s. */
const SHOVE = 140
/** The blow that strikes the limp body's chest from its front, N·s: a 10 kg crate at 15 m/s. */
const BLOW = 150

/** Its scenes: where its soles stand at its make; what is laid before it is made and what is
 *  done to it once limp; how long it is watched, s; and the highest point it falls from, m, and
 *  the speed its push or its blow gives it, m/s — its fastest part never past twice what a fall
 *  from there to the ground at that speed gives. */
const SCENES = {
  /** Limp on a landing, shoved down a flight of stairs toward its front (−z). */
  stairs: {
    at: [0, STEPS * RISE, 0],
    lay(world: World) {
      const top = STEPS * RISE
      block(world, [2, top, 1], [0, top / 2, 0.2])
      for (let k = 1; k < STEPS; k++) {
        const high = top - k * RISE
        block(world, [2, high, RUN], [0, high / 2, -0.3 - (k - 0.5) * RUN])
      }
    },
    start: (_: World, ragdoll: Ragdoll) => shove(ragdoll, [0, 0, -1], SHOVE),
    seconds: 4,
    high: STEPS * RISE + 1.75,
    speed: 2,
  },
  /** Hung limp by both wrists, its arms out, each hand welded to a block where it was made. */
  hung: {
    at: [0, 1.2, 0],
    lay() {},
    start(world: World, ragdoll: Ragdoll) {
      for (const side of [-1, 1] as const) {
        const hand = ragdoll.part('hand', side)
        const grip = block(world, [0.04, 0.04, 0.04], centreOf(ragdoll, hand.index).toArray())
        world.wanted.add(joint.fixed(hand, grip, { collide: false }))
      }
      world.touch()
    },
    seconds: 3,
    high: 1.2 + 1.75,
    speed: 0,
  },
  /** Limp where it stands, struck at its chest from its front (toward +z). */
  struck: {
    at: [0, 0, 0],
    lay() {},
    start(_: World, ragdoll: Ragdoll) {
      const chest = rankOf(ragdoll, 'chest')
      ragdoll.hit(centreOf(ragdoll, chest), { x: 0, y: 0, z: BLOW }, chest)
    },
    seconds: 3,
    high: 1.75,
    speed: BLOW / 69,
  },
} as const

/** Its joints' solves: the world's own (0: 10 and 2), then more and more steps; the module's
 *  default (`muscle.velocitySteps`, `positionSteps`) the one asked of. */
const SOLVES = [
  [0, 0],
  [10, 4],
  [RAGDOLL_TUNING.muscle.velocitySteps.default, RAGDOLL_TUNING.muscle.positionSteps.default],
  [30, 8],
] as const

/** The person-jointed humanoid with hands in `scene`, limp, no reflex, its joints solved
 *  `solve` (velocity, position) times a step: its fastest part, m/s, the farthest any joint
 *  turned past its limits, rad, and any came off its joint, m, over the scene; and what a step
 *  of its world took, ms. */
async function shaken(
  scene: keyof typeof SCENES,
  [velocitySteps, positionSteps]: readonly number[],
) {
  const world = await ragdollWorld()
  const { at, lay, start, seconds } = SCENES[scene]
  lay(world)
  let joints: Made[] = []
  const { ragdoll } = made(world, at, { asset: withPerson, patch: (c) => (joints = jointsOf(c)) })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.mode = 'limp'
  ragdoll.tuning = { muscle: { velocitySteps, positionSteps } }
  start(world, ragdoll)
  const step = world.step
  let [spent, steps] = [0, 0]
  world.step = () => {
    const from = performance.now()
    const count = step()
    spent += performance.now() - from
    steps++
    return count
  }
  const was = ragdoll.parts.map((_, k) => centreOf(ragdoll, k))
  let [fastest, past, apart] = [0, 0, 0]
  for (let f = 0; f < frames(seconds); f++) {
    world.run(1)
    ragdoll.parts.forEach((_, k) => {
      const now = centreOf(ragdoll, k)
      fastest = Math.max(fastest, now.distanceTo(was[k]) / STEP)
      was[k] = now
      if (k === 0) return
      past = Math.max(past, pastLimits(ragdoll, joints, k))
      apart = Math.max(apart, gapOf(ragdoll, joints, k))
    })
  }
  return { fastest, past, apart, ms: spent / steps }
}

/** How far past its limits a joint may turn, rad: what a hard stop's step leaves. */
const PAST = 0.05
/** How far a part may come off its joint, m: a few millimetres. */
const APART = 0.005

for (const scene of Object.keys(SCENES) as (keyof typeof SCENES)[])
  test(`limp, ${scene}: no part flies, no joint turns past its limits, none comes off its joint — its parts at their own masses`, async (t) => {
    const { high, speed } = SCENES[scene]
    const bound = 2 * (Math.sqrt(2 * G * high) + speed)
    const runs = []
    for (const solve of SOLVES) {
      const got = await shaken(scene, solve)
      t.diagnostic(
        `${scene} solved ${solve.join('/')}: fastest ${n(got.fastest)} m/s, past its limits ${n(got.past)} rad, off its joint ${n(got.apart * 1000)} mm; ${got.ms.toFixed(3)} ms a step`,
      )
      runs.push(got)
    }
    // Asked of the module's default solve.
    const { fastest, past, apart } = runs[2]
    assert.ok(fastest <= bound, `its fastest part ${n(fastest)} m/s, at most ${n(bound)}`)
    assert.ok(past <= PAST, `a joint ${n(past)} rad past its limits`)
    assert.ok(apart <= APART, `a part ${n(apart * 1000)} mm off its joint`)
  })

/** The blow on its right hand, N·s, toward its front: some 5 m/s to the hand alone. */
const SLAP = 2

test('the module runs each part at its own mass: a blow on its right hand in no gravity moves its parts by the momentum it gave, weighed by their asset masses', async () => {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 2, 0], { asset: withPerson })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.mode = 'limp'
  ragdoll.damping = { linear: 0, angular: 0 }
  world.run(2)
  const masses = partMasses(ragdoll.asset)
  // Its momentum over the frame to come, N·s: each part's mass times its centre's move.
  const momentum = () => {
    const then = ragdoll.parts.map((_, k) => centreOf(ragdoll, k))
    world.run(1)
    return then.reduce(
      (all, at, k) => all.addScaledVector(centreOf(ragdoll, k).sub(at), masses[k] / STEP),
      new Vector3(),
    )
  }
  const still = momentum()
  const hand = rankOf(ragdoll, 'hand', 1)
  ragdoll.hit(centreOf(ragdoll, hand), { x: 0, y: 0, z: -SLAP }, hand)
  const given = momentum().sub(still)
  const off = given.distanceTo(new Vector3(0, 0, -SLAP))
  assert.ok(
    off <= 0.03 * SLAP,
    `the momentum read at its asset's masses ${given
      .toArray()
      .map((v) => n(v))
      .join(', ')} N·s, ${n(off)} off the blow's ${SLAP} toward its front`,
  )
})
