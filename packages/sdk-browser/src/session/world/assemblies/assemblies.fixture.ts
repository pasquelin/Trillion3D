/** The fakes the assemblies' tests share: a resource's roots, the batch it is seated in, a placement. */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { RootTriangles } from '../../../../../sdk-core/src/page/taskContracts.ts'
import type { Batch } from '../batches.ts'

/** One triangle's roots, with texture coordinates or not. */
export const fakeRoots = (uvs = false): RootTriangles => ({
  drawn: {
    positions: new Float32Array(9),
    normals: new Float32Array(9),
    uvs: uvs ? new Float32Array(6) : null,
    colors: null,
    indices: new Uint32Array([0, 1, 2]),
  },
  error: 0.01,
  sphere: [0, 0, 0, 1],
})

/** A batch of material `id` whose resource keeps `roots` (one triangle's unless named, even as
 *  none), cut once or each frame (`dynamic`), drawn on one side or two, its material's graph made
 *  of the node kinds `nodes`. */
export const fakeBatch = (
  fields: {
    roots?: unknown
    dynamic?: boolean
    id?: string
    twoSided?: boolean
    nodes?: string[]
  } = {},
) =>
  ({
    cut: {
      runtime: { roots: 'roots' in fields ? fields.roots : fakeRoots() },
      dynamic: !!fields.dynamic,
    },
    entry: {
      id: fields.id ?? 'stone',
      material: {
        graph: fields.nodes && {
          nodes: fields.nodes.map((kind) => ({ kind })),
          functions: new Map(),
        },
      },
    },
    twoSided: !!fields.twoSided,
    rows: {},
  }) as unknown as Batch

/** A placement that casts, standing at `x` along the first axis, with `fields` over it: its world
 *  composed, never moved by a pose. */
export const fakeMesh = (x = 0, fields: Record<string, unknown> = {}) => {
  const elements = new Array(16).fill(0)
  elements[12] = x
  const world = { matrixWorld: { elements }, updateWorldMatrix() {} }
  return { castShadow: true, _alive: true, ...world, ...fields } as unknown as Mesh
}
