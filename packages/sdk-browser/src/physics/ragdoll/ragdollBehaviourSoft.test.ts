// A joint's soft limit (`ragdollPassive.cpp` softLimit, `RagdollSoftLimit`): within its margin of
// the cone a spring turns the limb back, the cone itself still hard. Realism: a limb swung to the
// end of its range slows into it as muscle and ligament give — no sharp stop at the bone —, and a
// margin of 0 is the hard joint it always was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, STEP } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { foldPoses, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type {
  RagdollAsset,
  RagdollSoftLimit,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_ROLE,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Written } from './ragdollWords.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The elbow's cones, radians; the forearm's swing toward them, rad/s; the soft limit tried. */
const CONE = 0.8
const SWING = 4
const SOFT: RagdollSoftLimit = { margin: 0.3, frequency: 6, damping: 1 }

/** The humanoid with its right elbow's cones `CONE`, its soft limit `soft`. */
const elbow =
  (soft?: RagdollSoftLimit) =>
  (asset: RagdollAsset): RagdollAsset => ({
    parts: asset.parts.map((part) =>
      part.role === 'lowerArm' && part.side === 1
        ? {
            ...part,
            joint: {
              ...part.joint,
              normalHalfCone: CONE,
              planeHalfCone: CONE,
              ...(soft && { soft }),
            },
          }
        : part,
    ),
  })

/**
 * A limp humanoid in no gravity whose right forearm is swung at `SWING` rad/s about its elbow's
 * plane axis (the world's `y` at rest) into its cone, its elbow as `soft` asks, its RAGDOLL words
 * rewritten by `patch`: its turn from its upper arm, the most, radians; the sharpest its turn
 * toward the cone slowed, rad/s²; and the digest of every pose over the run.
 */
async function swung(soft?: RagdollSoftLimit, patch?: (c: Written) => void) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 1, 0], { asset: elbow(soft), patch })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const upper = ragdoll.part('upperArm', 1).index,
    lower = ragdoll.part('lowerArm', 1)
  // Turned about the elbow: the forearm's centre, 0.125 m out, carried with it.
  const slot = lower._engine & BODY_INDEX
  world.writer.angularVelocity(slot, [0, SWING, 0])
  world.writer.velocity(slot, [0, 0, -SWING * 0.125])
  const turn = () => {
    const relative = ragdoll.parts[upper].quaternion.clone().invert().multiply(lower.quaternion)
    const a = new Vector3(1, 0, 0).applyQuaternion(relative)
    return Math.atan2(-a.z, a.x)
  }
  let [last, rate, most, sharpest, hash] = [turn(), 0, 0, 0, 2166136261]
  for (let f = 0; f < 60; f++) {
    world.run(1)
    const now = turn(),
      next = (now - last) / STEP
    // Its slowing while it still turns toward the cone; the first frame's is the push's own.
    if (f > 0 && rate > 0) sharpest = Math.max(sharpest, (rate - next) / STEP)
    most = Math.max(most, now)
    ;[last, rate] = [now, next]
    hash = foldPoses([ragdoll], hash)
  }
  return { most, sharpest, hash }
}

test('swung into its cone, a soft limit slows the limb at least twice as gently and it never passes the cone', async () => {
  const hard = await swung()
  const soft = await swung(SOFT)
  assert.ok(soft.most <= CONE + 0.02, `never past its cone (${soft.most.toFixed(3)} rad)`)
  assert.ok(
    soft.sharpest * 2 <= hard.sharpest,
    `slowed at ${soft.sharpest.toFixed(0)} rad/s² at most, the hard cone's ${hard.sharpest.toFixed(0)}`,
  )
  assert.ok(hard.most > CONE - 0.05, `the swing reaches the cone (${hard.most.toFixed(3)} rad)`)
})

