// The tracks that write a property at the head: a number from a curve, a boolean or a value of a
// list held from key to key, a colour of three curves. Each reads its channel from the key it last
// stood at, writes only a value that changed, and keeps what it found before its first write, to
// give it back at the sequence's end where its completion restores (Unreal's pre-animated state).
import { compileCurve, curveValue } from './curveChannel.ts'
import type { CurveChannel } from './curveData.ts'
import { invalidSequence } from './keys.ts'
import { registers, VALUE } from './registers.ts'
import { compileSteps, stepAt, type StepChannel } from './stepChannel.ts'
import { bindPath, optionalCurve, restores, sampleInto, type TrackRun } from './trackRun.ts'
import type { BoolTrack, ColorTrack, EnumTrack, NumberTrack } from './sequenceTypes.ts'

/** A field a step track writes, what it found there before its first write, and whether it gives
 *  it back at the end. */
class Written {
  readonly owner: Record<string, unknown>
  readonly field: string
  readonly restore: boolean
  saved: unknown = undefined
  captured = false
  constructor(owner: Record<string, unknown>, field: string, restore: boolean) {
    this.owner = owner
    this.field = field
    this.restore = restore
  }
  /** Writes `value` where it differs, keeping what was there before the first write. */
  put(value: unknown) {
    const { owner, field } = this
    if (!this.captured) {
      this.saved = owner[field]
      this.captured = true
    }
    if (owner[field] !== value) owner[field] = value
  }
  release() {
    if (this.captured && this.restore) this.owner[this.field] = this.saved
    this.captured = false
  }
}

/** A number written from a curve: a store site of its own, never shared with the steps', which V8
 *  keeps monomorphic where the tracks write one kind of object and so writes the number unboxed. */
class NumberRun implements TrackRun {
  readonly #cursor = new Int32Array(1)
  readonly #curve: CurveChannel
  readonly #owner: Record<string, number>
  readonly #field: string
  readonly #restore: boolean
  #saved = 0
  #captured = false
  constructor(
    owner: Record<string, unknown>,
    field: string,
    curve: CurveChannel,
    restore: boolean,
  ) {
    this.#owner = owner as Record<string, number>
    this.#field = field
    this.#curve = curve
    this.#restore = restore
  }
  write() {
    if (!curveValue(this.#curve, this.#cursor, 0)) return
    const owner = this.#owner,
      field = this.#field,
      value = registers[VALUE]
    if (!this.#captured) {
      this.#saved = owner[field]
      this.#captured = true
    }
    if (owner[field] !== value) owner[field] = value
  }
  release() {
    if (this.#captured && this.#restore) this.#owner[this.#field] = this.#saved
    this.#captured = false
  }
}

/** A value held from key to key: a boolean, or one of a list. */
class StepRun<T> extends Written implements TrackRun {
  readonly #cursor = new Int32Array(1)
  readonly #steps: StepChannel<T>
  constructor(
    owner: Record<string, unknown>,
    field: string,
    steps: StepChannel<T>,
    restore: boolean,
  ) {
    super(owner, field, restore)
    this.#steps = steps
  }
  write() {
    const at = stepAt(this.#steps, this.#cursor, 0)
    if (at >= 0) this.put(this.#steps.values[at])
  }
}

/** What a colour track writes: a colour's linear components. */
type Rgb = { r: number; g: number; b: number; setRGB(r: number, g: number, b: number): unknown }

/** A colour of three curves, a component without one kept. */
class ColorRun implements TrackRun {
  readonly #cursor = new Int32Array(3)
  readonly #saved = new Float64Array(3)
  /** The colour this frame writes. */
  readonly #next = new Float64Array(3)
  #captured = false
  readonly #color: Rgb
  readonly #curves: readonly (CurveChannel | null)[]
  readonly #restore: boolean
  constructor(color: Rgb, curves: readonly (CurveChannel | null)[], restore: boolean) {
    this.#color = color
    this.#curves = curves
    this.#restore = restore
  }
  write() {
    const color = this.#color,
      next = this.#next
    next[0] = color.r
    next[1] = color.g
    next[2] = color.b
    if (!this.#captured) {
      this.#saved.set(next)
      this.#captured = true
    }
    for (let k = 0; k < 3; k++) sampleInto(this.#curves[k], this.#cursor, k, next, k)
    if (next[0] !== color.r || next[1] !== color.g || next[2] !== color.b)
      color.setRGB(next[0], next[1], next[2])
  }
  release() {
    const saved = this.#saved
    if (this.#captured && this.#restore) this.#color.setRGB(saved[0], saved[1], saved[2])
    this.#captured = false
  }
}

/** `track`'s property bound, refused unless it holds a value of `kind`: a number written over a
 *  colour, a boolean over a number, would break what reads it. */
function bindOf(track: NumberTrack | BoolTrack, kind: 'number' | 'boolean', what: string) {
  const bound = bindPath(track.target, track.property, what)
  if (typeof bound.owner[bound.field] !== kind)
    throw invalidSequence(`${what}: "${track.property}" holds no ${kind}`, {
      property: track.property,
    })
  return bound
}

/** A number track compiled against its property. */
export function numberRun(track: NumberTrack, what: string): TrackRun {
  const { owner, field } = bindOf(track, 'number', what)
  return new NumberRun(
    owner,
    field,
    compileCurve(track.channel, what),
    restores(track.completion, what),
  )
}

/** A boolean track compiled against its property. */
export function boolRun(track: BoolTrack, what: string): TrackRun {
  const { owner, field } = bindOf(track, 'boolean', what)
  const steps = compileSteps(track.channel, what, (value) => typeof value === 'boolean')
  return new StepRun(owner, field, steps, restores(track.completion, what))
}

/** An enum track compiled against its property: every key one of its values. */
export function enumRun(track: EnumTrack, what: string): TrackRun {
  const { owner, field } = bindPath(track.target, track.property, what)
  const values = new Set(track.values)
  const steps = compileSteps(track.channel, what, (value) => values.has(value))
  return new StepRun(owner, field, steps, restores(track.completion, what))
}

/** A colour track compiled against its colour. */
export function colorRun(track: ColorTrack, what: string): TrackRun {
  const { owner, field } = bindPath(track.target, track.property, what)
  const color = owner[field] as Rgb
  if (typeof color?.setRGB !== 'function')
    throw invalidSequence(`${what}: "${track.property}" is no colour`, { property: track.property })
  const { r, g, b } = track.channels ?? {}
  const curves = [r, g, b].map((spec, at) => optionalCurve(spec, `${what}'s ${'rgb'[at]}`))
  return new ColorRun(color, curves, restores(track.completion, what))
}
