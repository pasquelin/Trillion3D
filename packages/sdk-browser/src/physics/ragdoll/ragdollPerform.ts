/**
 * A ragdoll's behaviours run from their catalogue (`RAGDOLL_BEHAVIOURS`): `Ragdoll.perform` starts
 * a row by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act, a
 * group of its tuning —, its params the row's, each at its default unless given; `Ragdoll.show` runs a row's whole showing —
 * the reflexes it sets, its trigger, then what is done to the body —; `Ragdoll.is` reads the state
 * a row ends in. One case a trigger's kind, a call or a setting: no row has code of its own.
 *
 * A push is counted in the body's legs a second (`speed × leg × mass` N·s, the mass its parts not
 * torn off), a tip by how far past its soles it carries the body's capture point, a point given by
 * default is one by the body (`RagdollBodyPoint`, from its soles: `measures.stand` under its root
 * part): the same row shows the same on any body. A row's hit or shot, and a showing's blow,
 * strike the part they name on its capsule's side the push comes from — never at the joint its
 * frame stands on, as near its parent's capsule —, or the part nearest the point given
 * (`RagdollPerformParams.at`) there; the body framed on its animation first while none of its
 * bodies stood, its frame found once a call; all a row needs is found before anything of the
 * ragdoll changes.
 */
