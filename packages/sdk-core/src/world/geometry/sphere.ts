import { wrap } from '../../../../math/src/scalar/reals.ts'
import { TAU } from '../../../../math/src/constants.ts'
// The turn lives here, in a module with no import: the lighting scene that draws a sphere
// bundles it without the geometry builder and its buffers.
/** The four points where a turn crosses an axis, exactly: cosine and sine of 0, ¼, ½, ¾ turn. */
const AXES: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]

/**
 * Cosine and sine at `fraction` of the arc `length` from `start` — a whole turn from 0 unless
 * said: the point a circular primitive places. On a whole turn, a fraction that lands on an axis
 * is exactly there, where the trigonometric functions would leave 6e-17 for the maths' 0.
 */
export function turnPoint(fraction: number, start = 0, length = TAU) {
  if (start === 0 && length === TAU && Number.isInteger(4 * fraction))
    return AXES[wrap(4 * fraction, 4)]
  const angle = start + fraction * length
  return [Math.cos(angle), Math.sin(angle)] as const
}

/** The part of a sphere `sphereArrays` builds, as three.js's `SphereGeometry` names it: the
 *  longitudes from `phiStart` over `phiLength`, the latitudes from `thetaStart` (the north pole, 0)
 *  over `thetaLength`, radians. The whole sphere by default. */
export interface SphereSpan {
  phiStart?: number
  phiLength?: number
  thetaStart?: number
  thetaLength?: number
}

/**
 * A latitude–longitude sphere as flat arrays: `longitudeSegments` meridians, `latitudeSegments`
 * parallels, the poles on the `y` axis, texture `u` around and `v` from the south pole up; only
 * the part `span` names (`SphereSpan`), its edges open. `geometry.sphere` wraps it.
 */
export function sphereArrays(
  center: readonly [number, number, number],
  radius: number,
  longitudeSegments = 64,
  latitudeSegments = 32,
  span: SphereSpan = {},
) {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const columns = Math.max(3, Math.floor(longitudeSegments)),
    rows = Math.max(2, Math.floor(latitudeSegments))
  const { phiStart = 0, phiLength = TAU, thetaStart = 0, thetaLength = Math.PI } = span
  // The whole span of latitudes is half a turn over the rows: poles and equator land exactly.
  const whole = thetaStart === 0 && thetaLength === Math.PI
  const latitude = (y: number) =>
    whole ? turnPoint(y / rows / 2) : turnPoint(y / rows, thetaStart, thetaLength)
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++) {
      const [cosTheta, sinTheta] = latitude(y),
        [cosPhi, sinPhi] = turnPoint(x / columns, phiStart, phiLength)
      const nx = sinTheta * cosPhi,
        ny = cosTheta,
        nz = sinTheta * sinPhi
      positions.push(center[0] + nx * radius, center[1] + ny * radius, center[2] + nz * radius)
      normals.push(nx, ny, nz)
      uv.push(x / columns, 1 - y / rows)
    }
  // A row touching a pole folds one of its two triangles to nothing: left out, as an open band keeps both.
  const north = thetaStart <= 0,
    south = thetaStart + thetaLength >= Math.PI
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const a = y * (columns + 1) + x,
        b = a + columns + 1,
        c = b + 1,
        d = a + 1
      if (y < rows - 1 || !south) indices.push(a, c, b)
      if (y > 0 || !north) indices.push(a, d, c)
    }
  return { positions, normals, uv, indices }
}
