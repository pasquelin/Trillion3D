import { clipPlanesFromMatrix } from '../../../../math/src/geometry/frustum/frustum.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { CENTIMETRES_PER_METRE } from '../../../../sdk-core/src/page/format.ts'

/**
 * THE VIEW'S PARAMETERS THE DISTANCE-FIELD PASSES WRITE ALIKE (the occlusion's `ao/params.ts`, the sun's shadow `shadow/params.ts`, the
 * meshes' trace `rays/meshTrace/gridParams.ts`): matrices scaled to the fields' centimetres, the frustum's planes, the eye's frame.
 */
const CM = CENTIMETRES_PER_METRE

/** Writes the 16 numbers of `m`, its rows `rows` scaled by `by` (rows of the output: the position it yields). */
export function putScaledRows(out: Float32Array, at: number, m: ArrayLike<number>, by: number) {
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) out[at + c * 4 + r] = m[c * 4 + r] * (r < 3 ? by : 1)
}

/** The same, its columns `0..2` scaled (the position it takes). */
export function putScaledColumns(out: Float32Array, at: number, m: ArrayLike<number>, by: number) {
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) out[at + c * 4 + r] = m[c * 4 + r] * (c < 3 ? by : 1)
}

/** The frustum's raw planes (`clipPlanesFromMatrix`: x ≤ w, −w ≤ x, −w ≤ y, y ≤ w, z ≥ 0, z ≤ w) and the clip
 *  matrix they are taken from, kept between the frames. */
const rawPlanes = new Float64Array(24)
/** The raw planes' slots in the order the passes read them: −w ≤ x, x ≤ w, −w ≤ y, y ≤ w, z ≥ 0, z ≤ w. */
const PLANE_SLOTS = [1, 0, 2, 3, 4, 5]

/**
 * The six planes of the frustum of a view-projection of positions in centimetres, each as `(n, w)` with `dot(n, p) -
 * w` positive outside and `n` of unit length; a plane with no direction (the far plane of an infinite projection)
 * is left out. The count follows.
 */
export function putPlanes(out: Float32Array, at: number, clip: ArrayLike<number>) {
  clipPlanesFromMatrix(rawPlanes, clip)
  let count = 0
  // Indexed, and the length by the engine's rule (`length3`), whose small readers the optimiser
  // inlines: a walk of the slots made an iterator, a call to `hypot3` boxed its numbers, at each view.
  // The plane written here, no fraction handed to a call: one the optimiser leaves a call is boxed.
  for (let k = 0; k < PLANE_SLOTS.length; k++) {
    const slot = PLANE_SLOTS[k]
    const a = rawPlanes[4 * slot],
      b = rawPlanes[4 * slot + 1],
      c = rawPlanes[4 * slot + 2],
      d = rawPlanes[4 * slot + 3]
    const length = length3(a, b, c)
    if (length < 1e-12) continue
    const o = at + count * 4
    out[o] = -a / length
    out[o + 1] = -b / length
    out[o + 2] = -c / length
    out[o + 3] = d / length
    count++
  }
  return count
}

/** The eye's frame (`eyeFrame`): its three axes and the eye. */
export interface EyeFrame {
  readonly axes: readonly [number[], number[], number[]]
  readonly eye: number[]
}

/** A frame of zeros, for `eyeFrame` to write. */
export const eyeFrameRecord = (): EyeFrame => ({
  axes: [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ],
  eye: [0, 0, 0],
})

/** The eye's frame, x right, y up, z forward, in centimetres: the axes of the camera's world matrix `m` (metres), and the eye,
 *  written into `out`. */
export function eyeFrame(m: ArrayLike<number>, out: EyeFrame = eyeFrameRecord()) {
  const { axes } = out
  const x = axes[0],
    y = axes[1],
    z = axes[2]
  for (let k = 0; k < 3; k++) {
    x[k] = m[k]
    y[k] = m[4 + k]
    z[k] = -m[8 + k]
    out.eye[k] = m[12 + k] * CM
  }
  return out
}

/** The frame `putWorldToView` writes from, written over. */
const viewFrame = eyeFrameRecord()

/** Writes the world-to-view matrix of the camera's world matrix `world` at `at` of `out`. */
export function putWorldToView(out: Float32Array, at: number, world: ArrayLike<number>) {
  writeWorldToView(out, at, eyeFrame(world, viewFrame))
}

export function writeWorldToView(
  out: Float32Array,
  at: number,
  { axes, eye }: EyeFrame,
) {
  // The products summed here, in `dotVector3`'s order: a fraction a call the optimiser leaves in
  // place returns is boxed.
  for (let r = 0; r < 3; r++) {
    const axis = axes[r]
    for (let c = 0; c < 3; c++) out[at + c * 4 + r] = axis[c]
    out[at + 12 + r] = -(axis[0] * eye[0] + axis[1] * eye[1] + axis[2] * eye[2])
  }
  out[at + 15] = 1
}
