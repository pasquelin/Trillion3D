// A ragdoll's joints as its RAGDOLL command made them, how far apart each stands now on its two
// parts, and its hands held where they stand by the page's point joints to static blocks: what
// hangs it by its hands. Lengths in metres.
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { block, centreOf, pointOf, STEP, type World } from './ragdollBehaviour.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import type { Written } from './ragdollWords.fixture.ts'

/** A part's joint as its RAGDOLL made it: its parent's rank, its place and its twist and plane
 *  axes in its parent's bone frame — the axes at its swing cone's middle — and in its own
 *  (`RAGDOLL_PART_AT.jointOnParent`, `jointOnPart`), and its limits: its half cones about its
 *  normal and its plane axes, its least and its most twist (`limits`). */
export interface Made {
  readonly parent: number
  readonly onParent: readonly number[]
  readonly onPart: readonly number[]
  readonly limits: readonly number[]
}

/** Each part's joint in the RAGDOLL `command` (the root's has no parent). */
export function jointsOf({ words, floats }: Written): Made[] {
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

/** How far apart part `k`'s joint stands now on its parent and on the part. */
export function gapOf(ragdoll: Ragdoll, joints: readonly Made[], k: number) {
  const { parent, onParent, onPart } = joints[k]
  return pointOf(ragdoll, parent, onParent).distanceTo(pointOf(ragdoll, k, onPart))
}

/** Holds `ragdoll`'s hands of `sides` (-1 left, 1 right) where they stand, each at its middle by
 *  a point joint to a static block there: a hand on a bar, turning about it. */
export function holdHands(world: World, ragdoll: Ragdoll, sides: readonly (-1 | 1)[]) {
  for (const side of sides) {
    const hand = ragdoll.part('hand', side)
    const at = centreOf(ragdoll, hand.index)
    const grip = block(world, [0.04, 0.04, 0.04], at.toArray())
    world.wanted.add(joint.point(hand, grip, { anchor: at, collide: false }))
  }
  world.touch()
}

/** A reader of how fast each part of `ragdoll` moved since it last read — at first, since now —:
 *  its capsule centre's travel over a fixed step, m/s. */
export function partSpeeds(ragdoll: Ragdoll) {
  const was = ragdoll.parts.map((_, k) => centreOf(ragdoll, k))
  return () =>
    ragdoll.parts.map((_, k) => {
      const now = centreOf(ragdoll, k)
      const speed = now.distanceTo(was[k]) / STEP
      was[k] = now
      return speed
    })
}
