/**
 * What a ragdoll is asked to do beyond its reflexes (`Ragdoll.act`, `RAGDOLL_ACTS`): kept on the
 * ragdoll, each ask checked as it is made, and written to the module (`ragdollLayout.ts`
 * RAGDOLL_ACT) by the next frame of its made ragdoll, after its drive — its own number in metres
 * for its body. Made again, the acts it holds are written anew; one over by itself is written
 * once, and forgotten by a remake. An act about an object names its body by its engine id — the
 * module carries its point with that body —: about where the object stands while it has no
 * simulated body, written again as the object moves, and when its body is made again. An act
 * held, asked again as it stands, changes nothing: a page calls it each frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  RAGDOLL_ACT_NAMES,
  RAGDOLL_ACTS,
  type RagdollActName,
  type RagdollActSpec,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
import { writeRagdollAct } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  RAGDOLL_ACT,
  RAGDOLL_ACT_FLAG,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  tuningScale,
  type RagdollMeasures,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { same, toLocal } from './ragdollReach.ts'
import { finiteXyz } from './ragdollStrikes.ts'
import type { RagdollActOptions } from './ragdollTypes.ts'

/** The acts that keep a body off its feet while they are held: it does not get up under them. */
const DOWN: readonly RagdollActName[] = ['curl', 'spasm', 'giveWay', 'weightless']
/** What each take reads of an act's options. */
const READS = {
  way: ['toward', 'at', 'object', 'random'],
  point: ['at', 'object'],
  push: ['toward', 'at', 'object'],
  up: ['toward', 'at', 'object'],
  part: ['part'],
  twin: ['twin'],
  side: ['side'],
} as const

/** An act as asked: whether it is on, its flags but `on`, the object it is about, the rank of the
 *  part it is on, its way or point — in its object's frame —, its weight and its own number, in
 *  its unit; the body last written for its object (-1: not simulated then) and, for one not
 *  simulated, its point in the world as written; and whether a write is owed. */
interface Asked {
  on: boolean
  flags: number
  object: Object3D | null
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

/** A number of `what` from `minimum` to `maximum`; a `RangeError` for another. */
function bounded(what: string, value: number, minimum: number, maximum: number) {
  if (!(value >= minimum && value <= maximum))
    throw new RangeError(`A ragdoll's ${what} is from ${minimum} to ${maximum}, not ${value}.`)
  return value
}

/** Scratch: what an ask reads before any of it is kept, and a point in the world. */
const read = createAsked(),
  world = new Float64Array(3)
/** What a write names, filled in place: a write makes nothing. */
const named = { kind: 0, flags: 0, body: NO_INDEX, part: NO_INDEX }

/** Reads `options` for the act `name` into `read`, a body of `parts` parts: each option one the act
 *  takes, in its bounds, and what it cannot do without given — else a `RangeError`. */
function readAsk(name: RagdollActName, options: RagdollActOptions, parts: number) {
  const spec: RagdollActSpec = RAGDOLL_ACTS[name]
  const takes = new Set<string>(['weight', ...(spec.value ? ['value'] : [])])
  for (const take of spec.takes) for (const key of READS[take]) takes.add(key)
  for (const key of Object.keys(options))
    if (!takes.has(key)) throw new RangeError(`A ragdoll's act '${name}' takes no '${key}'.`)
  read.weight = bounded(`act '${name}' weight`, options.weight ?? 1, 0, 1)
  const { value } = spec
  read.value = value
    ? bounded(`act '${name}' value`, options.value ?? value.default, value.minimum, value.maximum)
    : 0
  read.flags = options.side === -1 ? RAGDOLL_ACT_FLAG.left : 0
  if (options.side === 1) read.flags = RAGDOLL_ACT_FLAG.right
  read.part = NO_INDEX
  if (options.part !== undefined) {
    const rank = typeof options.part === 'number' ? options.part : options.part.index
    if (!(Number.isInteger(rank) && rank >= 0 && rank < parts))
      throw new RangeError(`A ragdoll's act '${name}' is on one of its parts, not ${rank}.`)
    read.part = rank
  }
  if (options.twin) read.flags |= RAGDOLL_ACT_FLAG.twin
  read.object = options.object ?? null
  read.at.fill(0)
  const about = spec.takes[0]
  if (options.random) read.flags |= RAGDOLL_ACT_FLAG.random
  else if (options.at || read.object) {
    read.flags |= RAGDOLL_ACT_FLAG.point
    if (options.at) read.at.set(finiteXyz(`act '${name}' point`, options.at))
    // On an object, its point in the object's frame: the module carries it with its body.
    if (options.at && read.object) toLocal(read.object, read.at)
  } else if (options.toward) {
    read.at.set(finiteXyz(`act '${name}' way`, options.toward))
    if (!read.at.some((x) => x !== 0))
      throw new RangeError(`A ragdoll's act '${name}' goes no way.`)
  } else if (about === 'way' || about === 'point' || about === 'push')
    throw new RangeError(`A ragdoll's act '${name}' takes ${READS[about].join(', or ')}.`)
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
    return DOWN.some((name) => this.#acts[RAGDOLL_ACT[name]]?.on)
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
  /** Asks the act `name` of a body of `parts` parts as `options` say, or lets go of it (`null`). */
  act(name: RagdollActName, options: RagdollActOptions | null, parts: number) {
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
      if (!act) continue
      const body = act.on && act.object ? idOf(act.object) : NO_INDEX
      let at: ArrayLike<number> = act.at
      // Its object's body not simulated: about where the object holds its point now, which no
      // body carries for the module — written again when the object has moved.
      if (body === -1) {
        const { position, quaternion } = worldPoseOf(act.object!)
        rotateByQuaternion(world, quaternion, act.at[0], act.at[1], act.at[2])
        for (let i = 0; i < 3; i++) world[i] += position[i]
        at = world
        if (!act.owed && act.body === -1 && same(act.wrote, world)) continue
        act.wrote.set(world)
      } else if (!act.owed && (!act.on || !act.object || body === act.body)) continue
      const spec: RagdollActSpec = RAGDOLL_ACTS[RAGDOLL_ACT_NAMES[kind]]
      named.kind = kind
      named.flags = act.flags | (act.on ? RAGDOLL_ACT_FLAG.on : 0)
      named.body = body === -1 ? NO_INDEX : body
      named.part = act.part
      const scale = spec.value ? tuningScale(spec.value.unit, measures) : 1
      writeRagdollAct(writer, id, named, at, act.weight, act.value * scale)
      act.body = body
      if (act.owed) this.#owed--
      act.owed = false
      // Over by itself, it is held no more: asked again, it starts anew.
      if (act.on && spec.lasts === 'once') {
        if (act.object) this.#objects--
        act.on = false
      }
    }
  }
}
