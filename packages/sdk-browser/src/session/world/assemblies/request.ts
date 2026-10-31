/**
 * A CELL'S ASSEMBLY REQUEST: the roots of the resources its placements draw, one after the other,
 * and each placement — its part and its world matrix —, as the page worker's `assemble` task takes
 * them (`packAssembly`, `geometry-rust/src/runtime/assembly.rs`).
 */
import type { DrawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { RootTriangles } from '../../../../../sdk-core/src/page/taskContracts.ts'
import { CUT_INSTANCE_FLOATS, CUT_PART_FLOATS } from '../../../wasm/cutAbi.ts'
import { packAssembly } from '../../../geometry/runtime/runtimePack.ts'

/** `arrays` laid end to end, or null when the first is: every part carries the same attributes. */
function joined(arrays: (Float32Array | null)[]) {
  if (!arrays[0]) return null
  const out = new Float32Array(arrays.reduce((sum, a) => sum + a!.length, 0))
  let at = 0
  for (const array of arrays) {
    out.set(array!, at)
    at += array!.length
  }
  return out
}

/** The request of the placements `members`, each drawing the resource whose roots `rootsOf` gives:
 *  every resource's roots once, its corners numbering its own vertices from zero, each placement's
 *  world matrix taken about `origin`, where the merged mesh stands. */
export function assemblyRequest(
  members: readonly Mesh[],
  rootsOf: (mesh: Mesh) => RootTriangles,
  origin: readonly [number, number, number],
) {
  const ranks = new Map<RootTriangles, number>()
  const instances = new Float64Array(members.length * CUT_INSTANCE_FLOATS)
  members.forEach((mesh, k) => {
    const roots = rootsOf(mesh)
    let rank = ranks.get(roots)
    if (rank === undefined) ranks.set(roots, (rank = ranks.size))
    instances[k * CUT_INSTANCE_FLOATS] = rank
    const at = k * CUT_INSTANCE_FLOATS + 1
    instances.set(mesh.matrixWorld.elements, at)
    for (let a = 0; a < 3; a++) instances[at + 12 + a] -= origin[a]
  })
  const list = [...ranks.keys()]
  const table = new Float64Array(list.length * CUT_PART_FLOATS)
  const indices = new Uint32Array(list.reduce((sum, { drawn }) => sum + drawn.indices.length, 0))
  let corners = 0,
    vertices = 0
  list.forEach(({ drawn, error, sphere }, k) => {
    const count = drawn.positions.length / 3
    table.set(
      [corners, drawn.indices.length, vertices, count, error, ...sphere],
      k * CUT_PART_FLOATS,
    )
    indices.set(drawn.indices, corners)
    corners += drawn.indices.length
    vertices += count
  })
  const roots: DrawnTriangles = {
    positions: joined(list.map((r) => r.drawn.positions))!,
    normals: joined(list.map((r) => r.drawn.normals)) ?? new Float32Array(0),
    uvs: joined(list.map((r) => r.drawn.uvs)),
    colors: joined(list.map((r) => r.drawn.colors)),
    indices,
  }
  return packAssembly(roots, table, instances)
}
