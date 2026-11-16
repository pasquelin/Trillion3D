import {
  dotQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { POSITION_VALUES, QUATERNION_VALUES } from '../../../../math/src/batch/strides.ts'
import { backingOf, storeOf, type Store } from '../fields/fieldCheck.ts'
import { WEIGHED, handed } from './handOver.ts'

/** The width of each pose value of a node, by its field: a scale has a position's. */
const POSE_WIDTHS = {
  position: POSITION_VALUES,
  quaternion: QUATERNION_VALUES,
  scale: POSITION_VALUES,
} as const

/** One partial turn of an additive rotation, rewritten per use. */
const turn = new Float64Array(4)

type Held = Record<string, number> & {
  set?: (...v: number[]) => void
  setRGB?: (r: number, g: number, b: number) => void
}

/** What the animation holds of a field of a node drawn over (`position`, `quaternion`), or `null`
 *  where the node holds the animation's own value (`drawOver`). */
export type HeldUnder = (field: string) => ArrayLike<number> | null

/** The nodes drawn over the animation, by node: what their animation holds under the drawing. */
const drawnOver = new WeakMap<object, HeldUnder>()

/** `node` is drawn over its animation after it — a ragdoll's bone, as Unreal's physics blend runs
 *  after the animation graph —, `held` answering what the animation holds under the drawing; `null`: no
 *  longer. An action that binds such a node takes that value as its rest, never the drawing. */
export function drawOver(node: object, held: HeldUnder | null) {
  if (held) drawnOver.set(node, held)
  else drawnOver.delete(node)
}

/**
 * One property the mixer's actions write: its rest value, this frame's weighted sum of the actions
 * that replace it, and the sum of those that add to it (`additive`). The written value depends
 * only on the actions' clip times and weights, never on the frame rate. A property may be a
 * number, a vector, a rotation, a colour, or a list of numbers — a mesh's morph weights.
 */
export class Blend {
  /** The object the property belongs to. */ private readonly owner: Record<string, unknown>
  /** The property's field on `owner`. */ private readonly field: string
  /** @internal Whether the values are rotations, blended on the unit sphere. */
  readonly rotation: boolean
  /** @internal The value the property held when an action first bound it — the animation's, a
   *  node drawn over then (`drawOver`): the animation graph never reads back the physics, as Unreal's
   *  tops up from the reference pose. */
  readonly rest: Float64Array
  /** @internal This frame's sum of weighted samples. */ readonly sum: Float64Array
  /** @internal This frame's sum of weights. */ weight = 0
  /** This frame's additive part: a sum of weighted differences, or a product of partial turns. */
  private readonly added: Float64Array
  /** Whether an additive action touched it this frame. */ private adds = false
  /** @internal Whether `sum` holds this frame's first sample yet: until then it reads as zeros. */
  filled = false
  /** @internal Whether `sum` holds exactly one sample. */ single = false
  /** @internal The sums of a layer over the base this frame (`mixerRich.ts`'s `Over`), made by
   *  the first such layer to touch it; typed loosely, the record kept off this module. */
  _over: object | null = null
  /** The update of its `Blends` that last touched it. */ touchedAt = 0
  /** Whether the property is a node's position, quaternion or scale of the right width: the value
   *  the mixer sets straight from its samples, without this blend's sums (`mixer.ts`). */
  readonly pose: boolean
  /** How many numbers the property holds. */ readonly size: number
  /** A number's unchecked store (`storeOf`), its keys checked when the track was bound
   *  (`Action.bindingOf`); none where the property is a plain value, held in a backing field
   *  (`backing`) or not a number. */
  private readonly store: Store | undefined
  /** The field a number's store writes it into and does nothing more (`backingOf`), behind the
   *  accessor its class defines, its keys checked when the track was bound: written straight, no
   *  number handed to a call (`handOver.ts`). */
  private readonly backing: string | undefined
  constructor(owner: Record<string, unknown>, field: string, rotation: boolean, size: number) {
    this.owner = owner
    this.field = field
    this.rotation = rotation
    this.rest = new Float64Array(size)
    this.sum = new Float64Array(size)
    this.added = new Float64Array(size)
    this.size = size
    this.pose =
      (owner as { isObject3D?: boolean }).isObject3D === true &&
      size === POSE_WIDTHS[field as keyof typeof POSE_WIDTHS]
    const held = owner[field] as Held | number | number[],
      under = drawnOver.get(owner)?.(field)
    const store = typeof held === 'number' ? storeOf(owner, field) : undefined
    this.backing = backingOf(store)
    this.store = this.backing === undefined ? store : undefined
    if (under) for (let c = 0; c < size; c++) this.rest[c] = under[c]
    else if (typeof held === 'number') this.rest[0] = held
    else if (Array.isArray(held)) this.rest.set(held.slice(0, size))
    else {
      const keys = held.setRGB ? ['r', 'g', 'b'] : ['x', 'y', 'z', 'w']
      for (let c = 0; c < size; c++) this.rest[c] = held[keys[c]]
    }
  }
  /** Empties the frame's sums: the first sample and the first difference then write over them. */
  clear() {
    this.weight = 0
    this.filled = false
    this.single = false
    this.adds = false
  }
  /** Adds one action's sample, counted `handed[WEIGHED]` (`handOver.ts`); rotations on the sum's
   *  hemisphere. A rotation arrives unit, as `sample` gives it: alone at weight 1 it is written as
   *  it is. */
  add(value: ArrayLike<number>) {
    const weight = handed[WEIGHED]
    this.single = !this.filled
    if (!this.filled) {
      // Into a zero sum: no hemisphere to keep, and `0 + x` is `x`, a negative zero made positive.
      this.filled = true
      for (let c = 0; c < this.sum.length; c++) this.sum[c] = weight * value[c] + 0
      this.weight += weight
      return
    }
    let sign = 1
    if (this.rotation) {
      sign = dotQuaternion(this.sum, value) < 0 ? -1 : 1
    }
    for (let c = 0; c < this.sum.length; c++) this.sum[c] += sign * weight * value[c]
    this.weight += weight
  }
  /** Adds an additive action's difference to its clip's reference pose, counted
   *  `handed[WEIGHED]`: a vector's difference scaled, a rotation's partial turn from identity
   *  composed on. */
  addDifference(difference: ArrayLike<number>) {
    const weight = handed[WEIGHED]
    if (!this.adds) {
      this.added.fill(0)
      if (this.rotation) this.added[3] = 1
    }
    this.adds = true
    if (!this.rotation) {
      for (let c = 0; c < this.added.length; c++) this.added[c] += weight * difference[c]
      return
    }
    const sign = difference[3] < 0 ? -1 : 1
    for (let c = 0; c < 4; c++) turn[c] = sign * weight * difference[c]
    turn[3] += 1 - weight
    normalizeQuaternion(turn)
    multiplyQuaternion(this.added, this.added, turn)
  }
  /** Writes the blend: the weighted mean when the weights reach 1, else topped up by the rest,
   *  then the additive part on top. */
  write() {
    // One unit sample at weight 1, nothing added on top: already unit, normalised once only.
    const unit = this.rotation && this.single && this.weight === 1 && !this.adds
    if (this.weight < 1) {
      handed[WEIGHED] = 1 - this.weight
      this.add(this.rest)
    }
    const out = this.sum
    // A division by exactly 1 changes no bit.
    if (this.weight !== 1) for (let c = 0; c < out.length; c++) out[c] /= this.weight
    if (this.adds && this.rotation) multiplyQuaternion(out, out, this.added)
    else if (this.adds) for (let c = 0; c < out.length; c++) out[c] += this.added[c]
    if (this.rotation && !unit) normalizeQuaternion(out)
    this.publish(out)
  }
  /** What `clear`, `add(value, 1)` then `write` give when `value` is the property's only sample of
   *  the update, at weight 1, with nothing additive: the sample as it is, `0 + 1 · v` (a negative
   *  zero made positive), a rotation already unit as `sample` gives it. */
  writeAlone(value: ArrayLike<number>, at = 0) {
    const out = this.sum
    for (let c = 0; c < out.length; c++) out[c] = value[at + c] + 0
    this.publish(out)
  }
  /** Sets the property to `out`. */
  private publish(out: Float64Array) {
    // Into its backing field while the class's accessor stands: a property of the name the page put
    // on the owner itself hides it, and takes the write as the page wrote it.
    if (this.backing !== undefined && !Object.hasOwn(this.owner, this.field)) {
      this.owner[this.backing] = out[0]
      return
    }
    const held = this.owner[this.field] as Held | number | number[]
    if (typeof held === 'number') {
      // Through its store, never its checked accessor: the keys were checked when bound.
      if (this.store) this.store.call(this.owner, out[0] as never)
      else this.owner[this.field] = out[0]
    } else if (Array.isArray(held)) for (let c = 0; c < out.length; c++) held[c] = out[c]
    else if (held.setRGB) held.setRGB(out[0], out[1], out[2])
    // Each number passed by name: spreading a typed array walks its iterator.
    else if (!held.set) return
    else if (out.length === 4) held.set(out[0], out[1], out[2], out[3])
    else if (out.length === 3) held.set(out[0], out[1], out[2])
    else held.set(...out)
  }
}

/** What a track writes: an owner's field, sampled `value.length` numbers at a time. */
type Target = { owner: Record<string, unknown>; field: string; value: ArrayLike<number> }

/** The blends of one mixer: each property its actions write, by owner then field. */
export class Blends {
  private readonly byOwner = new Map<object, Map<string, Blend>>()
  /** Each track target's blend, found once. */
  private readonly byTarget = new Map<Target, Blend>()
  /** The blends this update's actions touched, in the order they were first touched: the first
   *  `count` entries, the array kept whole between updates so that no update grows it again. */
  private readonly touched: Blend[] = []
  private count = 0
  /** This update's number: a blend whose `touchedAt` differs has not been touched yet. */
  private update = 1
  /** The blend of what `target` writes, made on first use with the value it holds as its rest;
   *  every track of the mixer on one property shares it. Its caller keeps it (`mixer.ts`). */
  of(target: Target, rotation: boolean) {
    let blend = this.byTarget.get(target)
    if (blend) return blend
    const { owner, field, value } = target
    let fields = this.byOwner.get(owner)
    if (!fields) this.byOwner.set(owner, (fields = new Map()))
    blend = fields.get(field)
    if (!blend) fields.set(field, (blend = new Blend(owner, field, rotation, value.length)))
    this.byTarget.set(target, blend)
    return blend
  }
  /** @internal The blend, emptied if this update had not touched it yet. */
  touch(blend: Blend) {
    if (blend.touchedAt !== this.update) {
      blend.touchedAt = this.update
      this.touched[this.count++] = blend
      blend.clear()
    }
    return blend
  }
  /** Adds one action's sample to `blend` for this frame, counted `handed[WEIGHED]`
   *  (`handOver.ts`); a negative weight counts 0. */
  add(blend: Blend, value: ArrayLike<number>) {
    handed[WEIGHED] = Math.max(0, handed[WEIGHED])
    this.touch(blend).add(value)
  }
  /** Adds an additive action's difference to `blend` for this frame, as `add` counts it. */
  addDifference(blend: Blend, difference: ArrayLike<number>) {
    handed[WEIGHED] = Math.max(0, handed[WEIGHED])
    this.touch(blend).addDifference(difference)
  }
  /** Writes every blend touched this update, then forgets them. */ write() {
    const touched = this.touched
    for (let i = 0; i < this.count; i++) touched[i].write()
    this.count = 0
    this.update++
  }
}
