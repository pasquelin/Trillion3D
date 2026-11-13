/**
 * What a ragdoll is asked to do beyond its reflexes (`Ragdoll.act`, `RAGDOLL_ACTS`): kept on the
 * ragdoll, each ask checked as it is made, and written to the module (`ragdollLayout.ts`
 * RAGDOLL_ACT) by the next frame of its made ragdoll, after its drive — its own number in metres
 * for its body. Made again, the acts it holds are written anew; one over by itself is written
 * once, and forgotten by a remake. An act about an object names its body by its engine id — the
 * module carries its point with that body —: about where the object stands while it has no
 * simulated body, written again as the object moves, and when its body is made again; one about
 * that body itself (`'object'`, `'ragdoll'` among its takes: what it holds, pushes, rides or is
 * strapped to) waits for it, as a grab does. An act held, asked again as it stands, changes
 * nothing: a page calls it each frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { isJointPart, type JointEnd } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACT_READS,
  RAGDOLL_ACTS,
  type RagdollActName,
  type RagdollActSpec,
  type RagdollActTake,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
import { writeRagdollAct } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  RAGDOLL_ACT,
  RAGDOLL_ACT_FLAG,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_ACT_WEIGHT, within } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import {
  tuningScale,
  type RagdollMeasures,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { endPoseOf } from '../joints/jointFrames.ts'
import { toLocal } from './ragdollReach.ts'
import { finiteXyz } from './ragdollStrikes.ts'
import type { RagdollActOptions } from './ragdollTypes.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The acts that keep a body off its feet while they are held, by number: it does not get up under
 *  them — seated against its wall, crawling, carried and set down, riding in its seat or thrown
 *  out of it, strapped to what bears it. */
const DOWN = Int32Array.from(
  [
    'curl',
    'spasm',
    'giveWay',
    'weightless',
    'wallSlide',
    'crawl',
    'carried',
    'ride',
    'belt',
  ] as const satisfies readonly RagdollActName[],
  (name) => RAGDOLL_ACT[name],
)
/** The takes an act cannot do without, first among its takes; of them, those about an object's
 *  body. */
const REQUIRED: ReadonlySet<RagdollActTake> = new Set(['way', 'point', 'push', 'object', 'ragdoll'])
const BODIES: ReadonlySet<RagdollActTake> = new Set(['object', 'ragdoll'])
/** What each act takes, by number: the options it reads (`RAGDOLL_ACT_READS`); whether it cannot
 *  do without a way, a point or an object, and an object above all; whether it is about another
 *  ragdoll's part; and whether it is about its object's body, which it waits for. */
const TAKES = RAGDOLL_ACT_NAMES.map((name) => {
  const { takes, value } = RAGDOLL_ACTS[name] as RagdollActSpec
  const keys = new Set<string>(['weight', ...(value ? ['value'] : [])])
  for (const take of takes) for (const key of RAGDOLL_ACT_READS[take]) keys.add(key)
  return {
    keys,
    required: REQUIRED.has(takes[0]),
    object: BODIES.has(takes[0]),
    other: takes.includes('ragdoll'),
    bound: takes.some((take) => BODIES.has(take)),
  }
})

/** An act as asked: whether it is on, its flags but `on`, the object it is about — a node, or
 *  another ragdoll's part —, the rank of the part it is on, its way or point — in its object's
 *  frame —, its weight and its own number, in its unit; the body last written for its object (-1:
 *  not simulated then) and, for one not simulated, its point in the world as written; and whether a
 *  write is owed. */
interface Asked {
  on: boolean
  flags: number
  object: JointEnd | null
  part: number
  readonly at: Float64Array
  weight: number
  value: number
  body: number
  readonly wrote: Float64Array
  owed: boolean
}
const createAsked = (): Asked => ({
  on: false,
  flags: 0,
  object: null,
  part: NO_INDEX,
  at: new Float64Array(3),
  weight: 0,
  value: 0,
  body: NO_INDEX,
  wrote: new Float64Array(3),
  owed: false,
})

/** Scratch: what an ask reads before any of it is kept, and a point in the world. */
const read = frameRecord(createAsked()),
  world = new Float64Array(3)
/** What a write names, filled in place: a write makes nothing. */
const named = { kind: 0, flags: 0, body: NO_INDEX, part: NO_INDEX }

/** Refuses an option of `options` the act `name` does not take (`TAKES`). */
function refuseUntaken(name: RagdollActName, options: RagdollActOptions) {
  const { keys } = TAKES[RAGDOLL_ACT[name]]
  for (const key in options)
    if (Object.hasOwn(options, key) && !keys.has(key))
      throw new RangeError(`A ragdoll's act '${name}' takes no '${key}'.`)
}

