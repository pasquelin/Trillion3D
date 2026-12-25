import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import type { PageInstancedMesh } from '../../../geometry/pages/pageMesh.ts'

/** Scratch of `instanceWorld`. */
const local = new Float64Array(16)

/** Placement `at` of an instanced mesh in the world, into `out`: the mesh's world times the
 *  placement's matrix, the one product of a world and a local matrix (`multiplyMatrix4`). */
export function instanceWorld(out: Float64Array, mesh: PageInstancedMesh, at: number) {
  copyMatrix4(local, mesh.instanceMatrix.array, 0, at * 16)
  return multiplyMatrix4(out, mesh.matrixWorld.elements, local)
}
