import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { GROUND, GROUND_WORDS } from '../../../physics/body/engine.ts'
import { groundMesh, readGroundMatter, type GroundNamer } from '../../../physics/ground/engine.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import type { Object3D } from '../../../world/object/object3d.ts'
import { TYRE_SHARE, TYRE_SHARE_WORDS, writeRestLoad, writeTyreShares } from './tyreLaw.ts'
import type { VehicleMarks } from './vehicleMarksRead.ts'

/**
 * A VEHICLE'S WHEELS ON THEIR GROUND after a step, read once for its tyre marks and its sounds
 * (`readWheelGrounds`): each wheel's ground words (`GROUND`: the body it touches, the terrain rank
 * under it, the shares of rubber and print it keeps, `readGroundMatter`), whether that body moves,
 * whether the wheel stands on the ground, and the tyre's law there (`writeTyreShares`: its slide's
 * step, its load's share, the rubber it lays). The body is named where it changes (`groundMesh`,
 * `host.moves`) — an id handed into a call is boxed past the small integers —, the rank and the
 * matter read at each step, so a page's write of a share is read from the next. Off the ground a
 * wheel holds no mesh — a ground the page takes out meanwhile is let go — and every share is 0, but
 * it keeps its body's id and whether that body moves: landing on the body it left, it names its
 * mesh again alone, the host asked nothing else. Nothing allocated past a vehicle's first read but
 * that naming at a landing, which boxes an id past the small integers (a slot's generation past
 * 63, `physics/layout.ts`). Its removal lets them go (`dropWheelGrounds`).
 */

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`, `GroundNamer`)
 *  and says whether it moves (`Vehicle._host.moves`). */
type BodyNamer = (NonNullable<GroundNamer> & { moves(id: number): boolean }) | null

/** What a vehicle's grounds are read for: its wheels and the host that names its bodies, none once
 *  the physics let it go. */
export interface GroundOwner {
  readonly wheels: readonly Object3D[]
  readonly _host: BodyNamer
}

/** Where a wheel's tyre's shares begin in its words (`TYRE_SHARE`). */
const SHARES = GROUND_WORDS + 2

/** A wheel's words in its vehicle's grounds (`VehicleGrounds.state`): its ground's (`GROUND`), then
 *  whether its body moves, whether it stands on the ground, and the tyre's law's slide step, load
 *  share and rubber, as the law writes them (`TYRE_SHARE`). */
export const WHEEL_GROUND = {
  ...GROUND,
  moving: GROUND_WORDS,
  on: GROUND_WORDS + 1,
  slide: SHARES + TYRE_SHARE.slide,
  load: SHARES + TYRE_SHARE.load,
  rubber: SHARES + TYRE_SHARE.rubber,
} as const
/** Words of a wheel's ground (`WHEEL_GROUND`). */
export const WHEEL_GROUND_WORDS = SHARES + TYRE_SHARE_WORDS

/** A vehicle's wheels' grounds: their words (`WHEEL_GROUND`), their meshes (`null` for none), the
 *  tyre words they were last read from (`WHEEL_TYRE_WORDS` a wheel: all a read depends on but the
 *  matter the page writes), and whether its tyre marks read them since its sounds last heard them
 *  (`heardWheelGrounds`). */
interface VehicleGrounds {
  readonly state: Float64Array
  readonly meshes: (Object3D | null)[]
  readonly read: Uint32Array
  fresh: boolean
}

const byOwner = new WeakMap<GroundOwner, VehicleGrounds>()

/** `owner`'s grounds, made at its first read and again where its wheels' count changed: no body
 *  touched yet, each wheel's named at its first step on the ground. */
export function groundsOf(owner: GroundOwner): VehicleGrounds {
  const count = owner.wheels.length
  let grounds = byOwner.get(owner)
  if (grounds?.meshes.length === count) return grounds
  const state = new Float64Array(count * WHEEL_GROUND_WORDS)
  for (let at = 0; at < state.length; at += WHEEL_GROUND_WORDS) state[at + GROUND.body] = -1
  const read = new Uint32Array(count * WHEEL_TYRE_WORDS)
  grounds = { state, meshes: owner.wheels.map(() => null), read, fresh: false }
  byOwner.set(owner, grounds)
  return grounds
}

/** `owner` taken out of the simulation for good (`dropVehicleMarks`): its grounds let go, the
 *  meshes its wheels last touched with them, so made again — in another world, or a physics opened
 *  again, where the same engine id names another body — a wheel reads its ground anew. */
export function dropWheelGrounds(owner: GroundOwner) {
  byOwner.delete(owner)
}

/** `owner`'s grounds let be read anew by its sounds (`heardWheelGrounds`), where its marks read
 *  none of its step: nothing made for a vehicle whose grounds were never read. */
export function staleWheelGrounds(owner: GroundOwner) {
  const grounds = byOwner.get(owner)
  if (grounds) grounds.fresh = false
}

/**
 * `owner`'s grounds read from a step's words (`words`, `floats` the same words) whose tyres begin at
 * `first` (`WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS` a wheel), by the tyre's law of its `marks`
 * (`writeRestLoad` once, then `writeTyreShares` a wheel on the ground).
 */
export const readWheelGrounds = (
  owner: GroundOwner,
  marks: VehicleMarks,
  words: Uint32Array,
  floats: Float32Array,
  first: number,
) => readInto(groundsOf(owner), owner, marks, words, floats, first)

/** `readWheelGrounds` into `grounds`, `owner`'s already found. */
function readInto(
  grounds: VehicleGrounds,
  owner: GroundOwner,
  marks: VehicleMarks,
  words: Uint32Array,
  floats: Float32Array,
  first: number,
) {
  const { state, meshes } = grounds,
    host = owner._host,
    count = owner.wheels.length
  writeRestLoad(marks, count, floats, first)
  for (let w = 0; w < count; w++) {
    const t = first + w * WHEEL_TYRE_WORDS,
      at = w * WHEEL_GROUND_WORDS
    if (floats[t + WHEEL_TYRE_AT.onGround] !== 1) {
      const left = state[at + GROUND.body],
        moving = state[at + WHEEL_GROUND.moving]
      state.fill(0, at, at + WHEEL_GROUND_WORDS)
      state[at + GROUND.body] = left
      state[at + WHEEL_GROUND.moving] = moving
      meshes[w] = null
      continue
    }
    const body = words[t + WHEEL_TYRE_AT.contactBody]
    if (body !== state[at + GROUND.body]) {
      state[at + GROUND.body] = body
      state[at + WHEEL_GROUND.moving] = body !== NO_INDEX && host?.moves(body) ? 1 : 0
      meshes[w] = groundMesh(host, body)
    } else if (!state[at + WHEEL_GROUND.on] && meshes[w] === null) {
      // Landed on the body it left: its mesh as the host names it now, none where it is gone.
      meshes[w] = groundMesh(host, body)
    }
    const rank = floats[t + WHEEL_TYRE_AT.groundMaterial]
    state[at + GROUND.rank] = rank >= 0 ? Math.round(rank) : -1
    state[at + WHEEL_GROUND.on] = 1
    readGroundMatter(meshes[w], state, at)
    writeTyreShares(marks, floats, t, state, at, at + SHARES)
  }
  const { read } = grounds
  for (let k = 0; k < read.length; k++) read[k] = words[first + k]
  return grounds
}

/** Whether `grounds` were last read from the tyre words of `words` from `first`. */
function readFrom(grounds: VehicleGrounds, words: Uint32Array, first: number) {
  const { read } = grounds
  for (let k = 0; k < read.length; k++) if (read[k] !== words[first + k]) return false
  return true
}

/**
 * `owner`'s grounds for its sounds, from its newest record (`words`, `floats`, `first` as
 * `readWheelGrounds` reads them): those its tyre marks read since its sounds last heard them, where
 * they read the same tyre words — the page lays a tick's marks before it reads its newest records
 * (`physics/step/stepReads.ts`), and a vehicle's newest record is its last step's unless a run of
 * no step rewrote it after (commands run while paused, or before a query: `rewriteRecord`), heard
 * then as it stands —, else read now. Either way heard: the next are read again unless the marks
 * read them first.
 */
export function heardWheelGrounds(
  owner: GroundOwner,
  marks: VehicleMarks,
  words: Uint32Array,
  floats: Float32Array,
  first: number,
) {
  const grounds = groundsOf(owner)
  if (!grounds.fresh || !readFrom(grounds, words, first))
    readInto(grounds, owner, marks, words, floats, first)
  grounds.fresh = false
  return grounds
}
