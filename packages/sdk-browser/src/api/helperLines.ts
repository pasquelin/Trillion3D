import { TAU } from '../../../math/src/constants.ts'
import { circlePoint } from '../../../math/src/vector/vector.ts'
import { BufferAttribute } from '../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import type { ColorInput } from '../../../sdk-core/src/world/math/color.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

/** Line segments through `points` (two corners per segment), in one colour: what every helper
 *  draws with (`helperFamily.ts`, the ragdoll's `../physics/ragdoll/ragdollHelper.ts`). */
export function lines(points: number[], color: ColorInput) {
  const geometry = new Geometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  return new Mesh(geometry, new Material('line', { color }), 'lineSegments')
}

/** The segments of a circle of `radius` in the plane `(u, v)`, in `sides` steps. */
export function circle(radius: number, sides: number, plane: 'xy' | 'xz' = 'xz') {
  const out: number[] = []
  const point = [0, 0]
  for (let i = 0; i < sides; i++)
    for (const k of [i, i + 1]) {
      const a = (k / sides) * TAU
      const [x, y] = circlePoint(point, radius, a)
      appendAll(out, plane === 'xz' ? [x, 0, y] : [x, y, 0])
    }
  return out
}
