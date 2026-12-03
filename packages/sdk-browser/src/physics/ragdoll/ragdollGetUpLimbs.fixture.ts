import assert from 'node:assert/strict'
import { axisAngleQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { lerp, smoothstep } from '../../../../math/src/scalar/reals.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { lowestOf } from './ragdollBehaviour.fixture.ts'
import {
  lyingActive,
  ON_ITS_BACK,
  onItsBack,
  turnParts,
  type Lain,
} from './ragdollGetUp.fixture.ts'
import { capsuleIn, mm, nameOf } from './ragdollGetUpGround.fixture.ts'
import { LONGEST } from './ragdollGetUpGroundRise.fixture.ts'
import type { Made } from './ragdollMade.ts'
import { holdClip } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollPartControl } from './ragdollTypes.ts'

/** How far under the lower of where it lay and where its clip holds it a limb's end or its middle
 *  joint may be read, m — and how far over the higher of its floor and where the plain blend draws
 *  it its end may stand: a millimetre. Its targets travel as 32-bit floats, whose rounding moves a
 *  frame 2 m from the origin by a fraction of a micrometre; a limb swept through the floor misses
 *  by decimetres, one flung over it as much. */
export const TOLERANCE = 0.001
/** How many times its even share of the longest way a point takes over its blend a step may carry
 *  it: the eased blend's quickest step is one and a half (`smoothstep`'s), a limb swung back onto
 *  its floors turned round its root at under twice the pace its blend sweeps it. */
const EASED = 3

/** A get-up clip held a second, longer than its blend: lying on its back (`ON_ITS_BACK`), its hips
 *  `hips` over its own floor, each bone of `turns` turned so (a quaternion by bone name), every
 *  other at its rest. */
export function lyingClip(name: string, hips: number, turns: Record<string, number[]> = {}): Clip {
  const held = (bone: string, turn: number[]) => holdClip(bone, turn, 1).tracks[0]
  return {
    name,
    duration: 1,
    tracks: [
      {
        name: 'hips.position',
        kind: 'vector' as const,
        times: new Float32Array([0, 1]),
        values: new Float32Array([0, hips, 0, 0, hips, 0]),
      },
      held('hips', Array.from(ON_ITS_BACK.elements)),
      ...Object.entries(turns).map(([bone, turn]) => held(bone, turn)),
    ],
  }
}

/** `ragdoll`'s part `part` and each part that hangs from it (`Ragdoll.below`) turned by `by` about
 *  its joint. */
export function turnFrom(ragdoll: Ragdoll, part: RagdollPartControl, by: Quaternion) {
  turnParts(ragdoll.below(part), part.position.clone(), by)
}

/** How far from straight down `sweptDown`'s clip holds a part out at its right, and its body laid
 *  it the other way, rad: a sixth of a turn — an arm's hand on a floor half its length under its
 *  shoulder; straight down, half its length under that floor. */
const SWING = Math.PI / 3

/** `ragdoll` laid on its back (`onItsBack`), its part `part` and all that hangs from it turned
 *  about its spine — the world's z — down from out at its right to `SWING` past straight down
 *  (`turnFrom`; `lyingActive`'s `lying`); its get-up clip lying on its back as it lies, its pelvis
 *  as high over its own floor as it lies over its lowest point — its trunk still through the blend
 *  —, that part's `bone` `SWING` from straight down out at its right: a turn about its spine of a
 *  third of a turn, on its shorter arc, straight down half way. */
export function sweptDown(ragdoll: Ragdoll, part: RagdollPartControl, bone: string) {
  onItsBack(ragdoll)
  const across = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -(Math.PI / 2 + SWING))
  turnFrom(ragdoll, part, across)
  const low = minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))
  // In its parent's frame its spine is its y: turned about it the other way, it points down.
  const out = Array.from(axisAngleQuaternion(new Float64Array(4), [0, 1, 0], SWING - Math.PI / 2))
  const hips = ragdoll.parts[0].position.y - low
  const clip = lyingClip(`${bone}DownOnItsBack`, hips, { [bone]: out })
  ragdoll.getUpClips = { faceUp: clip, faceDown: clip }
}

/** `ragdoll`'s right arm, straight, swept down across under its chest (`sweptDown`): its hand on a
 *  floor half its arm's length under its shoulder; straight down, half its length under that. */
export const armSwept = (ragdoll: Ragdoll) =>
  sweptDown(ragdoll, ragdoll.part('upperArm', 1), 'upperArmR')

/** The ranks of `ragdoll`'s forearms and calves: its limbs' last parts — the humanoid's own asset
 *  has no hand nor foot, its hand its forearm's far tip, its foot its calf's. */