/** The flags of `side`: -1 the left, 1 the right, 0 — or none — both; a `RangeError` for another. */
function sideFlags(name: RagdollActName, side: number | undefined) {
  if (side === undefined || side === 0) return 0
  if (side === -1) return RAGDOLL_ACT_FLAG.left
  if (side === 1) return RAGDOLL_ACT_FLAG.right
  throw new RangeError(`A ragdoll's act '${name}' is on side -1, 0 or 1, not ${side}.`)
}

/** The rank of the part `part` names among `parts` — one of them, or its rank —, `NO_INDEX` for
 *  none; a `RangeError` for another's part, one made stale by an asset swapped, or a rank it lacks. */
function readPart(
  name: RagdollActName,
  part: RagdollActOptions['part'],
  parts: readonly JointEnd[],
) {
  if (part === undefined) return NO_INDEX
  const rank = typeof part === 'number' ? part : part.index
  const own = typeof part === 'number' || parts[rank] === part
  if (!(Number.isInteger(rank) && rank >= 0 && rank < parts.length && own))
    throw new RangeError(`A ragdoll's act '${name}' is on one of its parts, not ${rank}.`)
  return rank
}

/** The object of `options` the act `name` is about, `null` for none; a `RangeError` for none
 *  given to an act about its object's body, or another ragdoll's part asked of one about it and
 *  given a node or a part of the body's own (`parts`). */
function readObject(name: RagdollActName, options: RagdollActOptions, parts: readonly JointEnd[]) {
  const { object, other } = TAKES[RAGDOLL_ACT[name]]
  const about = options.object ?? null
  if (object && !about)
    throw new RangeError(`A ragdoll's act '${name}' is about an object: give it (object).`)
  if (other && about && (!isJointPart(about) || parts.includes(about)))
    throw new RangeError(`A ragdoll's act '${name}' is about another ragdoll's part.`)
  return about
}

/** Reads into `read` what the act `name` is about: a way of its own, a point — on its object, in
 *  the object's frame —, a way; a `RangeError` for a way of no length, or for none of them asked
 *  of an act that cannot do without one. */
function readAbout(name: RagdollActName, options: RagdollActOptions) {
  read.at.fill(0)
  if (options.random) read.flags |= RAGDOLL_ACT_FLAG.random
  else if (options.at || read.object) {
    read.flags |= RAGDOLL_ACT_FLAG.point
    if (options.at) read.at.set(finiteXyz(`act '${name}' point`, options.at))
    // On an object, its point in the object's frame: the module carries it with its body.
    if (options.at && read.object) toLocal(read.object, read.at)
  } else if (options.toward) {
    read.at.set(finiteXyz(`act '${name}' way`, options.toward))
    if (read.at[0] === 0 && read.at[1] === 0 && read.at[2] === 0)
      throw new RangeError(`A ragdoll's act '${name}' goes no way.`)
  } else if (TAKES[RAGDOLL_ACT[name]].required) {
    const [about] = (RAGDOLL_ACTS[name] as RagdollActSpec).takes
    throw new RangeError(
      `A ragdoll's act '${name}' takes ${RAGDOLL_ACT_READS[about].join(', or ')}.`,
    )
  }
}

/** Reads `options` for the act `name` into `read`, a body of `parts`: each option one the act
 *  takes, in its bounds — its side one of the three, its part one of the body's —, and what it
 *  cannot do without given — else a `RangeError`. A value checked makes no string. */
function readAsk(name: RagdollActName, options: RagdollActOptions, parts: readonly JointEnd[]) {
  const { value } = RAGDOLL_ACTS[name] as RagdollActSpec
  refuseUntaken(name, options)
  const weight = options.weight ?? RAGDOLL_ACT_WEIGHT.default
  read.weight = within(RAGDOLL_ACT_WEIGHT, weight, name, "act '", "' weight")
  read.value = value ? within(value, options.value ?? value.default, name, "act '", "' value") : 0
  read.flags = sideFlags(name, options.side) | (options.twin ? RAGDOLL_ACT_FLAG.twin : 0)
  read.part = readPart(name, options.part, parts)
  read.object = readObject(name, options, parts)
  readAbout(name, options)
}

/** Whether `a` asks what `b` does. */
const sameAsk = (a: Asked, b: Asked) =>
  a.flags === b.flags &&
  a.object === b.object &&
  a.part === b.part &&
  a.at[0] === b.at[0] &&
  a.at[1] === b.at[1] &&
  a.at[2] === b.at[2] &&
  a.weight === b.weight &&
  a.value === b.value

