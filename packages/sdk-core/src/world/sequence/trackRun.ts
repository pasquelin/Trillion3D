// What every compiled track of a sequence answers to: the frame it writes at the head, and what it
// leaves when the sequence stops or ends (`sequencePlayer.ts`), plus the bits they share.
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { compileCurve, curveValue } from './curveChannel.ts'
import type { CurveChannel } from './curveData.ts'
import { invalidSequence, type CurveSpec } from './keys.ts'
import { registers, TIME, VALUE } from './registers.ts'
import type { Completion } from './sequenceTypes.ts'

/** The head as a frame hands it to the tracks, its time in `registers[TIME]`: one object,
 *  rewritten each frame. */
export interface Head {
  /** Whether it plays forwards: what sounds are heard at. */
  playing: boolean
  /** Whether it jumped since the last frame (a seek, a lap, a play from elsewhere). */
  jumped: boolean
}

/** A track compiled against what it writes. */
export interface TrackRun {
  /** Writes the frame at the head. */
  write(head: Head): void
  /** The sequence stopped or ended: its sounds silenced, what it restores given back. */
  release(): void
  /** The sequence is disposed: what the track made in its target let go (an animation track's
   *  actions); a track that made nothing has none. */
  dispose?(): void
}

/** Whether a completion gives values back (`'restore'`, the default); another name is refused. */
export function restores(completion: Completion | undefined, what: string) {
  if (completion === undefined || completion === 'restore') return true
  if (completion === 'keep') return false
  throw invalidSequence(`${what}'s completion "${String(completion)}" is neither keep nor restore`)
}

/** The object holding `property`'s last field under `target`, and that field: refused where the
 *  path reaches no object or ends on no field. */
export function bindPath(target: object, property: string, what: string) {
  const fields = String(property).split('.')
  let owner = target as Record<string, unknown> | null
  for (let i = 0; i < fields.length - 1 && owner; i++) {
    const next = owner[fields[i]]
    owner = typeof next === 'object' ? (next as Record<string, unknown> | null) : null
  }
  const field = fields[fields.length - 1]
  if (!owner || !(field in owner))
    throw invalidSequence(`${what}: "${property}" names no property of its target`, { property })
  return { owner, field }
}

/** A curve compiled where one is given, else `null`. */
export const optionalCurve = (spec: CurveSpec | undefined, what: string): CurveChannel | null =>
  spec ? compileCurve(spec, what) : null

/** `curve`'s value at `registers[TIME]` into `out[at]`, where there is a curve and it gives one;
 *  `out[at]` is left as it is otherwise. */
export function sampleInto(
  curve: CurveChannel | null,
  cursor: Int32Array,
  slot: number,
  out: Float64Array,
  at: number,
) {
  if (curve && curveValue(curve, cursor, slot)) out[at] = registers[VALUE]
}

/** A section's span checked: finite, its end after its start. */
export function span(section: { start: number; end: number }, what: string) {
  const { start, end } = section
  if (!(Number.isFinite(start) && Number.isFinite(end) && end >= start))
    throw invalidSequence(`${what} must span finite seconds, its end after its start`, {
      start,
      end,
    })
}

/** A section's span and its eases, in seconds. */
export type Eased = {
  readonly start: number
  readonly end: number
  readonly easeIn: number
  readonly easeOut: number
}

/** `section`'s ease at `registers[TIME]` (Unreal's `EvaluateEasing`, its default linear curve):
 *  rising over `easeIn` from its start, falling over `easeOut` to its end, their product. */
export function easing(section: Eased) {
  const time = registers[TIME],
    { start, end, easeIn, easeOut } = section
  const rising = easeIn > 0 ? saturate((time - start) / easeIn) : 1
  const falling = easeOut > 0 ? 1 - saturate((time - (end - easeOut)) / easeOut) : 1
  return rising * falling
}
