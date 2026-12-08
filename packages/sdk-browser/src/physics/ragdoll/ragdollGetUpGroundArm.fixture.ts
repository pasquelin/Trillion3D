import assert from 'node:assert/strict'
import {
  writeRagdollDrive,
  writeRagdollPose,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_GROUNDED,
  RAGDOLL_MODE,
  RAGDOLL_NO_GROUND,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block, centreOf, lowestOf, made, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'
import {
  bodiesOf,
  type Capsule,
  capsuleIn,
  capsuleNow,
  deepestIn,
  madeOf,
  nameOf,
  type Surface,
  surfaceOf,
} from './ragdollGetUpGround.fixture.ts'
import { armAlone } from './ragdollHumanoid.fixture.ts'
import type { Made } from './ragdollMade.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** How far over the ground the arm alone is laid, m: its upper arm's lowest point 5 mm over it,
 *  its thinner forearm's a centimetre more, the forearm's top some 9 cm up — as a hand lies on the
 *  ground. Let go, its upper arm drops this, its forearm a centimetre more: faster than the
 *  module's rest speed (0.08 m/s), less than a body moves while the physics still lets it sleep
 *  (0.03 m/s over its 0.5 s). */
const LAID = 0.005
/** The arm's forearm, by rank: its end, its hand. */
export const HAND = 1

/** An arm alone (`armAlone`), its upper arm the root, `before(ragdoll)` run once it is made when
 *  given, laid along the ground `LAID` over it and plain animated: its world, ragdoll, model and
 *  id, its made record and the frames its parts' targets stand at (`PART_POSE_WORDS` a part), its
 *  bodies there. */
export async function laidArm(before?: (ragdoll: Ragdoll) => void) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], { asset: (a) => armAlone(a, -1) })
  before?.(ragdoll)
  world.run(2)
  model.position.y += LAID - Math.min(lowestOf(ragdoll, 0), lowestOf(ragdoll, 1))
  world.run(2)
  const arm = madeOf(world)
  return { world, ragdoll, model, id, arm, pose: arm.pose.targets.slice() }
}

/** Sends `arm`'s drive set on its ground (`RAGDOLL_GROUNDED`), as a get-up sends it, two frames on
 *  — what was just laid by it made in the world —; its page holds it plain animated, sending
 *  nothing more while its model stands. Its page's poses, of a ragdoll rising by no get-up, carry
 *  no ground of their own (`RAGDOLL_NO_GROUND`), nor do its tests' raw ones by default
 *  (`sendPose`, `raisePose`, given none): every part is asked on the world's ground whole. */
export function setOnGround(world: World, arm: Made) {
  world.run(2)
  writeRagdollDrive(world.writer, arm.id, RAGDOLL_MODE.animated | RAGDOLL_GROUNDED, arm.drive)
}

/** The arm of `laidArm` (`before` given to it) set on its ground (`setOnGround`), five frames
 *  since: on its targets, raised by none and still, its bodies as the last of them wrote them
 *  (`runOn`). */
export async function groundedArm(before?: (ragdoll: Ragdoll) => void) {
  const laid = await laidArm(before)
  setOnGround(laid.world, laid.arm)
  const bodies = runOn(laid.world, 5)
  assert.ok(bodies, 'its bodies are written, set on its ground')
  return { ...laid, bodies }
}

/** A box of `size` centred at `at`, told as `name` — static, or of `mass` kg —: its mesh and its
 *  surface. */
export function boxAt(
  world: World,
  size: readonly number[],
  at: readonly number[],
  name = 'box',
  mass = 0,
) {
  return { mesh: block(world, size, at, mass), surface: surfaceOf(name, size, at) }
}

/** Sends `arm`'s pose `targets` raw: with no ground of their own (`RAGDOLL_NO_GROUND`), every part
 *  asked on the world's ground whole, or on the floor of their own at the height `ground`, m. */
export function sendPose(
  world: World,
  arm: Made,
  targets: Float32Array,
  ground = RAGDOLL_NO_GROUND,
) {
  writeRagdollPose(world.writer, arm.id, 1, targets, ground)
}

