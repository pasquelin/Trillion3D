// A mesh shape's triangles as the step reads them (`spawnWgsl.ts`): three `vec4f` a triangle, its
// corners, with Vose's alias table over the triangles' areas in the spare words — the first
// corner's `w` the share of its slot its own triangle keeps, the second's the triangle the rest
// goes to —, so a newborn picks a triangle by its area in one read, whatever the count
// (Niagara's static mesh sampling keeps the same table). Built once a shape, never per image.
import type { ParticleMeshShape } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'

/** Floats of one triangle: three `vec4f`. */
const TRIANGLE_FLOATS = 12

/** The triangles of a mesh: three of its indices each, or of its vertices where it has none. */
export const triangleCount = ({
  positions,
  indices,
}: Pick<ParticleMeshShape, 'positions' | 'indices'>) =>
  (indices?.length ?? positions.length / 3) / 3

/** The triangles of `shape` and their alias table, `TRIANGLE_FLOATS` a triangle. A mesh of no area
 *  picks its triangles evenly. */
export function meshTriangles(shape: ParticleMeshShape) {
  const { positions, indices } = shape,
    count = triangleCount(shape)
  const words = new Float32Array(count * TRIANGLE_FLOATS),
    alias = new Uint32Array(words.buffer)
  const areas = new Float64Array(count)
  let total = 0
  for (let t = 0; t < count; t++) {
    const corner = (c: number) => (indices ? indices[t * 3 + c] : t * 3 + c) * 3
    const [a, b, c] = [corner(0), corner(1), corner(2)]
    for (let k = 0; k < 3; k++) {
      words[t * TRIANGLE_FLOATS + k] = positions[a + k]
      words[t * TRIANGLE_FLOATS + 4 + k] = positions[b + k]
      words[t * TRIANGLE_FLOATS + 8 + k] = positions[c + k]
    }
    const u = [0, 1, 2].map((k) => positions[b + k] - positions[a + k]),
      v = [0, 1, 2].map((k) => positions[c + k] - positions[a + k])
    areas[t] = length3(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    )
    total += areas[t]
  }
  const shares = Array.from(areas, (area) => (total > 0 ? (area * count) / total : 1))
  const small: number[] = [],
    large: number[] = []
  shares.forEach((share, t) => (share < 1 ? small : large).push(t))
  // Vose: each short slot is topped up by a long one, which shortens by as much.
  while (small.length && large.length) {
    const short = small.pop()!,
      long = large[large.length - 1]
    words[short * TRIANGLE_FLOATS + 3] = shares[short]
    alias[short * TRIANGLE_FLOATS + 7] = long
    shares[long] -= 1 - shares[short]
    if (shares[long] < 1) small.push(large.pop()!)
  }
  for (const t of [...small, ...large]) {
    words[t * TRIANGLE_FLOATS + 3] = 1
    alias[t * TRIANGLE_FLOATS + 7] = t
  }
  return { words, count }
}
