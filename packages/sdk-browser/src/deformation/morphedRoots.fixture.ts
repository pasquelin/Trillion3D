import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows } from '../placement/rows/rows.ts'
import type { ClusterRoot, PageRec } from '../geometry/selection/types.ts'

/** `count` roots on rows of their own, each a mesh of its own: root `index` morphed by one target
 *  at the weight `weightOf(index)`, with a record (`deformation`), or still without one where it
 *  gives none. What the session's deformation tests open on (`createSessionDeformation`). */
export function morphedRoots(count: number, weightOf: (index: number) => number | undefined) {
  const rows = createPlacementRows(count)
  const owners = Array.from({ length: count }, () => new Mesh())
  rows.sources = owners
  rows.sourceModels = new Set(owners)
  return owners.map((mesh, index) => {
    const weight = weightOf(index)
    if (weight !== undefined)
      (mesh as unknown as { morphTargetInfluences: number[] }).morphTargetInfluences = [weight]
    return {
      pages: [{ drawSource: { node: mesh } }],
      world: mesh.matrixWorld,
      placement: { rows, index },
      deformation: weight !== undefined ? { joints: [], targets: [2] } : null,
      localBox: Float64Array.of(-1, -1, -1, 1, 1, 1),
    }
  }) as unknown as ClusterRoot<PageRec>[]
}