const endsOf = (ragdoll: Ragdoll) =>
  ragdoll.parts.flatMap(({ role }, k) => (role === 'lowerArm' || role === 'calf' ? [k] : []))

/** Part `k`'s end in `frames` (`PART_POSE_WORDS` a part): the tip of its capsule, along its line,
 *  farther from its joint. */
export function endPoint(ragdoll: Ragdoll, frames: Float32Array, k: number) {
  const { centre, line, halfHeight, radius } = capsuleIn(ragdoll, frames, k)
  const reach = halfHeight + radius
  const [a, b] = [1, -1].map((sign) => centre.clone().addScaledVector(line, sign * reach))
  const joint = jointIn(frames, k)
  return a.distanceTo(joint) >= b.distanceTo(joint) ? a : b
}

/** Part `k`'s joint in `frames` (`PART_POSE_WORDS` a part). */
export function jointIn(frames: Float32Array, k: number) {
  const o = k * PART_POSE_WORDS
  return new Vector3(frames[o], frames[o + 1], frames[o + 2])
}

/** Where `made`'s clip holds each part now, `PART_POSE_WORDS` a part. */
function clipFrames(made: Made) {
  const frames = new Float32Array(made.pose.targets.length)
  for (let k = 0; k * PART_POSE_WORDS < frames.length; k++) {
    const { p, q } = made.pose.part(k, false)
    frames.set(p, k * PART_POSE_WORDS)
    frames.set(q, k * PART_POSE_WORDS + 3)
  }
  return frames
}

/** A frame's targets and where its clip held its parts. */
export interface Seen {
  targets: Float32Array
  clip: Float32Array
}
const seen = (made: Made): Seen => ({
  targets: made.pose.targets.slice(),
  clip: clipFrames(made),
})

/** `lyingActive` laid by `lying` (no module) — of the asset, its parts torn off, as `lain` says —,
 *  its ragdoll made (`made`) and where its bodies lay (`lay`, `Made.to`), run a frame: the one it
 *  rises in. */
export function risen(lying: (ragdoll: Ragdoll) => void, lain?: Lain) {
  const got = lyingActive(undefined, lying, lain)
  const made = (got.page.ragdolls.made() as readonly Made[])[0]
  const lay = made.to.slice()
  got.frame()
  return { ...got, made, lay }
}

/** The plain blend: `made`'s targets drawn again at the share its frame drew (`weight`,
 *  `smoothstep` of its time left) with every part read as torn off — every bit set —, whose limbs
 *  the rule lets be (`limbsOver`); the next frame draws its own targets anew. */
export function plainOf(made: Made) {
  const { left, total, snapped } = made.recovery
  const weight = smoothstep(left / total) / snapped
  made.pose.blendTargets(weight, -1)
  return { weight, plain: made.pose.targets.slice() }
}

/** A blended frame (`Seen`), the share of where its body lay it drew (`weight`) and the targets
 *  its blend draws at that share with every limb let be (`plain`, `plainOf`). */
export interface Drawn extends Seen {
  weight: number
  plain: Float32Array
}
/** `made`'s frame read as a `Drawn`, for `blendOf`. */
export const drawnOf = (made: Made): Drawn => ({ ...seen(made), ...plainOf(made) })

/** `made`'s blend from the frame it rose in, each frame read by `read` and run by `frame` (one
 *  that left some of it, `Made.recovery`, blended its targets), and the frame it ended in, on its
 *  clip. */
export function blendOf<S extends Seen>(
  made: Made,
  frame: () => void,
  read = seen as (made: Made) => S,
) {
  const blend: S[] = []
  while (made.recovery.left > 0 && blend.length < LONGEST) {
    blend.push(read(made))
    frame()
  }
  return { blend, end: seen(made) }
}

/** Over `blend`, the most `by` reads of a limb of `ragdoll` — of its last part `k` in a frame, one
 *  of `ends` (by rank; `endsOf` unless given) —: how much, which part's, and in which frame. */
export function worstOf<S extends Seen>(
  ragdoll: Ragdoll,
  blend: readonly S[],
  by: (frame: S, k: number) => number,
  ends: readonly number[] = endsOf(ragdoll),
) {
  let worst = { by: -Infinity, part: '', at: 0 }
  blend.forEach((frame, at) => {
    for (const k of ends) {
      const read = by(frame, k)
      if (read > worst.by) worst = { by: read, part: nameOf(ragdoll.parts[k]), at }
    }
  })
  return worst
}

/** A point of part `k` read in `frames` (`PART_POSE_WORDS` a part): its joint, its end. */
export type PointOf = (frames: Float32Array, k: number) => Vector3

