// A person's masses — a hand of 0.4 kg on a forearm of 1.5, an arm of 4.1 on a chest of 12 — as
// the module runs them: held within `MASS_RATIO` of their parents' along each chain by the page
// (`partMasses`, `ragdollRig.ts`), a parent's inertia raised to its children's (`ragdoll.cpp`
// stiffen), its joints solved as `muscle.velocitySteps` and `positionSteps` ask (solverOn). Limp
// down a flight of stairs, hung by both hands, struck hard at its chest, no part flies off faster
// than its fall and its blow allow, and its joints strain no more than under Jolt's own evening
// (0.8 to 1.2 of each parent's mass) at the world's solve — what the engine ran till now —: no
// farther past their limits, no farther off; once at rest, every joint within its limits and on
// its place. Each showing prints its step's cost. And the module runs each part at the mass the
// page gives it. Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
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
import { chainMasses, MASS_RATIO, partMasses } from './ragdollMeasures.ts'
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
    seconds: 5,
    high: STEPS * RISE + 1.75,
    speed: 2,
  },
  /** Hung limp by both hands, its arms out, each hand held at its middle by a ball joint to a
   *  block where it was made: a hand on a bar, turning about it. */
  hung: {
    at: [0, 1.2, 0],
    lay() {},
    start(world: World, ragdoll: Ragdoll) {
      for (const side of [-1, 1] as const) {
        const hand = ragdoll.part('hand', side)
        const at = centreOf(ragdoll, hand.index)
        const grip = block(world, [0.04, 0.04, 0.04], at.toArray())
        world.wanted.add(joint.point(hand, grip, { anchor: at, collide: false }))
      }
      world.touch()
    },
    seconds: 6,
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
    seconds: 4,
    high: 1.75,
    speed: BLOW / 69,
  },
} as const

/** The module's default solve (`muscle.velocitySteps`, `positionSteps`), the one asked of. */
const SOLVE = [
  RAGDOLL_TUNING.muscle.velocitySteps.default,
  RAGDOLL_TUNING.muscle.positionSteps.default,
] as const

/** The solves a body hung by its hands is shown at beside its own, velocity then position steps:
 *  its island's position steps the most of its joints' and the page's holds' (`joints.cpp`
 *  HOLD_POSITION_STEPS, 10), and more velocity steps. */
const HOLDS = [
  [20, 10],
  [20, 20],
  [20, 40],
  [40, 10],
  [40, 40],
] as const

/** Jolt's own evening of the parts' masses (`RagdollSettings::Stabilize`), kg by part: what the
 *  engine ran at the world's solve till its masses were the page's, the strain it is held to. */
const JOLT = (asset: RagdollAsset) => chainMasses(asset, 0.8, 1.2)
/** How much more than under Jolt's evening its joints may strain at their worst: a quarter, what
 *  a body hung by its hands at masses nearer the flesh strains past it (24.0 mm for 19.6). */
const WORSE = 1.25
/** How fast its fastest part may move with the body at rest, m/s. */
const STILL = 0.1

/** The person-jointed humanoid with hands in `scene`, limp, no reflex, its joints solved
 *  `solve` (velocity, position) times a step, its parts made at `masses` — the page's by default
 *  (`partMasses`) —: its fastest part, m/s, the farthest any joint turned past its limits, rad,
 *  and any came off its joint, m, over the scene, as made, before it moved, and at rest — no part
 *  faster than `STILL` — and how many frames it was; and what a step of its world took, ms. */