test('a soft limit of margin 0 drives the joint bit for bit as one with none', async () => {
  const none = await swung()
  // The page writes no soft limit as all zeros; a margin of 0 with a spring is none too.
  const forearm = (c: Written) => {
    const at = (i: number) => RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS
    const k = Array.from({ length: c.words[2] }, (_, i) => i).find(
      (i) =>
        c.floats[at(i) + RAGDOLL_PART_AT.side] === 1 &&
        c.words[at(i) + RAGDOLL_PART_AT.role] === RAGDOLL_ROLE.lowerArm,
    )!
    c.floats.set([0, SOFT.frequency, SOFT.damping], at(k) + RAGDOLL_PART_AT.soft)
  }
  const zero = await swung(undefined, forearm)
  assert.equal(zero.hash.toString(16), none.hash.toString(16))
})

/** The FNV-1a seed of a run's digest. */
const SEED = 2166136261

/** The humanoid with its right elbow's cones: `normal` about its normal axis — the forearm up or
 *  down at rest —, `plane` about its plane axis — forward or back, the world's `y` at rest —,
 *  radians; its soft limit `soft`; its twist the humanoid's, ±0.4 rad. */
const ranged =
  (normal: number, plane: number, soft?: RagdollSoftLimit) =>
  (asset: RagdollAsset): RagdollAsset => ({
    parts: asset.parts.map((part) =>
      part.role === 'lowerArm' && part.side === 1
        ? {
            ...part,
            joint: {
              ...part.joint,
              normalHalfCone: normal,
              planeHalfCone: plane,
              ...(soft && { soft }),
            },
          }
        : part,
    ),
  })

/** The right elbow's turn now: its forearm's frame in its upper arm's, its `w` kept positive. */
function elbowTurn(ragdoll: Ragdoll) {
  const upper = ragdoll.part('upperArm', 1).index,
    lower = ragdoll.part('lowerArm', 1).index
  const q = ragdoll.parts[upper].quaternion
    .clone()
    .invert()
    .multiply(ragdoll.parts[lower].quaternion)
  return q.w < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q
}
/** An elbow turn's swing about its plane axis (forward) and about its normal axis (up), radians. */
const forward = (q: Quaternion) => 2 * Math.atan2(q.y, q.w)
const upward = (q: Quaternion) => 2 * Math.atan2(q.z, q.w)
/** The elbow bent `angle` radians forward, about its plane axis, as a quaternion's x, y, z, w. */
const bent = (angle: number) => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)] as const

/**
 * The limp humanoid in no gravity, its right elbow as `asset` ranges it, its forearm put at once
 * at the elbow turn `turn` (x, y, z, w) and let go, every part still: the elbow's turn after each of
 * `frames` frames, and the digest of every pose over them.
 */
async function letGo(
  asset: (a: RagdollAsset) => RagdollAsset,
  turn: readonly number[],
  frames = 60,
) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 1, 0], { asset })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const upper = ragdoll.part('upperArm', 1),
    lower = ragdoll.part('lowerArm', 1)
  const placed = upper.quaternion
    .clone()
    .multiply(new Quaternion(turn[0], turn[1], turn[2], turn[3]))
  // The forearm turned about its elbow, its joint where it stands: its frame's origin.
  world.writer.teleport(lower._engine & BODY_INDEX, lower.position.toArray(), placed.toArray())
  for (const part of ragdoll.parts) {
    world.writer.velocity(part._engine & BODY_INDEX, [0, 0, 0])
    world.writer.angularVelocity(part._engine & BODY_INDEX, [0, 0, 0])
  }
  const turns: Quaternion[] = []
  let hash = SEED
  for (let f = 0; f < frames; f++) {
    world.run(1)
    turns.push(elbowTurn(ragdoll))
    hash = foldPoses([ragdoll], hash)
  }
  return { turns, hash }
}

/** The hinge elbow: free 1.2 rad forward and back, held up and down; its soft limit 0.3 rad deep —
 *  its spring from 0.9 rad on. */
const HINGE = 1.2
const HINGE_SOFT: RagdollSoftLimit = { margin: 0.3, frequency: 6, damping: 1 }
/** Bent far from its margin, and within it, radians. */
const FREE_BEND = 0.5
const DEEP_BEND = 1.1
/** How far an elbow bent far from its limits may move in a second, radians: nothing turns it. */
const HELD = 0.01
/** How far the spring has turned the deep bend back after `SOON` seconds, at least, radians: from
 *  rest, 0.2 rad into a 6 Hz spring's margin, it gains some 2 rad/s in its first frame. */
