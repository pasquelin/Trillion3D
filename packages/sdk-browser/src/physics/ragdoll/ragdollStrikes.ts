/**
 * A ragdoll's hits and shots (`Ragdoll.hit`, `Ragdoll.shot`): the part struck — the one whose
 * capsule, as it stands, is nearest the point —, the numbers refused when one is not finite, and
 * the strike queued on the ragdoll until a frame of its made ragdoll writes it, after its drive
 * (`ragdollMade.ts`): struck in the frame its mode changes, its bodies take it simulated; struck
 * before it is made, they take it once they are — the last `STRIKES_UNMADE` —; let go by the level
 * of detail, they take none.
 */
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { writeRagdollShot } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { RAGDOLL_SHOT_ARMS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  boundedShot,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  RAGDOLL_SHOT_ARMS_DEFAULT,
  type RagdollShotName,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { PartControl } from './ragdollParts.ts'
import type { RagdollShotReactions } from './ragdollTypes.ts'

/** A hit or a shot queued on a ragdoll (`writeStrikes`). */
export interface Strike {
  /** The part struck, by rank. */
  readonly part: number
  /** The point, in the world — `null` for the part's centre of mass: a push of its momentum alone,
   *  no blow its reflexes answer (a staged drop's run and spin) —, and the impulse, N·s, in the
   *  world. */
  readonly point: readonly number[] | null
  readonly impulse: readonly number[]
  /** A shot's reactions (`RAGDOLL_SHOT`'s strengths, in its order) and its arms
   *  (`RAGDOLL_SHOT_ARMS`) — a shot has a point —; `null` for a hit, or a push at the centre of
   *  mass. */
  readonly shot: { readonly reactions: Float32Array; readonly arms: number } | null
}

/** The names of a shot's reactions, in RAGDOLL_SHOT's order, and their defaults. */
const SHOT_NAMES = Object.keys(RAGDOLL_SHOT) as RagdollShotName[]
const SHOT_DEFAULTS = Float32Array.from(SHOT_NAMES, (name) => RAGDOLL_SHOT[name].default)

/** The most strikes a ragdoll not made keeps for its bodies, the last ones: a page striking it long
 *  before it is made lands no pile of them in one frame, a shotgun's pellets still all. */
export const STRIKES_UNMADE = 16

/** Throws a `RangeError` naming `what` for a `v` one of whose three numbers is not finite. */
export function refuseNotFinite(what: string, { x, y, z }: XYZLike) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
    throw new RangeError(`A ragdoll's ${what} is three finite numbers, not ${x}, ${y}, ${z}.`)
}

/** `v`'s three numbers; a `RangeError` naming `what` for one that is not finite. */
export function finiteXyz(what: string, v: XYZLike): [number, number, number] {
  refuseNotFinite(what, v)
  return [v.x, v.y, v.z]
}

/** A shot's reactions: the defaults, each field `given` replacing its own — every one checked
 *  (`RAGDOLL_SHOT`, `RAGDOLL_SHOT_ARM_MODES`), a `RangeError` for one past its bound or a name
 *  none of a shot's. */
export function shotReactions(given: Partial<RagdollShotReactions> = {}) {
  const reactions = SHOT_DEFAULTS.slice()
  for (const [name, value] of Object.entries(given)) {
    if (name === 'arms') continue
    if (!Object.hasOwn(RAGDOLL_SHOT, name)) throw new RangeError(`A shot has no reaction ${name}.`)
    const k = SHOT_NAMES.indexOf(name as RagdollShotName)
    reactions[k] = boundedShot(name as RagdollShotName, value as number)
  }
  const arms = given.arms ?? RAGDOLL_SHOT_ARMS_DEFAULT
  if (!RAGDOLL_SHOT_ARM_MODES.includes(arms))
    throw new RangeError(`A shot's arms are ${RAGDOLL_SHOT_ARM_MODES.join(', ')}, not ${arms}.`)
  return { reactions, arms: RAGDOLL_SHOT_ARMS[arms] }
}

/** Scratch of `capsuleDistance`: a capsule's centre and axis in the world, the point from its
 *  centre, and its turn in its part's frame. */
const centre = new Vector3(),
  axis = new Vector3(),
  offset = new Vector3(),
  turn = new Quaternion()

/** The capsule of `part` (frame `at`, in the world, at `scale`): the distance from `point` to its
 *  surface, negative inside, on the scratch above: a call makes no vector. */
function capsuleDistance(
  part: RagdollAsset['parts'][number],
  at: PartControl,
  scale: number,
  point: readonly number[],
) {
  centre.fromArray(part.center).multiplyScalar(scale)
  axis.set(0, 1, 0).applyQuaternion(turn.fromArray(part.rotation))
  centre.applyQuaternion(at.quaternion).add(at.position)
  axis.applyQuaternion(at.quaternion)
  offset.set(point[0], point[1], point[2]).sub(centre)
  const half = part.halfHeight * scale,
    along = clampLowWins(offset.dot(axis), -half, half)
  return offset.sub(axis.multiplyScalar(along)).length() - part.radius * scale
}

/** The part of `parts` (of `asset`, framed as they stand, at `scale`) whose capsule is nearest
 *  `point` (world); a call makes no vector. */
export function nearestPart(
  asset: RagdollAsset,
  parts: readonly PartControl[],
  scale: number,
  point: readonly number[],
) {
  let nearest = parts[0],
    best = Infinity
  for (let k = 0; k < asset.parts.length; k++) {
    const distance = capsuleDistance(asset.parts[k], parts[k], scale, point)
    if (distance >= best) continue
    nearest = parts[k]
    best = distance
  }
  return nearest
}

/** Writes each of `strikes` on the made ragdoll `id`, its parts' bodies `engines`: a hit an
 *  impulse at its point — a blow its reflexes answer (`IMPULSE_AT`) —, a push at the centre of
 *  mass a plain impulse (`IMPULSE`), a shot a RAGDOLL_SHOT; the queue left empty. */
export function writeStrikes(
  strikes: Strike[],
  writer: CommandWriter,
  id: number,
  engines: readonly number[],
) {
  for (let i = 0; i < strikes.length; i++) {
    const { part, point, impulse, shot } = strikes[i],
      body = engines[part] & BODY_INDEX
    if (!point) writer.impulse(body, impulse)
    else if (shot) writeRagdollShot(writer, id, part, { point, impulse }, shot.reactions, shot.arms)
    else writer.impulseAt(body, impulse, point)
  }
  strikes.length = 0
}
