// The geometry the tests of the corners' readers share (`corners.ts`).
import { BufferAttribute } from '../buffer/attribute.ts'
import { Geometry } from './geometry.ts'

/** Four positions, an index whose second triangle names 4, the first vertex past them. */
export function pastTheLast() {
  const at = new Float32Array([1, 1, 1, 4, 1, 1, 4, 5, 1, 9, 9, 9])
  const g = new Geometry().setAttribute('position', new BufferAttribute(at, 3))
  return g.setIndex([0, 1, 2, 2, 1, 4])
}

/** `pastTheLast`, and its like whose second triangle names, in place of 4, a vertex before the
 *  first (−1, an index of signed integers) or between two (2.5, an index of floats). */
export const namingNoVertex = () => ({
  'past the last': pastTheLast(),
  'before the first': pastTheLast().setIndex(
    new BufferAttribute(new Int32Array([0, 1, 2, 2, 1, -1]), 1),
  ),
  'between two': pastTheLast().setIndex(
    new BufferAttribute(new Float32Array([0, 1, 2, 2, 1, 2.5]), 1),
  ),
})