/** The height of the floor of `pointOf`'s point of part `k`, m: the blend, at `weight`, of its
 *  height where its clip held it (`clip`) and where it lay (`lay`) — the floor the rule keeps it
 *  over —; with no `weight`, the lower of those two, which the floor of every weight is over. The
 *  one formula of a floor the tests read. */
export function floorOf(
  pointOf: PointOf,
  lay: Float32Array,
  clip: Float32Array,
  k: number,
  weight?: number,
) {
  const [held, laid] = [pointOf(clip, k).y, pointOf(lay, k).y]
  return weight === undefined ? Math.min(laid, held) : lerp(held, laid, weight)
}

/** Over `blend`, the most `pointOf` reads of a limb of `ragdoll` (`worstOf`, of `ends`) stood under
 *  the lower of where it lay (in `lay`) and where its clip held it, in the targets `drawnIn` reads
 *  of a frame, its own unless given: how much, which part's, and in which frame. */
export function underLowerOf<S extends Seen>(
  ragdoll: Ragdoll,
  lay: Float32Array,
  blend: readonly S[],
  pointOf: PointOf,
  ends?: readonly number[],
  drawnIn: (frame: S) => Float32Array = ({ targets }) => targets,
) {
  const under = (frame: S, k: number) =>
    floorOf(pointOf, lay, frame.clip, k) - pointOf(drawnIn(frame), k).y
  return worstOf(ragdoll, blend, under, ends)
}

/** Over `blend`, the most a limb's end of `ragdoll` (`worstOf`, of `ends`) stood over the higher of
 *  its floor — the blend, at the share its frame drew, of the heights where it lay (in `lay`) and
 *  where its clip held it — and where the plain blend drew it: how much, which part's, and in which
 *  frame. */
export function overHigherOf(
  ragdoll: Ragdoll,
  lay: Float32Array,
  blend: readonly Drawn[],
  ends?: readonly number[],
) {
  const end: PointOf = (frames, k) => endPoint(ragdoll, frames, k)
  const over = ({ targets, clip, plain, weight }: Drawn, k: number) =>
    end(targets, k).y - Math.max(floorOf(end, lay, clip, k, weight), end(plain, k).y)
  return worstOf(ragdoll, blend, over, ends)
}

/** Asserts that over `blend` no limb's end of `ragdoll`, then no limb's middle joint — its last
 *  part's joint (`endsOf`) —, went under the lower of where it lay (in `lay`) and where its clip
 *  held it by more than `TOLERANCE` (`underLowerOf`). A middle joint sent under its floor, the
 *  blend of those two heights, is swung onto it about its root, which reaches it in every staging
 *  here (`ragdollLimbs.ts`): under the lower by rounding alone. Left where the blend draws it, the
 *  elbow of an arm swept under its shoulder goes decimetres under, the knee of a leg folded onto
 *  all fours centimetres. */
export function assertLimbsOver(ragdoll: Ragdoll, lay: Float32Array, blend: readonly Seen[]) {
  assert.ok(blend.length > 1, `${blend.length} frames blended: no blend to read`)
  const points = [
    ['end', (frames: Float32Array, k: number) => endPoint(ragdoll, frames, k)],
    ['joint', jointIn],
  ] as const
  for (const [what, pointOf] of points) {
    const { by, part, at } = underLowerOf(ragdoll, lay, blend, pointOf)
    assert.ok(
      by <= TOLERANCE,
      `its ${part}'s ${what} went ${mm(by)} mm under the lower of where it lay and where its clip held it, ${at} frames into its blend`,
    )
  }
}

/** Over `poses` — each the same points, `names` naming them —, the longest way a point took, m,
 *  and the farthest one step carried one: how far, which, in which step. */
function stepsOf(poses: readonly (readonly Vector3[])[], names: readonly string[]) {
  const ways = new Array<number>(names.length).fill(0)
  let most = { by: -Infinity, part: '', at: 0 }
  for (let s = 1; s < poses.length; s++)
    for (let i = 0; i < names.length; i++) {
      const by = poses[s][i].distanceTo(poses[s - 1][i])
      ways[i] += by
      if (by > most.by) most = { by, part: names[i], at: s }
    }
  return { longest: maxOf(ways), most }
}

/** Asserts that over `poses` — each the same points, `names` naming them, from where its bodies
 *  lay to its blend's end — no step carried a point past `EASED` times its even share of the
 *  longest way one took. */
export function assertEased(poses: readonly (readonly Vector3[])[], names: readonly string[]) {
  const { longest, most } = stepsOf(poses, names)
  const bound = (EASED * longest) / (poses.length - 1)
  assert.ok(
    most.by <= bound,
    `its ${most.part} moved ${mm(most.by)} mm in step ${most.at} of its blend: past ${mm(bound)} mm, ${EASED} times its even share of the longest way a point took (${longest.toFixed(3)} m)`,
  )
}
