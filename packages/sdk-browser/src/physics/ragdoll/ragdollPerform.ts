/**
 * A ragdoll's behaviours run from their catalogue (`RAGDOLL_BEHAVIOURS`): `Ragdoll.perform` starts
 * a row by its trigger — a reflex's weight, a shot with one reaction, a call, a setting, an act, a
 * group of its tuning —, its params the row's, each at its default unless given; `Ragdoll.show` runs a row's whole showing —
 * the reflexes it sets, its trigger, then what is done to the body —; `Ragdoll.is` reads the state
 * a row ends in. One case a trigger's kind, a call or a setting: no row has code of its own.
 *
 * A push is counted in the body's legs a second (`speed × leg × mass` N·s), a tip by how far past
 * its soles it carries the body's capture point, a point given by default is one by the body
 * (`RagdollBodyPoint`): the same row shows the same on any body. A
 * row's hit or shot, and a showing's blow, strike the part they name on its capsule's side the
 * push comes from — never at the joint its frame stands on, as near its parent's capsule —, the
 * body framed on its animation first while none of its bodies stood; all a row needs is found
 * before anything of the ragdoll changes.
 */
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
import type {
  RagdollMeasures,
  RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import {
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  type RagdollMode,
  type RagdollShotArms,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { evenedMasses } from './ragdollMeasures.ts'
import { shotReactions, type Strike } from './ragdollStrikes.ts'
import type {
  Ragdoll,
  RagdollActOptions,
  RagdollPartControl,
  RagdollPerformParams,
  RagdollShotReactions,
} from './ragdollTypes.ts'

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
  settled: RAGDOLL_STATUS.asleep | RAGDOLL_STATUS.rested,
  gripping: RAGDOLL_STATUS.gripping,
  acting: RAGDOLL_STATUS.acting,
  floating: RAGDOLL_STATUS.floating,
  hanging: RAGDOLL_STATUS.hanging,
  pulled: RAGDOLL_STATUS.pulled,
  broken: RAGDOLL_STATUS.broken,
} as const satisfies Record<Exclude<RagdollState, 'standing' | 'animated'>, number>
/** What a body on its feet is not. */
const DOWN = RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.lost | RAGDOLL_STATUS.kneeling

/** Whether a ragdoll of `mode` whose simulation last told `status` is in `state`: on its feet
 *  unless limp, fallen, its balance lost or on its knees — an `'animated'` one always —; the
 *  animation's alone once its mode is `'animated'` and it is not `recovering`, its pose still
 *  blending back into it. */
export function ragdollIs(
  status: number,
  mode: RagdollMode,
  state: RagdollState,
  recovering = false,
) {
  if (state === 'standing') return mode !== 'limp' && (status & DOWN) === 0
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

/** `given` for `row`: each of its params at its default unless given, a number within its bounds,
 *  an option one of its list and a point one of the world, else a `RangeError`; a name the row
 *  lacks — one of its own, never one every object inherits — is one too. */
function paramsOf(row: RagdollBehaviour, given: RagdollPerformParams) {
  for (const name of Object.keys(given))
    if (name !== 'object' && !Object.hasOwn(row.params, name))
      throw new RangeError(`The behaviour '${row.id}' takes no '${name}'.`)
  const values: Record<string, number | string | XYZLike | RagdollBodyPoint> = {}
  for (const [name, param] of Object.entries<RagdollParam>(row.params)) {
    const value = given[name] ?? param.default
    if ('options' in param) {
      if (!param.options.includes(value as string | number))
        throw new RangeError(`'${row.id}': ${name} is one of ${param.options.join(', ')}.`)
    } else if ('minimum' in param) {
      const n = value as number
      if (!(n >= param.minimum && n <= param.maximum))
        throw new RangeError(`'${row.id}': ${name} is from ${param.minimum} to ${param.maximum}.`)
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

/** The way from `role`'s left part to its right one where they stand; `null` without both. */
function pairOf(ragdoll: Ragdoll, role: RagdollRole) {
  const sides = ([-1, 1] as const).map((side) =>
    ragdoll.parts.find((part) => part.role === role && part.side === side),
  )
  return sides[0] && sides[1] ? sides[1].position.clone().sub(sides[0].position) : null
}

/** The way from its pelvis up its trunk where it stands; `null` with no trunk. */
function trunkOf(ragdoll: Ragdoll) {
  for (const role of TRUNK) {
    const top = ragdoll.parts.find((part) => part.role === role)
    if (top) return top.position.clone().sub(ragdoll.parts[0].position)
  }
  return null
}

/** The body's frame where it stands now: its right from its left hip to its right one — its
 *  shoulders', with no legs — across the world's up, and its front the world's up across it.
 *  Lying on its side — its right standing up (`ON_SIDE`) —, its front is the way its chest faces
 *  (its trunk across its right) across the world's up, and its right that front across the up. */
function frameOf(ragdoll: Ragdoll) {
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

/** `way` across the ground, in the world, for the body as it stands. */
function wayOf(ragdoll: Ragdoll, way: RagdollWay) {
  const { right, front } = frameOf(ragdoll)
  if (way === 'front') return front
  if (way === 'back') return front.negate()
  return way === 'right' ? right : right.negate()
}

/** A param's point in the world: the one given, or its default by the body of `measures`, from
 *  the point under its pelvis a leg down. */
function pointOf(ragdoll: Ragdoll, measures: RagdollMeasures, value: XYZLike | RagdollBodyPoint) {
  if ('x' in value) return value
  const { up, right, front } = frameOf(ragdoll)
  const { height, leg } = measures
  const soles = ragdoll.parts[0].position.clone().addScaledVector(up, -leg)
  return soles
    .addScaledVector(right, value.right * height)
    .addScaledVector(up, value.up * height)
    .addScaledVector(front, value.front * height)
}

/** The push of `speed` legs (`measures.leg`) a second along `way`, N·s in the world. */
function pushOf(ragdoll: Ragdoll, measures: RagdollMeasures, way: RagdollWay, speed: number) {
  const mass = ragdoll.asset.parts.reduce((sum, part) => sum + part.mass, 0)
  return wayOf(ragdoll, way).multiplyScalar(speed * measures.leg * mass)
}

/** Earth's gravity, m/s²: what a tip is sized for. */
const GRAVITY = 9.81

/** The push along `toward` that carries `ragdoll`'s capture point — its centre of mass plus its
 *  velocity over √(g / h), h that centre's height over its soles' lowest point — `past` legs
 *  beyond its soles' front (its feet, else its shins' ends), N·s in the world: its parts as they
 *  stand, at its root's scale, weighed by their masses as the module evens them
 *  (`evenedMasses`) — the centre the simulation carries —; a leg `measures.leg`. A `RangeError` for
 *  a body with no sole under its centre — no foot nor calf, or lying with them above it —: no
 *  capture point, and no push that is not a number reaches the simulation. */
function tipOf(
  ragdoll: RagdollHandle,
  measures: RagdollMeasures,
  toward: RagdollWay,
  past: number,
) {
  const way = wayOf(ragdoll, toward),
    scale = ragdoll._scale,
    masses = evenedMasses(ragdoll.asset)
  const sole = ragdoll.parts.some((part) => part.role === 'foot') ? 'foot' : 'calf'
  const centre = new Vector3()
  let [mass, front, low] = [0, -Infinity, Infinity]
  ragdoll.asset.parts.forEach((part, k) => {
    const { position, quaternion } = ragdoll.parts[k]
    const middle = new Vector3().fromArray(part.center).multiplyScalar(scale)
    middle.applyQuaternion(quaternion).add(position)
    centre.addScaledVector(middle, masses[k])
    mass += masses[k]
    if (part.role !== sole) return
    const line = new Vector3(0, part.halfHeight * scale, 0)
      .applyQuaternion(new Quaternion(...part.rotation))
      .applyQuaternion(quaternion)
    for (const end of [middle.clone().add(line), middle.clone().sub(line)]) {
      front = Math.max(front, end.dot(way) + part.radius * scale)
      low = Math.min(low, end.y - part.radius * scale)
    }
  })
  centre.multiplyScalar(1 / mass)
  const height = centre.y - low
  if (!(height > 0))
    throw new RangeError('A ragdoll tipped stands on no foot or calf under its centre of mass.')
  const omega = Math.sqrt(GRAVITY / height)
  const ahead = front - centre.dot(way) + past * measures.leg
  return way.multiplyScalar(mass * omega * ahead)
}

/** The part of `role` struck: on `side` where the body has two. */
function struck(ragdoll: Ragdoll, role: RagdollRole, side: number | undefined) {
  const sided = ragdoll.parts.some((part) => part.role === role && part.side !== 0)
  return ragdoll.part(role, sided ? ((side ?? 1) as -1 | 1) : undefined)
}

/** A blow on a part: its rank, where it strikes, and its push, N·s, in the world. */
interface Blow {
  readonly part: number
  readonly point: readonly number[]
  readonly push: readonly number[]
}

/** Where a push along `push` strikes `part`: its capsule's surface on the side the push comes from,
 *  in the world at the root's scale. */
function strikePoint(ragdoll: RagdollHandle, part: RagdollPartControl, push: Vector3) {
  const { center, radius } = ragdoll.asset.parts[part.index],
    scale = ragdoll._scale
  return new Vector3()
    .fromArray(center)
    .multiplyScalar(scale)
    .applyQuaternion(part.quaternion)
    .add(part.position)
    .addScaledVector(push.clone().normalize(), -radius * scale)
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
  } else throw new RangeError(`'${row.id}': no setting '${path}'.`)
}

/** A row's call, made: its blow found before (`started`). */
function call(
  ragdoll: RagdollHandle,
  method: string,
  { row, values, measures, blow }: Started,
  object: Object3D | undefined,
) {
  const at = () => pointOf(ragdoll, measures(), values.at as XYZLike | RagdollBodyPoint)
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

/** The blow of a row's `values` on a body of `measures`: on its part of `role` (`side` where the
 *  body has two), along `toward` at `speed`. */
function blowOf(ragdoll: RagdollHandle, measures: RagdollMeasures, values: Values) {
  const part = struck(ragdoll, values.role as RagdollRole, values.side as number)
  const push = pushOf(ragdoll, measures, values.toward as RagdollWay, values.speed as number)
  return blowOn(ragdoll, part, push)
}

/** What a row's act is asked with (`Ragdoll.act`), from its `values` on a body of `measures`: its
 *  weight, the number its trigger names, a way across the ground from where the body stands, a
 *  point, the part of its role — `side` where the body has two, its twin too with `twin` —, else
 *  the side it is asked of; a way of its own, or about `object`, as its trigger says. */
function askOf(
  ragdoll: RagdollHandle,
  trigger: Extract<RagdollBehaviour['trigger'], { kind: 'act' }>,
  values: Values,
  measures: () => RagdollMeasures,
  object: Object3D | undefined,
) {
  const ask: { -readonly [K in keyof RagdollActOptions]: RagdollActOptions[K] } = {
    weight: values.weight as number,
  }
  if (trigger.value) ask.value = values[trigger.value] as number
  if (trigger.random) ask.random = true
  if (trigger.object) ask.object = object
  if (values.toward) ask.toward = wayOf(ragdoll, values.toward as RagdollWay)
  if (values.at) ask.at = pointOf(ragdoll, measures(), values.at as XYZLike | RagdollBodyPoint)
  if (values.role) ask.part = struck(ragdoll, values.role as RagdollRole, values.side as number)
  else if (values.side !== undefined) ask.side = values.side as -1 | 0 | 1
  if (values.twin) ask.twin = true
  return ask
}

/** Whether a row's trigger strikes the body: a shot's, or a call to hit or shoot. */
const strikes = (trigger: RagdollBehaviour['trigger']) =>
  trigger.kind === 'shot' ||
  (trigger.kind === 'call' && (trigger.method === 'hit' || trigger.method === 'shot'))

/** The row of `id` with `given` as its params (`paramsOf`), the body's measures — read once, when
 *  the row needs them: before its make, each read measures it anew —, and the blow its trigger
 *  strikes, found on the body framed (`RagdollHandle._frame`); a `RangeError`, nothing of the
 *  ragdoll changed, for
 *  the row a joint of the world's makes — nothing of the ragdoll's starts it —, a row about an
 *  object — a weapon's, an act's — given none, or a blow, an act or a setting on a part the body
 *  lacks. */
function started(ragdoll: RagdollHandle, id: string, given: RagdollPerformParams) {
  const row = ragdollBehaviour(id),
    { trigger } = row
  if (trigger.kind === 'joint')
    throw new RangeError(
      `'${row.id}' is a joint of the world's: add one between a part and what it holds (joint.fixed(ragdoll.part('hand', 1), object)).`,
    )
  const values = paramsOf(row, given)
  if (trigger.kind === 'call' && trigger.method === 'weapon' && !given.object)
    throw new RangeError(`'${row.id}': give the object its hand holds (object).`)
  if (trigger.kind === 'act' && trigger.object && !given.object)
    throw new RangeError(`'${row.id}': give the object it is about (object).`)
  const { role } = values
  if (trigger.kind === 'setting' && role && !ragdoll.parts.some((part) => part.role === role))
    throw new RangeError(`'${row.id}': the body has no part of role '${String(role)}'.`)
  ragdoll._frame()
  let read: RagdollMeasures | null = null
  const measures = () => (read ??= ragdoll.measures)
  const blow = strikes(trigger) ? blowOf(ragdoll, measures(), values) : null
  const ask =
    trigger.kind === 'act' ? askOf(ragdoll, trigger, values, measures, given.object) : null
  return { row, trigger, values, measures, blow, ask }
}
type Started = ReturnType<typeof started>

/** Starts a row by its trigger, all it needs found before (`started`). */
function start(ragdoll: RagdollHandle, s: Started, object?: Object3D) {
  const { row, trigger, values } = s
  if (trigger.kind === 'reflex') ragdoll.reflexes = { [trigger.key]: values.weight as number }
  else if (trigger.kind === 'shot') shoot(ragdoll, trigger.key, values, s.blow!)
  else if (trigger.kind === 'call') call(ragdoll, trigger.method, s, object)
  else if (trigger.kind === 'act') ragdoll.act(trigger.act, s.ask)
  else if (trigger.kind === 'tuning')
    ragdoll.tuning = { [trigger.group]: values } as RagdollTuningPatch
  else set(ragdoll, row, trigger.path, values)
}

/** Starts the behaviour `id` on `ragdoll` by its trigger (`Ragdoll.perform`). */
export function performBehaviour(
  ragdoll: RagdollHandle,
  id: string,
  given: RagdollPerformParams = {},
) {
  start(ragdoll, started(ragdoll, id, given), given.object)
}

/** The blows a row's showing gives the body once it is started: a hit on its part of `role`, or a
 *  shove — a tip's sized to its build (`tipOf`) — shared by its trunk's parts. */
function stimulusBlows(
  ragdoll: RagdollHandle,
  measures: () => RagdollMeasures,
  stimulus: RagdollStimulus,
): Blow[] {
  if (stimulus.kind === 'none') return []
  const push =
    stimulus.kind === 'tip'
      ? tipOf(ragdoll, measures(), stimulus.toward, stimulus.past)
      : pushOf(ragdoll, measures(), stimulus.toward, stimulus.speed)
  if (stimulus.kind === 'hit')
    return [blowOn(ragdoll, struck(ragdoll, stimulus.role, stimulus.side), push)]
  const trunk = (['pelvis', 'spine', 'chest'] as const).flatMap((role) =>
    ragdoll.parts.filter((part) => part.role === role),
  )
  push.multiplyScalar(1 / trunk.length)
  return trunk.map((part) => blowOn(ragdoll, part, push))
}

/** `stimulus` as a page gave it: one of `RAGDOLL_STIMULI`, its way one of `RAGDOLL_WAYS`, its
 *  number finite and not below 0, its role one of `RAGDOLL_ROLES`; else a `RangeError`. */
function checkedStimulus(stimulus: RagdollStimulus) {
  const { kind } = stimulus
  if (!RAGDOLL_STIMULI.includes(kind))
    throw new RangeError(
      `A ragdoll is shown by ${RAGDOLL_STIMULI.join(', ')}, not '${String(kind)}'.`,
    )
  if (kind === 'none') return stimulus
  const amount = kind === 'tip' ? stimulus.past : stimulus.speed
  if (!RAGDOLL_WAYS.includes(stimulus.toward) || !(Number.isFinite(amount) && amount >= 0))
    throw new RangeError(
      `A ragdoll's '${kind}' goes one of ${RAGDOLL_WAYS.join(', ')}, by 0 or more.`,
    )
  if (kind === 'hit' && !RAGDOLL_ROLES.includes(stimulus.role))
    throw new RangeError(`A ragdoll's hit is on a part of ${RAGDOLL_ROLES.join(', ')}.`)
  return stimulus
}

/** Shows the behaviour `id` on `ragdoll` (`Ragdoll.show`): the reflexes its row sets, its trigger,
 *  then what is done to the body — its row's stimulus, or the one given in its place —, all of it
 *  found before anything changes. */
export function showBehaviour(
  ragdoll: RagdollHandle,
  id: string,
  given: RagdollPerformParams = {},
  stimulus?: RagdollStimulus,
) {
  const row = started(ragdoll, id, given),
    blows = stimulusBlows(
      ragdoll,
      row.measures,
      stimulus ? checkedStimulus(stimulus) : row.row.stimulus,
    )
  ragdoll.reflexes = row.row.reflexes
  start(ragdoll, row, given.object)
  for (const blow of blows) strike(ragdoll, blow, null)
}
