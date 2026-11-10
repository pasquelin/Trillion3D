/**
 * The ragdoll a page holds (`Ragdoll`, `ragdollTypes.ts`): what it asks — its mode, strengths,
 * blends, a recovery, a hit — and what the simulation told it — its parts' frames, fallen,
 * settled, demoted. The world's physics session reads what it asks each frame and makes it in the
 * module (`ragdollSession.ts`); every live ragdoll is listed in `liveRagdolls` for it to find.
 */
import type { CollisionOptions } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  boundedControl,
  checkRagdollAsset,
  RAGDOLL_CONTROLS,
  RAGDOLL_EVENTS,
  RAGDOLL_MODES,
  type RagdollMode,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ReflexControl } from './ragdollReflexes.ts'
import type {
  Ragdoll,
  RagdollEvent,
  RagdollGetUpClips,
  RagdollPartControl,
  RagdollReflexes,
} from './ragdollTypes.ts'

/** Every ragdoll made and not disposed: what each physics session makes of those in its scene. */
export const liveRagdolls = new Set<RagdollHandle>()

/** What the session that made a ragdoll answers its calls with. */
export interface RagdollSessionLink {
  /** Asks the world for a frame: what the ragdoll asks is sent at the next. */
  invalidate(): void
  /** Pushes part `k` by `impulse` at `point` (world). */
  hit(k: number, point: XYZLike, impulse: XYZLike): void
}

/** A part as the page holds it: its asks are its ragdoll's, read by index. */
class PartControl implements RagdollPartControl {
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly bone: number
  readonly role: RagdollRole
  readonly side: -1 | 0 | 1
  private readonly owner: RagdollHandle
  readonly index: number
  constructor(owner: RagdollHandle, index: number, part: RagdollPart) {
    this.owner = owner
    this.index = index
    ;[this.bone, this.role, this.side] = [part.bone, part.role, part.side]
  }
  get strength() {
    return this.owner._strengths[this.index]
  }
  set strength(value: number) {
    this.owner._strengths[this.index] = boundedControl('partStrength', value)
    this.owner._asked()
  }
  get blend() {
    return this.owner._blends[this.index]
  }
  set blend(value: number) {
    this.owner._blends[this.index] = boundedControl('blend', value)
    this.owner._asked()
  }
}

/** The capsule of `part` (frame `at`, in the world, at `scale`): the distance from `point` to its
 *  surface, negative inside. */
function capsuleDistance(part: RagdollPart, at: PartControl, scale: number, point: XYZLike) {
  const centre = new Vector3(...part.center).multiplyScalar(scale)
  const axis = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...part.rotation))
  centre.applyQuaternion(at.quaternion).add(at.position)
  axis.applyQuaternion(at.quaternion)
  const offset = new Vector3(point.x, point.y, point.z).sub(centre)
  const half = part.halfHeight * scale,
    along = clampLowWins(offset.dot(axis), -half, half)
  return offset.sub(axis.multiplyScalar(along)).length() - part.radius * scale
}

/** The status bits of a body at rest: asleep, or at rest after its fall (its reflexes'). */
const RESTING = RAGDOLL_STATUS.asleep | RAGDOLL_STATUS.rested
/** The status bits whose rise is told, and the event each tells. */
const TOLD: readonly (readonly [number, RagdollEvent])[] = [
  [RAGDOLL_STATUS.stumbling, 'stumbled'],
  [RAGDOLL_STATUS.lost, 'lostBalance'],
  [RAGDOLL_STATUS.fallen, 'fallen'],
  [RAGDOLL_STATUS.braced, 'braced'],
]

/** Whether `model`'s skeleton has a bone of a rank. */
function hasBoneOf(model: LoadedModel) {
  const ranks = new Set(model.skeleton.bones.map(({ index }) => index))
  return (rank: number) => ranks.has(rank)
}

/** A model's ragdoll (`Ragdoll`). */
export class RagdollHandle implements Ragdoll {
  readonly parts: readonly PartControl[]
  #asset: RagdollAsset
  #mode: RagdollMode = 'animated'
  #strength: number = RAGDOLL_CONTROLS.strength.default
  #hold: number = RAGDOLL_CONTROLS.hold.default
  readonly #reflexes = new ReflexControl(() => this._asked())
  readonly #events = new Map(RAGDOLL_EVENTS.map((event) => [event, createListeners()]))
  getUpClips: RagdollGetUpClips | null = null
  /** Each part's strength and blend. */
  readonly _strengths: Float32Array
  readonly _blends: Float32Array
  /** Counts what it asks: the drive (mode, strengths, blends, hold), and the asset. */
  _asks = 0
  _remakes = 0
  /** A recovery asked and not yet begun: its seconds. */
  _recover: number | null = null
  _disposed = false
  /** The session that made it, the model's world scale it was made at, the status the simulation
   *  last told (`RAGDOLL_STATUS`), and whether the level of detail let it go. */
  _session: RagdollSessionLink | null = null
  _scale = 1
  _status = 0
  _demoted = false
  /** Whether its parts' frames (`parts`) are its simulated bodies': a ragdoll made again
   *  (`setPart`, or after its module lost it) starts where they stand. */
  _shown = false