const TURNED_BACK = 0.1
const SOON = 0.15

test('a soft hinge bent far from its limit stays bent; bent within its margin, it is turned back toward the margin', async () => {
  const hinge = ranged(0, HINGE, HINGE_SOFT)
  const free = await letGo(hinge, bent(FREE_BEND))
  const drift = maxOf(free.turns.map((q) => Math.abs(forward(q) - FREE_BEND)))
  assert.ok(drift <= HELD, `bent ${FREE_BEND} rad, it moved ${n(drift)} rad over a second`)
  const deep = await letGo(hinge, bent(DEEP_BEND))
  const soon = forward(deep.turns[Math.round(SOON / STEP) - 1])
  const most = maxOf(deep.turns.map(forward))
  const margin = HINGE - HINGE_SOFT.margin
  assert.ok(
    soon <= DEEP_BEND - TURNED_BACK,
    `bent ${DEEP_BEND} rad, ${SOON} s on it stands at ${n(soon)} rad: turned back toward ${n(margin)}`,
  )
  assert.ok(most <= DEEP_BEND + HELD, `never bent further than it was put (${n(most)} rad)`)
})

/** A soft margin wider than half the hinge's narrowest free range — its twist's, 0.8 rad wide —,
 *  and that half, radians. */
const WIDE_MARGIN = 0.9
const HALF_RANGE = 0.4

test("a soft margin wider than half the joint's narrowest free range moves it bit for bit as that half does", async () => {
  const wider = await letGo(
    ranged(0, HINGE, { ...HINGE_SOFT, margin: WIDE_MARGIN }),
    bent(DEEP_BEND),
  )
  const half = await letGo(ranged(0, HINGE, { ...HINGE_SOFT, margin: HALF_RANGE }), bent(DEEP_BEND))
  const none = await letGo(ranged(0, HINGE), bent(DEEP_BEND))
  assert.notEqual(half.hash, none.hash, 'a margin of the half range springs the elbow')
  assert.equal(wider.hash.toString(16), half.hash.toString(16))
})

/** The elbow with two free cones: 0.4 rad up and down, 1.2 forward and back; its soft limit
 *  `HINGE_SOFT`'s. Swung 0.6 rad forward and 0.3 up — within the cones' ellipse, within the margin
 *  of its edge across the narrow cone (its spring 0.26 rad deep there). */
const NARROW = 0.4
const WIDE = 1.2
const SIDE_FORWARD = 0.6
const SIDE_UP = 0.3
/** Seconds it is let go for; how far it is turned back across the narrow cone's edge then, at
 *  least, radians; the most it may turn along the wide cone, a share of that: the spring's way
 *  out of the edge there is 0.97 up and 0.24 forward. */
const SIDE_TIME = 0.1
const ACROSS = 0.03
const ALONG_SHARE = 0.5

test("swung along its wide cone near its narrow cone's edge, a soft limit turns it back across that edge, not along the swing", async () => {
  const [y, z] = [Math.sin(SIDE_FORWARD / 2), Math.sin(SIDE_UP / 2)]
  const turn = [0, y, z, Math.sqrt(1 - y * y - z * z)] as const
  const start = new Quaternion(...turn)
  const { turns } = await letGo(
    ranged(NARROW, WIDE, HINGE_SOFT),
    turn,
    Math.round(SIDE_TIME / STEP),
  )
  const last = turns[turns.length - 1]
  const across = upward(start) - upward(last),
    along = forward(start) - forward(last)
  const told = `turned back ${n(across)} rad up and down, ${n(along)} rad forward and back in ${SIDE_TIME} s`
  assert.ok(across >= ACROSS, `turned back across the narrow cone's edge: ${told}`)
  assert.ok(Math.abs(along) <= ALONG_SHARE * across, `not along its swing: ${told}`)
})