/** Sends `arm`'s pose `targets` raw (`sendPose`): `from` carried `along` m on the ground along
 *  `way`. */
export function sendCarried(
  world: World,
  arm: Made,
  targets: Float32Array,
  from: Float32Array,
  way: { x: number; z: number },
  along: number,
) {
  for (let o = 0; o < targets.length; o += PART_POSE_WORDS) {
    targets[o] = from[o] + way.x * along
    targets[o + 2] = from[o + 2] + way.z * along
  }
  sendPose(world, arm, targets)
}

/** What `watchArm` runs at each frame: at its third — set on its ground the two before —, `arm`'s
 *  targets let down `by` m under `from` in one step (`raisePose`). */
export const letDownAtThird =
  (world: World, arm: Made, targets: Float32Array, from: Float32Array, by: number) =>
  (f: number) => {
    if (f === 3) raisePose(world, arm, targets, from, -by)
  }

/** A static box `height` tall under the whole of part `k` of `ragdoll` as it stands, reaching past
 *  it every way as far as it is tall — the part lies more over it than beside it —: its mesh and
 *  its surface. */
export function boxUnder(world: World, ragdoll: Ragdoll, k: number, height: number) {
  const { centre, line, halfHeight, radius } = capsuleNow(ragdoll, k)
  const reach = (along: number) => Math.abs(along) * halfHeight + radius + height
  const size = [2 * reach(line.x), height, 2 * reach(line.z)]
  return boxAt(world, size, [centre.x, height / 2, centre.z])
}

/** Sends `arm`'s pose `targets` raw on `ground` (`sendPose`), each part's height set `by`, m, over
 *  its height in `from` — let down, `by` under 0. */
export function raisePose(
  world: World,
  arm: Made,
  targets: Float32Array,
  from: Float32Array,
  by: number,
  ground?: number,
) {
  for (let at = 1; at < targets.length; at += PART_POSE_WORDS) targets[at] = from[at] + by
  sendPose(world, arm, targets, ground)
}

/** Runs `world` `frames` frames of one step each; its ragdoll's bodies as the last step that wrote
 *  them left them (`bodiesOf`), `kept` while none did. */
export function runOn(world: World, frames: number, kept: Float32Array | null = null) {
  for (let f = 0; f < frames; f++) {
    world.run(1)
    kept = bodiesOf(world) ?? kept
  }
  return kept
}

/** The height of `capsule`'s top, m. */
export const topOf = ({ centre, line, halfHeight, radius }: Capsule) =>
  centre.y + Math.abs(line.y) * halfHeight + radius

/** The height of the top of `ragdoll`'s highest part as it stands, m: the arm's, its upper arm's. */
export const armTop = (ragdoll: Ragdoll) =>
  maxOf(ragdoll.parts.map((_, k) => topOf(capsuleNow(ragdoll, k))))

/** `ragdoll`'s hand as it stands, and the way along the arm from its root out to it. */
export function alongArm(ragdoll: Ragdoll) {
  const hand = capsuleNow(ragdoll, HAND)
  return { hand, way: hand.centre.clone().sub(centreOf(ragdoll, 0)).normalize() }
}

/** Runs `world` `frames` frames of one step each, `move(f)` setting the arm's targets of frame `f`
 *  (from 1) first, `targets` where they hold its root: whether its bodies were written, how far, m,
 *  its root stood at most over where its targets held it, how deep, at most, any part of
 *  `ragdoll` went into any of `surfaces` — into which, which part, at which frame (from 1) —, and
 *  how deep in them the part deepest in them stood at the last frame written (`bearingDepth`):
 *  about none, set on one of them. */
