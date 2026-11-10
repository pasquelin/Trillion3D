// A node's place, turn and size from nine curves (Unreal's 3D Transform track): each vector set in
// one write, a component without a curve kept as the node holds it, the rotation keyed in degrees.
import { DEG2RAD } from '../../../../math/src/constants.ts'
import type { Euler } from '../math/euler.ts'
import type { Vector3 } from '../math/vector3.ts'
import type { Object3D } from '../object/object3d.ts'
import { curveValue } from './curveChannel.ts'
import type { CurveChannel } from './curveData.ts'
import { invalidSequence } from './keys.ts'
import { registers, VALUE } from './registers.ts'
import { optionalCurve, restores, type TrackRun } from './trackRun.ts'
import type { TransformTrack } from './sequenceTypes.ts'

/** The three vectors a node is placed by, as the track writes them. */
type Triple = { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown }

class TransformRun implements TrackRun {
  readonly #cursor = new Int32Array(9)
  readonly #saved = new Float64Array(9)
  /** One vector of this frame, in the node's units. */
  readonly #next = new Float64Array(3)
  #captured = false
  /** The node's position, rotation and scale, in the track's order. */
  readonly #vectors: readonly Triple[]
  /** Nine curves, `null` where a component keeps its value; three per vector. */
  readonly #curves: readonly (CurveChannel | null)[]
  /** Which vectors have a curve: the others are never written. */
  readonly #moved: readonly boolean[]
  readonly #restore: boolean
  constructor(
    node: Object3D,
    curves: readonly (CurveChannel | null)[],
    moved: readonly boolean[],
    restore: boolean,
  ) {
    this.#vectors = [node.position, node.rotation, node.scale]
    this.#curves = curves
    this.#moved = moved
    this.#restore = restore
  }
  write() {
    if (!this.#captured) this.#capture()
    const next = this.#next,
      [position, rotation, scale] = this.#vectors
    // One call site each: V8 inlines a write it sees one kind of vector at, and boxes none of its
    // numbers. A rotation's write tells its node even unchanged: only a change is written.
    if (this.#moved[0] && this.#sample(0, position))
      (position as Vector3).set(next[0], next[1], next[2])
    if (this.#moved[1] && this.#sample(1, rotation))
      (rotation as Euler).set(next[0], next[1], next[2])
    if (this.#moved[2] && this.#sample(2, scale)) (scale as Vector3).set(next[0], next[1], next[2])
  }
  /** Vector `v` of this frame into `#next`, in the node's units: its curves' values, a component
   *  without one kept as it is, unconverted (degrees are keyed, radians held). Whether it moved. */
  #sample(v: number, vector: Triple) {
    const next = this.#next,
      at = v * 3,
      unit = v === 1 ? DEG2RAD : 1
    next[0] = vector.x
    next[1] = vector.y
    next[2] = vector.z
    for (let k = 0; k < 3; k++) {
      const curve = this.#curves[at + k]
      if (curve && curveValue(curve, this.#cursor, at + k)) next[k] = registers[VALUE] * unit
    }
    return next[0] !== vector.x || next[1] !== vector.y || next[2] !== vector.z
  }
  #capture() {
    for (let v = 0; v < 3; v++) {
      const vector = this.#vectors[v]
      this.#saved[v * 3] = vector.x
      this.#saved[v * 3 + 1] = vector.y
      this.#saved[v * 3 + 2] = vector.z
    }
    this.#captured = true
  }
  release() {
    const saved = this.#saved
    if (this.#captured && this.#restore)
      for (let v = 0; v < 3; v++)
        if (this.#moved[v]) this.#vectors[v].set(saved[v * 3], saved[v * 3 + 1], saved[v * 3 + 2])
    this.#captured = false
  }
}

/** The vectors a transform track writes, in its order. */
const VECTORS = ['position', 'rotation', 'scale'] as const

/** A transform track compiled against its node: refused unless its target holds the three. */
export function transformRun(track: TransformTrack, what: string): TrackRun {
  const node = track.target as Partial<Object3D> | undefined
  for (const vector of VECTORS)
    if (typeof node?.[vector]?.set !== 'function')
      throw invalidSequence(`${what}'s target must be a node: it has no ${vector} to set`)
  const curves = VECTORS.flatMap((vector) =>
    (['x', 'y', 'z'] as const).map((axis) =>
      optionalCurve(track[vector]?.[axis], `${what}'s ${vector}.${axis}`),
    ),
  )
  const moved = [0, 1, 2].map((v) => curves.slice(v * 3, v * 3 + 3).some(Boolean))
  return new TransformRun(track.target, curves, moved, restores(track.completion, what))
}
