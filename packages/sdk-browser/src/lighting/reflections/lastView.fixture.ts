// A last view under a perspective, as the reflections' view holds it (`ReflectionView.radianceViewProj`, `radianceInverse`), for the
// tests of the accumulation's reads.
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformPointRow } from '../../../../math/src/vector/vector.ts'

/** The tangent of the half vertical field of the views below (60°), whose aspect is 2. */
export const SLOPE = Math.tan(Math.PI / 6)

/** The view-projection of an eye at `eye` looking down −z, 60° vertically, an aspect of 2, its near plane at 0.1. */
export function viewProjectionAt(eye: number[]) {
  const projection = perspectiveProjection(new Float64Array(16), 60, 2, 0.1, 1)
  const move = new Float64Array([
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    -eye[0]!,
    -eye[1]!,
    -eye[2]!,
    1,
  ])
  return multiplyMatrix4(new Float64Array(16), projection, move)
}

/** The last view's words of an eye at `eye`: its view-projection and its inverse. */
export function lastViewAt(eye: number[]) {
  const m = viewProjectionAt(eye)
  return {
    radianceViewProj: new Mat([...m]),
    radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]),
  }
}

/** The clip position of the world point `X` through the column-major matrix `m`. */
export const clipOf = (m: ArrayLike<number>, X: number[]) =>
  [0, 1, 2, 3].map((r) => transformPointRow(m, r, X[0]!, X[1]!, X[2]!))