import type {
  CollisionOptions,
  CollisionResponse,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { RENAMED, renamed } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { isJointPart } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import type {
  RagdollAsset,
  RagdollJoint,
  RagdollPart,
  RagdollRole,
  RagdollSoftLimit,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_STIMULI,
  RAGDOLL_WAYS,
  ragdollBehaviour,
  type RagdollBehaviour,
  type RagdollBodyPoint,
  type RagdollParam,
  type RagdollState,
  type RagdollStimulus,
  type RagdollWay,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import {
  RAGDOLL_TUNING,
  type RagdollBodyMeasures,
  type RagdollMeasures,
  type RagdollTuningGroup,
  type RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import {
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  within,
  type RagdollMode,
  type RagdollShotArms,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { partMasses } from './ragdollMeasures.ts'
import { finiteXyz, nearestPart, shotReactions, type Strike } from './ragdollStrikes.ts'
import type {
  Ragdoll,
  RagdollActOptions,
  RagdollPartControl,
  RagdollPerformParams,
  RagdollShotReactions,
} from './ragdollTypes.ts'

/** What a row is about (`RagdollPerformParams.object`): a body of the scene, or another ragdoll's
 *  part — an act about another body. */
type About = Object3D | RagdollPartControl

/** The status bits of a body at rest: asleep, or at rest after its fall (its reflexes'). */
export const SETTLED = RAGDOLL_STATUS.asleep | RAGDOLL_STATUS.rested
/** The status bits a state reads (`RAGDOLL_STATUS`). */
const BITS = {
  stumbling: RAGDOLL_STATUS.stumbling,
  teetering: RAGDOLL_STATUS.teetering,
  lostBalance: RAGDOLL_STATUS.lost,
  braced: RAGDOLL_STATUS.braced,
  kneeling: RAGDOLL_STATUS.kneeling,
  overWall: RAGDOLL_STATUS.overWall,
  fallen: RAGDOLL_STATUS.fallen,
  faceDown: RAGDOLL_STATUS.faceDown,
  settled: SETTLED,
  gripping: RAGDOLL_STATUS.gripping,
  gripLeft: RAGDOLL_STATUS.leftGripping,
  gripRight: RAGDOLL_STATUS.rightGripping,
  acting: RAGDOLL_STATUS.acting,
  floating: RAGDOLL_STATUS.floating,
  hanging: RAGDOLL_STATUS.hanging,
  pulled: RAGDOLL_STATUS.pulled,
  broken: RAGDOLL_STATUS.broken,
  passive: RAGDOLL_STATUS.passive,
  carried: RAGDOLL_STATUS.carried,
  seated: RAGDOLL_STATUS.seated,
  torn: RAGDOLL_STATUS.torn,
} as const satisfies Record<Exclude<RagdollState, 'standing' | 'animated'>, number>
/** What a body on its feet is not: carried, seated or hanging, it is borne off them. */
export const OFF_ITS_FEET =
  RAGDOLL_STATUS.fallen |
  RAGDOLL_STATUS.lost |
  RAGDOLL_STATUS.kneeling |
  RAGDOLL_STATUS.carried |
  RAGDOLL_STATUS.seated |
  RAGDOLL_STATUS.hanging

/** Whether a ragdoll of `mode` whose simulation last told `status` is in `state`: on its feet
 *  unless limp, fallen, its balance lost, on its knees, carried, seated or hanging —
 *  an `'animated'` one always —; the animation's alone once its mode is `'animated'` and it is not
 *  `recovering`, its pose still blending back into it. */
export function ragdollIs(
  status: number,
  mode: RagdollMode,
  state: RagdollState,
  recovering = false,
) {
  if (state === 'standing') return mode !== 'limp' && (status & OFF_ITS_FEET) === 0
  if (state === 'animated') return mode === 'animated' && !recovering
  if (!Object.hasOwn(BITS, state))
    throw new RangeError(`A ragdoll is in no state '${String(state)}'.`)
  return (status & BITS[state]) !== 0
}

/** Whether `value` is a point of the world: an object of three finite numbers `x, y, z`. */
function isPoint(value: unknown) {
  if (typeof value !== 'object' || value === null) return false
  const { x, y, z } = value as XYZLike
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
}

/** `value` of an option among `options` under its new name where it names a collision channel or
 *  response as it was before it was renamed and the list holds the new one, the rename said then
 *  alone (`renamed`); else as it came, nothing said: an earlier channel's name given a list of
 *  roles is refused under the name the page wrote. */
function currentOption(options: readonly (string | number)[], value: unknown) {
  if (typeof value !== 'string' || options.includes(value)) return value
  for (const kind of ['collisionChannel', 'collisionResponse'] as const) {
    const table: Readonly<Record<string, string>> = RENAMED[kind]
    if (Object.hasOwn(table, value) && options.includes(table[value]!)) return renamed(kind, value)
  }
  return value
}

/** `given` for `row`: each of its params at its default unless given, a number within its bounds,
 *  an option one of its list (a collision channel or response named as before read under its new
 *  name, `currentOption`) and a point one of the world, else a `RangeError`; a name the row
 *  lacks — one of its own, never one every object inherits — is one too, but its `object`, and the
 *  point `at` a row that strikes the body is given (`RagdollPerformParams.at`). */
function paramsOf(row: RagdollBehaviour, given: RagdollPerformParams) {
  const struck = strikes(row.trigger)
  for (const name of Object.keys(given))
    if (name !== 'object' && !(struck && name === 'at') && !Object.hasOwn(row.params, name))
      throw new RangeError(`The behaviour '${row.id}' takes no '${name}'.`)
  const values: Record<string, number | string | XYZLike | RagdollBodyPoint> = {}
  for (const [name, param] of Object.entries<RagdollParam>(row.params)) {
    let value = given[name] ?? param.default
    if ('options' in param) {
      value = currentOption(param.options, value) as typeof value
      if (!param.options.includes(value as string | number))
        throw new RangeError(`'${row.id}': ${name} is one of ${param.options.join(', ')}.`)
    } else if ('minimum' in param) {
      within(param, value as number, name, `behaviour '${row.id}' `)
    } else if (value !== param.default && !isPoint(value)) {
      throw new RangeError(`'${row.id}': ${name} is a point of the world, three finite numbers.`)
    }
    values[name] = value as number | string | XYZLike | RagdollBodyPoint
  }
  return values
}

/** Under this share of its length across the ground, a body's right stands up: it lies on its
 *  side. */
const ON_SIDE = 0.3
/** The parts its trunk rises to from its pelvis, the first it has. */
const TRUNK: readonly RagdollRole[] = ['chest', 'spine', 'head']

/** The way from `role`'s left part to its right one where they stand; `null` without both — a
 *  part torn off is the body's no more. */
function pairOf(ragdoll: Ragdoll, role: RagdollRole) {
  const sides = ([-1, 1] as const).map((side) =>
    ragdoll.parts.find((part) => part.role === role && part.side === side && !part.torn),
  )
  return sides[0] && sides[1] ? sides[1].position.clone().sub(sides[0].position) : null
}

/** The way from its pelvis up its trunk where it stands; `null` with no trunk. */
function trunkOf(ragdoll: Ragdoll) {
  for (const role of TRUNK) {
    const top = ragdoll.parts.find((part) => part.role === role && !part.torn)
    if (top) return top.position.clone().sub(ragdoll.parts[0].position)
  }
  return null
}

/** The body's frame where it stands now: its right from its left hip to its right one — its
 *  shoulders', with no legs — across the world's up, and its front the world's up across it.
 *  Lying on its side — its right standing up (`ON_SIDE`) —, its front is the way its chest faces
 *  (its trunk across its right) across the world's up, and its right that front across the up. */
export function frameOf(ragdoll: Ragdoll) {
  const up = new Vector3(0, 1, 0)
  const hips = pairOf(ragdoll, 'thigh') ?? pairOf(ragdoll, 'upperArm') ?? new Vector3(1, 0, 0)
  const right = hips.clone().addScaledVector(up, -hips.dot(up))
  const trunk = trunkOf(ragdoll)
  if (trunk && right.length() < ON_SIDE * hips.length()) {
    const faces = trunk.cross(hips)
    right.crossVectors(faces.addScaledVector(up, -faces.dot(up)), up)
  }
  right.normalize()
  const front = new Vector3().crossVectors(up, right)
  return { up, right, front }
}
/** The body's frame where it stands now (`frameOf`). */
type BodyFrame = ReturnType<typeof frameOf>

/** `way` across the ground, in the world, for the body whose frame has `right` and `front`: a
 *  vector of its own — a staging's scene's ways too (`ragdollScenery.ts`). */
export function bodyWay({ right, front }: Pick<BodyFrame, 'right' | 'front'>, way: RagdollWay) {
  if (way === 'front') return front.clone()
  if (way === 'back') return front.clone().negate()
  return way === 'right' ? right.clone() : right.clone().negate()
}

/** A param's point in the world: the one given, or its default by the body of `measures` framed
 *  by `frame`, from its soles — `measures.stand` under its root part. */
export function pointOf(
  ragdoll: Ragdoll,
  { up, right, front }: BodyFrame,
  measures: RagdollBodyMeasures,
  value: XYZLike | RagdollBodyPoint,
) {
  if ('x' in value) return value
  const { height, stand } = measures
  const soles = ragdoll.parts[0].position.clone().addScaledVector(up, -stand)
  return soles
    .addScaledVector(right, value.right * height)
    .addScaledVector(up, value.up * height)
    .addScaledVector(front, value.front * height)
}

/** Where the capsule of `ragdoll`'s part `k` has its centre now, in the world at its root's scale:
 *  its centre of mass. */
export const partCentre = (ragdoll: RagdollHandle, k: number) =>
  new Vector3()
    .fromArray(ragdoll.asset.parts[k].center)
    .multiplyScalar(ragdoll._scale)
    .applyQuaternion(ragdoll.parts[k].quaternion)
    .add(ragdoll.parts[k].position)

/** Part `k`'s capsule's half line in the world now, at its root's scale: from its middle
 *  (`partCentre`) to one of its ends, the other that middle less it. */
export const halfLineOf = (ragdoll: RagdollHandle, k: number) =>
  new Vector3(0, ragdoll.asset.parts[k].halfHeight * ragdoll._scale, 0)
    .applyQuaternion(new Quaternion().fromArray(ragdoll.asset.parts[k].rotation))
    .applyQuaternion(ragdoll.parts[k].quaternion)

/** The body's mass, kilograms, and its centre of mass now, in the world at its root's scale: its
 *  parts' capsules' centres (`partCentre`) weighed by `masses` — by default as the module runs
 *  them (`partMasses`): the centre the simulation carries — but those torn off, which weigh
 *  nothing of the body's. */
export function massOf(
  ragdoll: RagdollHandle,
  masses: readonly number[] = partMasses(ragdoll.asset),
) {
  const centre = new Vector3()
  let mass = 0
  masses.forEach((m, k) => {
    if (ragdoll.parts[k].torn) return
    centre.addScaledVector(partCentre(ragdoll, k), m)
    mass += m
  })
  return { centre: centre.multiplyScalar(1 / mass), mass }
}

/** The push of `speed` legs (`measures.leg`) a second along `way`, N·s in the world, for the body
 *  framed by `frame`: its whole mass's (`massOf`). */
function pushOf(
  ragdoll: RagdollHandle,
  frame: BodyFrame,
  measures: RagdollMeasures,
  way: RagdollWay,
  speed: number,
) {
  return bodyWay(frame, way).multiplyScalar(speed * measures.leg * massOf(ragdoll).mass)
}

/** What a showing is sized by of the world it is in: its gravity's pull, m/s², which a tip and a
 *  throw are sized for, and the height a throw aims at given no `up`, the body's heights
 *  (`RAGDOLL_STAGING.start.throwAt`). */
export interface ShownIn {
  readonly gravity: number
  readonly throwAt: number
}
/** A showing in no world the page gives: the engine's gravity (`GRAVITY_PRESETS.earth`), a throw
 *  aimed at the staging's default height. */
const ALONE: ShownIn = {
  gravity: GRAVITY_PRESETS.earth,
  throwAt: RAGDOLL_STAGING.start.throwAt.default,
}

/** The push along `toward` that carries `ragdoll`'s capture point — its centre of mass plus its
 *  velocity over √(g / h), h that centre's height over its soles' lowest point, g `gravity`
 *  (m/s²) — `past` legs beyond its soles' front (its feet, else its shins' ends; a part torn off
 *  the body's no more), N·s in the world: its parts as they stand, at its root's scale, weighed by
 *  their masses as the module runs them (`massOf`, `partMasses`) — the centre the simulation
 *  carries —, the body framed by `frame`; a leg `measures.leg`. A `RangeError` for a body with no
 *  sole under its centre — no foot nor calf left, or lying with them above it —: no capture
 *  point, and no push that is not a number reaches the simulation. */
function tipOf(
  ragdoll: RagdollHandle,
  frame: BodyFrame,
  measures: RagdollMeasures,
  { toward, past }: { readonly toward: RagdollWay; readonly past: number },
  gravity: number,
) {
  const way = bodyWay(frame, toward),
    scale = ragdoll._scale
  const kept = (role: string) => ragdoll.parts.some((part) => part.role === role && !part.torn)
  const sole = kept('foot') ? 'foot' : 'calf'
  const { centre, mass } = massOf(ragdoll)
  let [front, low] = [-Infinity, Infinity]
  ragdoll.asset.parts.forEach((part, k) => {
    if (ragdoll.parts[k].torn || part.role !== sole) return
    const [middle, line] = [partCentre(ragdoll, k), halfLineOf(ragdoll, k)]
    for (const end of [middle.clone().add(line), middle.clone().sub(line)]) {
      front = Math.max(front, end.dot(way) + part.radius * scale)
      low = Math.min(low, end.y - part.radius * scale)
    }
  })
  const height = centre.y - low
  if (!(height > 0))
    throw new RangeError('A ragdoll tipped stands on no foot or calf under its centre of mass.')
  const omega = Math.sqrt(gravity / height)
  const ahead = front - centre.dot(way) + past * measures.leg
  return way.multiplyScalar(mass * omega * ahead)
}

/** The part of `role` struck: on `side` where the body has two; a `RangeError` for one torn off —
 *  the body's no more —, as for one it lacks. */
function struck(ragdoll: Ragdoll, role: RagdollRole, side: number | undefined) {
  const sided = ragdoll.parts.some((part) => part.role === role && part.side !== 0)
  const part = ragdoll.part(role, sided ? ((side ?? 1) as -1 | 1) : undefined)
  if (part.torn) throw new RangeError(`A ragdoll's part ${role} ${part.side} is torn off.`)
  return part
}

/** The part a pose row's `values` turn: of its role, on its side where the body has two. */
const posedOf = (ragdoll: Ragdoll, values: Readonly<Record<string, unknown>>) =>
  struck(ragdoll, values.role as RagdollRole, values.side as number)

/** A blow on a part: its rank, where it strikes, and its push, N·s, in the world. */
interface Blow {
  readonly part: number
  readonly point: readonly number[]
  readonly push: readonly number[]
}

/** Where a push along `push` strikes `part`: its capsule's surface on the side the push comes from,
 *  in the world at the root's scale. */
function strikePoint(ragdoll: RagdollHandle, part: RagdollPartControl, push: Vector3) {
  const { radius } = ragdoll.asset.parts[part.index]
  return partCentre(ragdoll, part.index)
    .addScaledVector(push.clone().normalize(), -radius * ragdoll._scale)
    .toArray()
}

/** The blow of `push` on `part`. */
const blowOn = (ragdoll: RagdollHandle, part: RagdollPartControl, push: Vector3): Blow => ({
  part: part.index,
  point: strikePoint(ragdoll, part, push),
  push: push.toArray(),
})

/** Queues `blow`: a hit, or a shot of `shot`'s reactions. */
const strike = (ragdoll: RagdollHandle, { part, point, push }: Blow, shot: Strike['shot']) =>
  ragdoll._strike(part, point, push, shot)

/** What a setting changes of a part's joint, by the part and its rank. */
type JointChange = (part: RagdollPart, k: number) => Partial<RagdollJoint>

/** `asset` with each part's joint as `change` gives it. */
function withJoints(asset: RagdollAsset, change: JointChange): RagdollAsset {
  return {
    ...asset,
    parts: asset.parts.map((part, k) =>
      part.parent < 0 ? part : { ...part, joint: { ...part.joint, ...change(part, k) } },
    ),
  }
}

/** Whether `b` is joint `a`'s soft limit, field by field — or neither has one. */
const sameSoft = ({ soft: a }: RagdollJoint, b: RagdollSoftLimit | undefined) =>
  a === b ||
  (!!a && !!b && a.margin === b.margin && a.frequency === b.frequency && a.damping === b.damping)

/** Whether `change` leaves every joint of `asset` as it stands: each field it gives the joint's
 *  own. */
function unchanged(asset: RagdollAsset, change: JointChange) {
  return asset.parts.every((part, k) => {
    if (part.parent < 0) return true
    const given = change(part, k)
    return (Object.keys(given) as (keyof RagdollJoint)[]).every((key) =>
      key === 'soft' ? sameSoft(part.joint, given.soft) : part.joint[key] === given[key],
    )
  })
}

/** `change` set on `ragdoll`'s joints in place (`_limit`), none when it leaves them as they stand:
 *  a setting asked again writes nothing. */
function limitJoints(ragdoll: RagdollHandle, change: JointChange) {
  if (!unchanged(ragdoll.asset, change)) ragdoll._limit(withJoints(ragdoll.asset, change))
}

/** The widest half cone whose middle turns `centre` from the rest pose stays within a half turn of
 *  it (`checkRagdollAsset`): the two never past π, rounding included. */
function widest(centre = 0) {
  const turn = Math.abs(centre),
    half = Math.PI - turn
  return turn + half > Math.PI ? half - Math.PI * Number.EPSILON : half
}

/** `joint`'s limits scaled by `scale`: each half cone within a half turn of the rest pose with the
 *  turn of its middle (`planeCentre`, `normalCentre`), its twist within a half turn. */
function scaledLimits(joint: RagdollJoint, scale: number) {
  return {
    planeHalfCone: Math.min(widest(joint.planeCentre), joint.planeHalfCone * scale),
    normalHalfCone: Math.min(widest(joint.normalCentre), joint.normalHalfCone * scale),
    twistMin: Math.max(-Math.PI, joint.twistMin * scale),
    twistMax: Math.min(Math.PI, joint.twistMax * scale),
  }
}

type Values = ReturnType<typeof paramsOf>

/** A row's setting, set: a role's limits scaled from the asset the page gave (`_given`), the same
 *  however often they are, and the soft limits, each set on its joints in place — asked again as
 *  they stand, nothing (`limitJoints`). */
function set(ragdoll: RagdollHandle, row: RagdollBehaviour, path: string, values: Values) {
  if (path === 'mode') ragdoll.mode = values.mode as RagdollMode
  else if (path === 'strength') ragdoll.strength = values.strength as number
  else if (path === 'hold') ragdoll.hold = values.hold as number
  else if (path === 'damping') ragdoll.damping = values as Record<string, number>
  else if (path === 'partStrength' || path === 'blend') {
    const key = path === 'blend' ? 'blend' : 'strength'
    for (const top of ragdoll.parts.filter((part) => part.role === values.role))
      for (const part of ragdoll.below(top, true)) part[key] = values[key] as number
  } else if (path === 'limits') {
    const given = ragdoll._given.parts
    const scaled = ({ role }: RagdollPart, k: number) =>
      role === values.role ? scaledLimits(given[k].joint, values.scale as number) : {}
    limitJoints(ragdoll, scaled)
  } else if (path === 'softLimits') {
    const soft = { margin: values.margin, frequency: values.frequency, damping: values.damping }
    // No margin: each joint's own soft limit again, as the asset the page gave has it.
    const given = ragdoll._given.parts
    limitJoints(ragdoll, (_, k) => ({
      soft: soft.margin === 0 ? given[k].joint.soft : (soft as RagdollSoftLimit),
    }))
  } else if (path === 'pose') {
    const { plane, normal, twist } = values as Record<string, number>
    posedOf(ragdoll, values).pose = { plane, normal, twist }
  } else if (path === 'collision') ragdoll.collision = answering(ragdoll.collision, values)
  else throw new RangeError(`'${row.id}': no setting '${path}'.`)
}

/** `collision` with its answer to the channel of `values` set to their `response`, the rest kept. */
function answering(collision: CollisionOptions, values: Values): CollisionOptions {
  const asked = { [values.channel as string]: values.response as CollisionResponse }
  return { ...collision, responses: { ...collision.responses, ...asked } }
}

/** A row's call, made: its blow found before (`started`). */
function call(
  ragdoll: RagdollHandle,
  method: string,
  { row, values, measures, frame, blow }: Started,
  object: Object3D | undefined,
) {
  const at = () => pointOf(ragdoll, frame(), measures(), values.at as XYZLike | RagdollBodyPoint)
  if (method === 'fall') ragdoll.fall()
  else if (method === 'resetTuning') ragdoll.resetTuning()
  else if (method === 'recover') ragdoll.recover(values.seconds as number)
  else if (method === 'hit') strike(ragdoll, blow!, null)
  else if (method === 'shot') strike(ragdoll, blow!, shotReactions())
  else if (method === 'lookAt') ragdoll.lookAt(at())
  else if (method === 'aim') ragdoll.aim(at(), values.side as -1 | 0 | 1)
  else if (method === 'release') ragdoll.release(values.side as -1 | 0 | 1)
  else if (method === 'grab')
    ragdoll.grab(at(), {
      object,
      hands: values.hands as -1 | 0 | 1,
      strength: values.strength as number,
      pull: values.pull as number,
    })
  else if (method === 'weapon') {
    // Its point found first: nothing of the ragdoll changes before a refusal.
    const point = at()
    ragdoll.weapon(values.side as -1 | 1, { object: object! })
    ragdoll.aim(point, values.side as -1 | 1)
  } else throw new RangeError(`'${row.id}': no call '${method}'.`)
}

/** A shot with the reaction `key` alone, its weight — or its arms' mode — the row's: its blow. */
function shoot(ragdoll: RagdollHandle, key: string, values: Values, blow: Blow) {
  const reactions: Record<string, number | RagdollShotArms> = { arms: 'none' }
  for (const name of Object.keys(RAGDOLL_SHOT)) reactions[name] = 0
  reactions[key] = key === 'arms' ? (values.arms as RagdollShotArms) : (values.weight as number)
  strike(ragdoll, blow, shotReactions(reactions as Partial<RagdollShotReactions>))
}

/** What a call reads of the body, once and only when it needs it: its measures — before its make,
 *  each read measures it anew — and its frame where it stands (`frameOf`). */
function readsOf(ragdoll: RagdollHandle) {
  let measured: RagdollBodyMeasures | null = null,
    framed: BodyFrame | null = null
  return {
    measures: () => (measured ??= ragdoll.measures),
    frame: () => (framed ??= frameOf(ragdoll)),
  }
}
type Reads = ReturnType<typeof readsOf>

/** The blow of a row's `values`: along `toward` at `speed`, on its part of `role` (`side` where the
 *  body has two) — at `at` given, on the part nearest it there (`Ragdoll.hit`'s rule). */
function blowOf(
  ragdoll: RagdollHandle,
  { measures, frame }: Reads,
  values: Values,
  at: XYZLike | undefined,
): Blow {
  const { toward, speed } = values as { toward: RagdollWay; speed: number }
  const push = pushOf(ragdoll, frame(), measures(), toward, speed)
  if (!at)
    return blowOn(ragdoll, struck(ragdoll, values.role as RagdollRole, values.side as number), push)
  const point = finiteXyz('blow point', at)
  const part = nearestPart(ragdoll.asset, ragdoll.parts, ragdoll._scale, point)
  return { part: part.index, point, push: push.toArray() }
}

/** What a row's act is asked with (`Ragdoll.act`), from its `values` on the body `reads` reads: its
 *  weight, the number its trigger names, a way across the ground from where the body stands, a
 *  point, the part of its role — `side` where the body has two, its twin too with `twin` —, else
 *  the side it is asked of; a way of its own, or about `object`, as its trigger says. */
function askOf(
  ragdoll: RagdollHandle,
  trigger: Extract<RagdollBehaviour['trigger'], { kind: 'act' }>,
  values: Values,
  { measures, frame }: Reads,
  object: About | undefined,
) {
  const ask: { -readonly [K in keyof RagdollActOptions]: RagdollActOptions[K] } = {
    weight: values.weight as number,
  }
  if (trigger.value) ask.value = values[trigger.value] as number
  if (trigger.random) ask.random = true
  if (trigger.object) ask.object = object
  if (values.toward) ask.toward = bodyWay(frame(), values.toward as RagdollWay)
  if (values.at)
    ask.at = pointOf(ragdoll, frame(), measures(), values.at as XYZLike | RagdollBodyPoint)
  if (values.role) ask.part = struck(ragdoll, values.role as RagdollRole, values.side as number)
  else if (values.side !== undefined) ask.side = values.side as -1 | 0 | 1
  if (values.twin) ask.twin = true
  return ask
}

/** What a row's act and each act asked along with it (`with`) are asked with (`askOf`): an act
 *  along, the row's weight and the params it takes, its own number among them; the row's act, the
 *  params none of them takes. */
function asksOf(
  ragdoll: RagdollHandle,
  trigger: Extract<RagdollBehaviour['trigger'], { kind: 'act' }>,
  values: Values,
  reads: Reads,
  object: About | undefined,
) {
  const along = (trigger.with ?? []).map(({ act, takes = [], value }) => {
    const names: readonly string[] = value ? [...takes, value] : takes
    const own = Object.fromEntries(['weight', ...names].map((name) => [name, values[name]]))
    return { act, names, ask: askOf(ragdoll, { kind: 'act', act, value }, own, reads, object) }
  })
  const taken = new Set(along.flatMap(({ names }) => names))
  const rest = Object.fromEntries(Object.entries(values).filter(([name]) => !taken.has(name)))
  return { ask: askOf(ragdoll, trigger, rest, reads, object), along }
}

/** Whether a row's trigger strikes the body: a shot's, or a call to hit or shoot. */
const strikes = (trigger: RagdollBehaviour['trigger']) =>
  trigger.kind === 'shot' ||
  (trigger.kind === 'call' && (trigger.method === 'hit' || trigger.method === 'shot'))

/** The row of `id` with `given` as its params (`paramsOf`), what it reads of the body once
 *  (`readsOf`), and the blow its trigger strikes — at `given.at` for a point given —, found on the
 *  body framed (`RagdollHandle._frame`); a `RangeError`, nothing of the ragdoll changed, for the row
 *  a joint of the world's makes — nothing of the ragdoll's starts it —, a row about an object — a
 *  weapon's, an act's — given none, another ragdoll's part given a row no act starts, or a blow, an
 *  act or a setting on a part the body lacks or that is torn off. */
function started(ragdoll: RagdollHandle, id: string, given: RagdollPerformParams) {
  const row = ragdollBehaviour(id),
    { trigger } = row
  if (trigger.kind === 'joint')
    throw new RangeError(
      `'${row.id}' is a joint of the world's: add one between a part and what it holds (joint.fixed(ragdoll.part('hand', 1), object)).`,
    )
  if (trigger.kind !== 'act' && given.object && isJointPart(given.object))
    throw new RangeError(`'${row.id}': its object is a body of the scene, not a ragdoll's part.`)
  const values = paramsOf(row, given)
  if (trigger.kind === 'call' && trigger.method === 'weapon' && !given.object)
    throw new RangeError(`'${row.id}': give the object its hand holds (object).`)
  if (trigger.kind === 'act' && trigger.object && !given.object)
    throw new RangeError(`'${row.id}': give the object it is about (object).`)
  const { role } = values
  if (trigger.kind === 'setting' && role && !ragdoll.parts.some((part) => part.role === role))
    throw new RangeError(`'${row.id}': the body has no part of role '${String(role)}'.`)
  // A pose turns a joint: its root, which none holds, has none to turn.
  if (trigger.kind === 'setting' && trigger.path === 'pose' && !posedOf(ragdoll, values).index)
    throw new RangeError(`'${row.id}': the root part has no joint to pose.`)
  ragdoll._frame()
  const reads = readsOf(ragdoll)
  const blow = strikes(trigger) ? blowOf(ragdoll, reads, values, given.at) : null
  const asks = trigger.kind === 'act' ? asksOf(ragdoll, trigger, values, reads, given.object) : null
  return { row, trigger, values, ...reads, blow, asks, given }
}
type Started = ReturnType<typeof started>

/** The tuning patch of `group` from a row's `values`: each of the group's values the page gave
 *  (`given`), or the row sets — its default not the table's, a person's (`retuned`) —; none of
 *  the others, which keep what the asset and the page hold. */
function tunedOf(group: RagdollTuningGroup, values: Values, given: RagdollPerformParams) {
  const table: Readonly<Record<string, { readonly default: number }>> = RAGDOLL_TUNING[group]
  const named = Object.keys(table)
    .filter((name) => given[name] !== undefined || values[name] !== table[name].default)
    .map((name) => [name, values[name]])
  return { [group]: Object.fromEntries(named) } as RagdollTuningPatch
}

/** Starts a row by its trigger, all it needs found before (`started`). */
function start(ragdoll: RagdollHandle, s: Started, object?: About) {
  const { row, trigger, values, given } = s
  // The group of its tuning its row carries — a gait's numbers, a person's air — set before it
  // starts.
  if (row.tuned) ragdoll.tuning = tunedOf(row.tuned, values, given)
  if (trigger.kind === 'reflex') ragdoll.reflexes = { [trigger.key]: values.weight as number }
  else if (trigger.kind === 'shot') shoot(ragdoll, trigger.key, values, s.blow!)
  // A call's object is a body of the scene: another ragdoll's part was refused (`started`).
  else if (trigger.kind === 'call') call(ragdoll, trigger.method, s, object as Object3D | undefined)
  else if (trigger.kind === 'act') {
    // The acts asked along with it after it.
    ragdoll.act(trigger.act, s.asks!.ask)
    for (const along of s.asks!.along) ragdoll.act(along.act, along.ask)
  } else if (trigger.kind === 'tuning') ragdoll.tuning = tunedOf(trigger.group, values, given)
  else set(ragdoll, row, trigger.path, values)
}

/** The part a row's blow strikes (`Started.blow`), else `undefined`. */
const struckBy = (ragdoll: RagdollHandle, blow: Blow | null) =>
  blow ? ragdoll.parts[blow.part] : undefined

/** Starts the behaviour `id` on `ragdoll` by its trigger (`Ragdoll.perform`); the part a row that
 *  strikes the body strikes. */
export function performBehaviour(
  ragdoll: RagdollHandle,
  id: string,
  given: RagdollPerformParams = {},
) {
  const s = started(ragdoll, id, given)
  start(ragdoll, s, given.object)
  return struckBy(ragdoll, s.blow)
}

/** The blows a row's showing gives the body once it is started: a hit or a bullet on its part of
 *  `role`, or a shove — a tip's sized to its build (`tipOf`) — shared by its trunk's parts not torn
 *  off. */
function stimulusBlows(
  ragdoll: RagdollHandle,
  { measures, frame }: Reads,
  stimulus: RagdollStimulus,
  { gravity }: ShownIn,
): Blow[] {
  if (stimulus.kind === 'none' || stimulus.kind === 'throw') return []
  const push =
    stimulus.kind === 'tip'
      ? tipOf(ragdoll, frame(), measures(), stimulus, gravity)
      : pushOf(ragdoll, frame(), measures(), stimulus.toward, stimulus.speed)
  if (stimulus.kind === 'hit' || stimulus.kind === 'shot')
    return [blowOn(ragdoll, struck(ragdoll, stimulus.role, stimulus.side), push)]
  const trunk = (['pelvis', 'spine', 'chest'] as const).flatMap((role) =>
    ragdoll.parts.filter((part) => part.role === role && !part.torn),
  )
  push.multiplyScalar(1 / trunk.length)
  return trunk.map((part) => blowOn(ragdoll, part, push))
}

/** `stimulus` as a page gave it: one of `RAGDOLL_STIMULI`, its way one of `RAGDOLL_WAYS`, its
 *  number finite and not below 0 — a throw's over 0 —, its role one of `RAGDOLL_ROLES`; else a
 *  `RangeError`. */
function checkedStimulus(stimulus: RagdollStimulus) {
  const { kind } = stimulus
  if (!RAGDOLL_STIMULI.includes(kind))
    throw new RangeError(
      `A ragdoll is shown by ${RAGDOLL_STIMULI.join(', ')}, not '${String(kind)}'.`,
    )
  if (kind === 'none') return stimulus
  if (kind === 'throw') {
    if (!(Number.isFinite(stimulus.speed) && stimulus.speed > 0))
      throw new RangeError(`A ragdoll's 'throw' goes at a speed over 0.`)
    if (stimulus.up !== undefined && !(Number.isFinite(stimulus.up) && stimulus.up >= 0))
      throw new RangeError(`A ragdoll's 'throw' is aimed 0 or more of its heights up.`)
    return stimulus
  }
  const amount = kind === 'tip' ? stimulus.past : stimulus.speed
  if (!RAGDOLL_WAYS.includes(stimulus.toward) || !(Number.isFinite(amount) && amount >= 0))
    throw new RangeError(
      `A ragdoll's '${kind}' goes one of ${RAGDOLL_WAYS.join(', ')}, by 0 or more.`,
    )
  if ((kind === 'hit' || kind === 'shot') && !RAGDOLL_ROLES.includes(stimulus.role))
    throw new RangeError(`A ragdoll's ${kind} is on a part of ${RAGDOLL_ROLES.join(', ')}.`)
  return stimulus
}

/** A showing's throw (`RagdollStimulus` `'throw'`): the velocity that throws `object` from where it
 *  stands to the point `up` of its heights over `ragdoll`'s soles — by default the world's
 *  `throwAt` (`ShownIn`), its chest —, `speed` legs (`measures.leg`) a second across the ground
 *  under that world's `gravity`, and its physics to launch it by; a `RangeError` for no object the
 *  world simulates, or one over that point. */
function launchOf(
  ragdoll: RagdollHandle,
  { measures, frame }: Reads,
  object: About | undefined,
  { speed, up }: Extract<RagdollStimulus, { kind: 'throw' }>,
  { gravity, throwAt }: ShownIn,
) {
  if (!(object instanceof Mesh) || !object.physics)
    throw new RangeError(`A ragdoll's 'throw' throws its object: give one the world simulates.`)
  const { position } = worldPoseOf(object)
  const to = pointOf(ragdoll, frame(), measures(), { right: 0, up: up ?? throwAt, front: 0 })
  const across = new Vector3(to.x - position[0], 0, to.z - position[2])
  const far = across.length()
  if (!(far > 0)) throw new RangeError(`A ragdoll's 'throw' comes from away from its chest.`)
  const time = far / (speed * measures().leg)
  const velocity = across.multiplyScalar(1 / time)
  velocity.y = (to.y - position[1]) / time + 0.5 * gravity * time
  return { physics: object.physics, velocity }
}

/** Shows the behaviour `id` on `ragdoll` (`Ragdoll.show`): the reflexes its row sets, its trigger,
 *  then what is done to the body — its row's stimulus, or the one given in its place: blows, or
 *  its object thrown at it, sized for the world it is shown `in` (`ShownIn`) —, all of it found
 *  before anything changes; the part its trigger's blow strikes, else its stimulus's one hit or
 *  bullet. The state it starts from and the scene it needs (`from`, `needs`) are the caller's. */
export function showBehaviour(
  ragdoll: RagdollHandle,
  id: string,
  given: RagdollPerformParams = {},
  stimulus?: RagdollStimulus,
  shownIn: ShownIn = ALONE,
) {
  const row = started(ragdoll, id, given),
    shown = stimulus ? checkedStimulus(stimulus) : row.row.stimulus,
    blows = stimulusBlows(ragdoll, row, shown, shownIn),
    launch = shown.kind === 'throw' ? launchOf(ragdoll, row, given.object, shown, shownIn) : null
  ragdoll.reflexes = row.row.reflexes
  start(ragdoll, row, given.object)
  // A bullet with a shot's own reactions, as `ragdoll.shot` gives them by default.
  const reacts = shown.kind === 'shot' ? shotReactions() : null
  for (const blow of blows) strike(ragdoll, blow, reacts)
  launch?.physics.velocity.set(launch.velocity.x, launch.velocity.y, launch.velocity.z)
  return struckBy(ragdoll, row.blow ?? (blows.length === 1 ? blows[0] : null))
}
