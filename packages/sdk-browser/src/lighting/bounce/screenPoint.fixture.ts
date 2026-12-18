/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth, metres): its pixel times a 200th of the
 *  depth, at minus the depth — a pixel's footprint 5 cm at 10 m. The integration's `worldAt` in the tests that run it. */
const PIXEL = 0.005
export const pointAt = (at: number[], z: number) => [
  (at[0]! * PIXEL) / z,
  (at[1]! * PIXEL) / z,
  -1 / z,
]