/** The acts of one ragdoll, `asked` told of each change. */
export class ActControl {
  /** Each act asked, by its number (`RAGDOLL_ACT`): made the first time it is. */
  readonly #acts: (Asked | undefined)[] = []
  /** The writes owed, and the acts on about an object: with neither, a frame reads nothing. */
  #owed = 0
  #objects = 0
  readonly #asked: () => void
  constructor(asked: () => void) {
    this.#asked = asked
  }
  /** Whether an act held keeps the body off its feet (`DOWN`): it does not get up under it. */
  get down() {
    for (let i = 0; i < DOWN.length; i++) if (this.#acts[DOWN[i]]?.on) return true
    return false
  }
  /** Whether the act `name` is held. */
  acting(name: RagdollActName) {
    return this.#acts[this.#kind(name)]?.on === true
  }
  #kind(name: RagdollActName) {
    if (!Object.hasOwn(RAGDOLL_ACTS, name))
      throw new RangeError(`A ragdoll has no act '${String(name)}'.`)
    return RAGDOLL_ACT[name]
  }
  /** Asks the act `name` of a body of `parts` as `options` say, or lets go of it (`null`). */
  act(name: RagdollActName, options: RagdollActOptions | null, parts: readonly JointEnd[]) {
    const kind = this.#kind(name),
      act = (this.#acts[kind] ??= createAsked())
    if (!options) {
      if (act.on) this.#keep(act, null)
      return
    }
    readAsk(name, options, parts)
    // Held and asked again as it stands: nothing to write.
    if (act.on && RAGDOLL_ACTS[name].lasts === 'held' && sameAsk(act, read)) return
    this.#keep(act, read)
  }
  /** `act` asked as `ask` says, or let go of (`null`): its write owed. */
  #keep(act: Asked, ask: Asked | null) {
    if (act.on && act.object) this.#objects--
    act.on = ask !== null
    if (ask) {
      act.flags = ask.flags
      act.object = ask.object
      act.part = ask.part
      act.at.set(ask.at)
      act.weight = ask.weight
      act.value = ask.value
      if (act.object) this.#objects++
    }
    if (!act.owed) this.#owed++
    act.owed = true
    this.#asked()
  }
  /** Its ragdoll is made — again too —: the acts it holds are written anew by the next frame, one
   *  over by itself is not. */
  remade() {
    this.#owed = 0
    for (let kind = 0; kind < this.#acts.length; kind++) {
      const act = this.#acts[kind]
      if (!act) continue
      act.owed = act.on
      if (act.on) this.#owed++
    }
  }
  /** Writes what is owed for the made ragdoll `id` of `measures`, an object named by its body's
   *  engine id (`idOf`): each act asked or let go of since, and each held about an object whose
   *  body is no longer the one written, or that, with no simulated body, has moved since. */
  write(
    writer: CommandWriter,
    id: number,
    measures: RagdollMeasures,
    idOf: (o: Object3D) => number,
  ) {
    if (!this.#owed && !this.#objects) return
    for (let kind = 0; kind < this.#acts.length; kind++) {
      const act = this.#acts[kind]
      if (act) this.#write(writer, id, measures, idOf, kind, act)
    }
  }
  /** Writes `act`, of number `kind`, when its point or way is to be written (`#atOf`). */
  #write(
    writer: CommandWriter,
    id: number,
    measures: RagdollMeasures,
    idOf: (o: Object3D) => number,
    kind: number,
    act: Asked,
  ) {
    // Another ragdoll's part names its body itself (`RagdollPartControl._engine`).
    const object = act.on ? act.object : null
    const body = !object ? NO_INDEX : isJointPart(object) ? object._engine : idOf(object)
    const at = this.#atOf(act, kind, body)
    if (!at) return
    const spec = RAGDOLL_ACTS[RAGDOLL_ACT_NAMES[kind]] as RagdollActSpec
    named.kind = kind
    named.flags = act.flags | (act.on ? RAGDOLL_ACT_FLAG.on : 0)
    // No body simulated (-1) is `NO_INDEX` as the command's word holds it.
    named.body = body
    named.part = act.part
    const scale = spec.value ? tuningScale(spec.value.unit, measures) : 1
    writeRagdollAct(writer, id, named, at, act.weight, act.value * scale)
    act.body = body
    this.#written(act, spec)
  }
  /** The point or way `act`, of number `kind`, writes about `body`, or `null` when nothing is to be
   *  written: not owed, and its object's body the one written; or about its object's body
   *  (`TAKES.bound`), not simulated yet — owed, it waits for it. With no body simulated (-1), about
   *  where its object holds its point now, which no body carries for the module: written again when
   *  the object has moved. */
  #atOf(act: Asked, kind: number, body: number): ArrayLike<number> | null {
    if (body !== -1) return act.owed || (act.on && act.object && body !== act.body) ? act.at : null
    if (TAKES[kind].bound) return null
    const { position, quaternion } = endPoseOf(act.object!)
    rotateByQuaternion(world, quaternion, act.at[0], act.at[1], act.at[2])
    for (let i = 0; i < 3; i++) world[i] += position[i]
    if (!act.owed && act.body === -1 && sameRange(act.wrote, world, 3)) return null
    act.wrote.set(world)
    return world
  }
  /** `act` written, owed no more; over by itself, it is held no more: asked again, it starts
   *  anew. */
  #written(act: Asked, spec: RagdollActSpec) {
    if (act.owed) this.#owed--
    act.owed = false
    if (!act.on || spec.lasts !== 'once') return
    if (act.object) this.#objects--
    act.on = false
  }
}
