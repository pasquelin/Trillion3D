import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'

/** A geometry bound to a skeleton: its places, the joints and the weights of each vertex (four), and its triangles. */
export function skinnedGeometry(
  positions: readonly number[],
  joints: readonly number[],
  weights: readonly number[],
  index: number[],
) {
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex(index)
  return g
}
