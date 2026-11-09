// What the sequence tests share: a root to play under, a plain object to write, and a straight
// line of keys.
import { Object3D } from '../object/object3d.ts'
import { createSequence } from './sequenceTracks.ts'
import type { CurveKey } from './keys.ts'
import type { SequenceSpec, SequenceTrack } from './sequenceTypes.ts'

/** Linear keys through `points`, `[time, value]` each. */
export const linear = (...points: [number, number][]): { keys: CurveKey[] } => ({
  keys: points.map(([time, value]) => ({ time, value, interpolation: 'linear' })),
})

/** A sequence from 0 to `end` of `tracks` under a fresh root, with `settings`. */
export function sequenceOf(
  end: number,
  tracks: SequenceTrack[],
  settings: Partial<SequenceSpec> = {},
) {
  const root = new Object3D()
  return createSequence(root, { end, tracks, ...settings })
}

/** A plain object whose field `x` a track writes, counting the writes. */
export function counted(x = 0) {
  const target = {
    writes: 0,
    held: x,
    get x() {
      return this.held
    },
    set x(value: number) {
      this.writes++
      this.held = value
    },
  }
  return target
}