async function shaken(
  scene: keyof typeof SCENES,
  [velocitySteps, positionSteps]: readonly number[],
  masses?: (asset: RagdollAsset) => number[],
) {
  const world = await ragdollWorld()
  const { at, lay, start, seconds } = SCENES[scene]
  lay(world)
  let joints: Made[] = []
  let person: RagdollAsset | null = null
  const asset = (given: RagdollAsset) => (person = withPerson(given))
  // Its masses written over the page's in its RAGDOLL, as it is made.
  const patch = (c: Written) => {
    joints = jointsOf(c)
    if (!masses || !person) return
    masses(person).forEach((m, k) => {
      c.floats[RAGDOLL_WORDS + k * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.mass] = m
    })
  }
  const { ragdoll } = made(world, at, { asset, patch })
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
  const joined = ragdoll.parts.slice(1).map((_, k) => k + 1)
  const rest = {
    past: Math.max(...joined.map((k) => pastLimits(ragdoll, joints, k))),
    apart: Math.max(...joined.map((k) => gapOf(ragdoll, joints, k))),
  }
  let [fastest, past, apart] = [0, 0, 0]
  // Its worst joints at rest, named by their part's role and side.
  const nameOf = (k: number) => {
    const { role, side } = ragdoll.asset.parts[k]
    return side ? `${role} ${side}` : role
  }
  const still = { past: 0, apart: 0, frames: 0, pastAt: '', apartAt: '' }
  for (let f = 0; f < frames(seconds); f++) {
    world.run(1)
    const speeds = ragdoll.parts.map((_, k) => {
      const now = centreOf(ragdoll, k)
      const speed = now.distanceTo(was[k]) / STEP
      was[k] = now
      return speed
    })
    const quickest = Math.max(...speeds)
    const pasts = joined.map((k) => pastLimits(ragdoll, joints, k))
    const gaps = joined.map((k) => gapOf(ragdoll, joints, k))
    const [farPast, farApart] = [Math.max(...pasts), Math.max(...gaps)]
    fastest = Math.max(fastest, quickest)
    past = Math.max(past, farPast)
    apart = Math.max(apart, farApart)
    if (quickest > STILL) continue
    still.frames++
    if (farPast > still.past) {
      still.past = farPast
      still.pastAt = nameOf(joined[pasts.indexOf(farPast)])
    }
    if (farApart > still.apart) {
      still.apart = farApart
      still.apartAt = nameOf(joined[gaps.indexOf(farApart)])
    }
  }
  return { fastest, past, apart, rest, still, ms: spent / steps }
}

/** How far past its limits a joint may stand at rest, rad, and how far off its joint, m: a few
 *  millimetres, what the eye does not see. */
const PAST = 0.05
const APART = 0.005

/** What a showing read, printed: its fastest part, how far past its limits and off its joint,
 *  over it, as made and at rest, and its step's cost. */
const told = (got: Awaited<ReturnType<typeof shaken>>) =>
  `fastest ${n(got.fastest)} m/s, past its limits ${n(got.past)} rad, off its joint ${n(got.apart * 1000)} mm (made: ${n(got.rest.past)} rad, ${n(got.rest.apart * 1000)} mm; at rest ${got.still.frames} frames: ${n(got.still.past)} rad at its ${got.still.pastAt || 'none'}, ${n(got.still.apart * 1000)} mm at its ${got.still.apartAt || 'none'}); ${got.ms.toFixed(3)} ms a step`

for (const scene of Object.keys(SCENES) as (keyof typeof SCENES)[])
  test(`limp, ${scene}: no part flies, its joints strain no more than under Jolt's evening, and at rest each is within its limits and on its place — its masses within ${MASS_RATIO} of their parents'`, async (t) => {
    const jolt = await shaken(scene, [0, 0], JOLT)
    t.diagnostic(`${scene}, Jolt's evening at the world's solve: ${told(jolt)}`)
    if (scene === 'hung')
      for (const solve of HOLDS)
        t.diagnostic(`${scene}, solved ${solve.join('/')}: ${told(await shaken(scene, solve))}`)
    const asked = await shaken(scene, SOLVE)
    t.diagnostic(
      `${scene}, as the page makes it (within ${MASS_RATIO}, solved ${SOLVE.join('/')}): ${told(asked)}`,
    )
    const { high, speed } = SCENES[scene]
    const bound = 2 * (Math.sqrt(2 * G * high) + speed)
    const { fastest, past, apart, still } = asked
    assert.ok(fastest <= bound, `its fastest part ${n(fastest)} m/s, at most ${n(bound)}`)
    assert.ok(
      past <= WORSE * jolt.past,
      `a joint ${n(past)} rad past its limits, ${n(jolt.past)} under Jolt's evening`,
    )
    assert.ok(
      apart <= WORSE * jolt.apart,
      `a part ${n(apart * 1000)} mm off its joint, ${n(jolt.apart * 1000)} under Jolt's evening`,
    )
    assert.ok(still.frames > 0, 'it came to rest')
    assert.ok(
      still.past <= PAST,
      `at rest, its ${still.pastAt} ${n(still.past)} rad past its limits`,
    )
    assert.ok(
      still.apart <= APART,
      `at rest, its ${still.apartAt} ${n(still.apart * 1000)} mm off its joint`,
    )
  })

/** The blow on its right hand, N·s, toward its front: some 5 m/s to the hand alone. */
const SLAP = 2

test('the module runs each part at the mass the page gives it: a blow on its right hand in no gravity moves its parts by the momentum it gave, weighed by those masses', async () => {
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
    `the momentum read at the page's masses ${given
      .toArray()
      .map((v) => n(v))
      .join(', ')} N·s, ${n(off)} off the blow's ${SLAP} toward its front`,
  )
})