export function watchArm(
  world: World,
  ragdoll: Ragdoll,
  targets: Float32Array,
  surfaces: readonly Surface[],
  frames: number,
  move?: (frame: number) => void,
) {
  let bodies: Float32Array | null = null
  let [most, deepest, into, part, frame, bears] = [0, -Infinity, '', '', 0, -Infinity]
  for (let f = 1; f <= frames; f++) {
    move?.(f)
    bodies = runOn(world, 1, bodies)
    if (!bodies) continue
    most = Math.max(most, bodies[1] - targets[1])
    bears = -Infinity
    for (let k = 0; k < ragdoll.parts.length; k++) {
      const { depth, surface } = deepestIn(capsuleIn(ragdoll, bodies, k), surfaces)
      bears = Math.max(bears, depth)
      if (depth > deepest) {
        ;[deepest, into, part, frame] = [depth, surface, nameOf(ragdoll.parts[k]), f]
      }
    }
  }
  return { written: bodies !== null, most, deepest, into, part, frame, bears }
}

/** A box on the ground under the middle of part `k` of `ragdoll` where its body stands in `bodies`,
 *  `height` tall: along it half its capsule's core, across it twice its width — under that part
 *  more than beside it, under none of the arm's other part —: its size and centre. */
export function underMiddle(ragdoll: Ragdoll, bodies: Float32Array, k: number, height: number) {
  const { centre, halfHeight, radius } = capsuleIn(ragdoll, bodies, k)
  return { size: [halfHeight, height, 4 * radius], at: [centre.x, height / 2, centre.z] }
}

/** A kerb's or a stair's step, m: taller than a hand lying on the ground — the forearm's top some
 *  9 cm up —, a few centimetres under a stair's riser. */
export const KERB = 0.15

/** How far past its hand's end, m, what the arm is carried into lies; how far the arm is carried
 *  along its length over half a second, its forearm onto what lies there. */
export const GAP = 0.03
const CARRIED = 0.3

/** How `carriedInto` lays its box, past the box's size, and the mats on it: each where given. */
interface Carry {
  readonly weight?: number
  readonly clear?: number
  readonly gap?: number
  readonly topped?: number
  readonly mats?: number
}

/** The arm of `laidArm` set on its ground and carried along its length into a box of `size` (its
 *  first side along the arm) `gap` past its hand's end — static, or `weight` times as heavy as the
 *  whole arm (`massOf`); on the ground, or its underside `clear` over the arm's top (`armTop`);
 *  `mats` static mats `topped` thick laid on its top, one on another, each a body of its own,
 *  where given —: whether its bodies were written, how far, m, its root stood at most over where
 *  its targets held it, and how deep, at most, any part of it went where the box and the mats were
 *  laid, and which (`watchArm`). */
export async function carriedInto(
  size: readonly number[],
  { weight = 0, clear, gap = GAP, topped = 0, mats = 1 }: Carry = {},
) {
  const { world, ragdoll, arm, pose } = await laidArm()
  const { hand, way } = alongArm(ragdoll)
  const past = hand.halfHeight + hand.radius + gap + size[0] / 2
  const centre = hand.centre.clone().addScaledVector(way, past)
  const under = clear === undefined ? 0 : armTop(ragdoll) + clear
  const box = boxAt(
    world,
    size,
    [centre.x, under + size[1] / 2, centre.z],
    'box',
    weight * massOf(ragdoll),
  )
  const laid = [box.surface]
  for (let k = 0; topped > 0 && k < mats; k++) {
    const top = [centre.x, under + size[1] + (k + 0.5) * topped, centre.z]
    const name = k === 0 ? 'mat on it' : 'mat on the mat'
    laid.push(boxAt(world, [size[0], topped, size[2]], top, name).surface)
  }
  return carriedOnto(world, ragdoll, arm, pose, way, laid)
}

/** `arm` of `laidArm`, laid in `pose`, set on its ground and carried `CARRIED` m along `way` over
 *  half a second onto `laid` (`watchArm`'s reads). */
export function carriedOnto(
  world: World,
  ragdoll: Ragdoll,
  arm: Made,
  pose: Float32Array,
  way: { x: number; z: number },
  laid: readonly Surface[],
) {
  setOnGround(world, arm)
  const targets = pose.slice()
  const frames = Math.round(0.5 / STEP)
  return watchArm(world, ragdoll, targets, laid, frames, (f) =>
    sendCarried(world, arm, targets, pose, way, (CARRIED * f) / frames),
  )
}
