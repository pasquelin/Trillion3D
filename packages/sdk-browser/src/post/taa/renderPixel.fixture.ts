// Where a render matrix (`taaRenderMatrix`) draws a world point: what a jitter lent to a view is read by.
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A camera at the origin looking down −z, its projection's and view-projection's the same. */
export function originCamera() {
  const projection = new Float64Array(16)
  perspectiveProjection(projection, 60, 2, 0.1, 1)
  return { projection, viewProjection: projection } as unknown as EngineCamera
}

/** The pixel of the world point `p` through `matrix` on a `width × height` image, x right, y up. */
export function pixelOf(matrix: ArrayLike<number>, p: number[], width: number, height: number) {
  const clip = [0, 1, 3].map((row) => p.reduce((s, v, k) => s + matrix[row + k * 4]! * v, 0))
  return [((clip[0]! / clip[2]! + 1) * width) / 2, ((clip[1]! / clip[2]! + 1) * height) / 2]
}