  readonly model: LoadedModel
  /** What its parts are to the other bodies (`RagdollOptions.collision`). */
  readonly collision: CollisionOptions
  constructor(model: LoadedModel, asset: RagdollAsset, collision: CollisionOptions) {
    this.model = model
    this.collision = collision
    checkRagdollAsset(asset, hasBoneOf(model))
    this.#asset = Object.freeze({ parts: Object.freeze([...asset.parts]) })
    const count = asset.parts.length
    this._strengths = new Float32Array(count).fill(RAGDOLL_CONTROLS.partStrength.default)
    this._blends = new Float32Array(count).fill(RAGDOLL_CONTROLS.blend.default)
    this.parts = asset.parts.map((part, index) => new PartControl(this, index, part))
    liveRagdolls.add(this)
    this._remade()
  }
  get asset() {
    return this.#asset
  }
  get mode() {
    return this.#mode
  }
  set mode(mode: RagdollMode) {
    if (!RAGDOLL_MODES.includes(mode))
      throw new RangeError(`A ragdoll's mode is one of ${RAGDOLL_MODES.join(', ')}, not ${mode}.`)
    this.#mode = mode
    this._recover = null
    this._asked()
  }
  get strength() {
    return this.#strength
  }
  set strength(value: number) {
    this.#strength = boundedControl('strength', value)
    this._asked()
  }
  get hold() {
    return this.#hold
  }
  set hold(value: number) {
    this.#hold = boundedControl('hold', value)
    this._asked()
  }
  get reflexes(): ReflexControl {
    return this.#reflexes
  }
  set reflexes(values: Partial<RagdollReflexes>) {
    this.#reflexes.assign(values)
  }
  get fallen() {
    return (this._status & RAGDOLL_STATUS.fallen) !== 0
  }
  get settled() {
    return (this._status & RESTING) !== 0
  }
  get demoted() {
    return this._demoted
  }
  part(which: number | RagdollRole, side?: -1 | 0 | 1): RagdollPartControl {
    const found =
      typeof which === 'number'
        ? this.parts[which]
        : this.parts.find((p) => p.role === which && (side === undefined || p.side === side))
    if (!found)
      throw new RangeError(
        `A ragdoll has no part ${which}${side === undefined ? '' : ` on side ${side}`}.`,
      )
    return found
  }
  below(part: number | RagdollPartControl, includeSelf = true) {
    const top = typeof part === 'number' ? part : part.index
    const under = new Set([top])
    this.#asset.parts.forEach((p, k) => p.parent >= 0 && under.has(p.parent) && under.add(k))
    return this.parts.filter(({ index }) => under.has(index) && (includeSelf || index !== top))
  }
  hit(point: XYZLike, impulse: XYZLike): RagdollPartControl {
    let nearest = this.parts[0],
      best = Infinity
    this.#asset.parts.forEach((part, k) => {
      const distance = capsuleDistance(part, this.parts[k], this._scale, point)
      if (distance < best) [nearest, best] = [this.parts[k], distance]
    })
    this._session?.hit(nearest.index, point, impulse)
    return nearest
  }
  fall() {
    this.mode = 'limp'
  }
  recover(seconds: number = RAGDOLL_CONTROLS.recover.default) {
    const time = boundedControl('recover', seconds)
    this.mode = 'animated'
    this._recover = time
  }
  on(event: RagdollEvent, listener: () => void) {
    const heard = this.#events.get(event)
    if (!heard) throw new RangeError(`A ragdoll tells ${RAGDOLL_EVENTS.join(', ')}, not ${event}.`)
    return heard.subscribe(listener)
  }
  setPart(index: number, part: Partial<RagdollPart>) {
    if (!this.#asset.parts[index]) throw new RangeError(`A ragdoll has no part ${index}.`)
    const parts = this.#asset.parts.map((p, k) => (k === index ? { ...p, ...part } : p))
    checkRagdollAsset({ parts }, hasBoneOf(this.model))
    this.#asset = Object.freeze({ parts: Object.freeze(parts) })
    this._remade()
  }
  dispose() {
    if (this._disposed) return
    this._disposed = true
    liveRagdolls.delete(this)
    this._remade()
  }
  /** What it asks changed: sent at the next frame. */
  _asked() {
    this._asks++
    this._session?.invalidate()
  }
  /** What it is made of, or whether it is, changed: its world's physics makes it again. */
  _remade() {
    this._remakes++
    this.model._link?.collision?.(this.model)
  }
  /** The simulation told `status`: the events of the bits that rose are told, in the order a fall
   *  goes; settled once, asleep or at rest. */
  _told(status: number) {
    const was = this._status,
      rose = status & ~was
    this._status = status
    for (let i = 0; i < TOLD.length; i++) if (rose & TOLD[i][0]) this._emit(TOLD[i][1])
    if (status & RESTING && !(was & RESTING) && this.#mode !== 'animated') this._emit('settled')
  }
  /** Tells `event`. */
  _emit(event: RagdollEvent) {
    this.#events.get(event)!.emit()
  }
}
